// GET /api/jump-activa: la visita diaria (Vercel Cron) que evita que Supabase pause la base de JUMP por falta de uso.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { iniciarSim } from "./sim/servidor.mjs";

const SECRETO = "secreto-de-prueba-para-el-cron";
let sim;
before(async () => { sim = await iniciarSim(); });
after(() => sim.cerrar());
beforeEach(() => { process.env.CRON_SECRET = SECRETO; });

async function visitar({ auth = `Bearer ${SECRETO}`, metodo = "GET" } = {}) {
  const r = await fetch(sim.url + "/api/jump-activa", { method: metodo, headers: { "User-Agent": "vercel-cron/1.0", ...(auth && { Authorization: auth }) } });
  return { status: r.status, cache: r.headers.get("cache-control"), cuerpo: await r.json() };
}

test("con el secreto consulta la base y no devuelve ningún dato", async () => {
  const r = await visitar();
  assert.equal(r.status, 200);
  assert.deepEqual(r.cuerpo, { ok: true });
  assert.equal(r.cache, "no-store", "una copia guardada no llegaría a la base");
});

test("borra las huellas vencidas aunque nadie visite la página", async () => {
  const { id } = (await sim.db.query("insert into jump_encuestas (pregunta, estado) values ('¿Qué taller hicimos?', 'cerrada') returning id")).rows[0];
  await sim.db.query("update jump_encuestas set cerrada_en = now() - interval '31 days' where id = $1", [id]);
  const op = (await sim.db.query("insert into jump_encuesta_opciones (encuesta_id, texto, orden) values ($1, 'Ventas', 1) returning id", [id])).rows[0].id;
  await sim.db.query("insert into jump_encuesta_votos (encuesta_id, opcion_id, origen, dispositivo_hash, ip_hash) values ($1, $2, 'publico', 'disp-x', 'ip-x')", [id, op]);
  assert.equal((await visitar()).status, 200);
  const v = (await sim.db.query("select ip_hash from jump_encuesta_votos where encuesta_id = $1", [id])).rows;
  assert.equal(v.length, 1, "el voto sigue contando");
  assert.equal(v[0].ip_hash, null);
});

test("sin el secreto correcto no toca la base", async () => {
  for (const auth of [null, "Bearer otro", `Bearer ${SECRETO}x`, SECRETO]) assert.equal((await visitar({ auth })).status, 401, String(auth));
  assert.equal((await visitar({ metodo: "POST" })).status, 405);
  for (const s of ["", "corto"]) { process.env.CRON_SECRET = s; assert.equal((await visitar({ auth: `Bearer ${s}` })).status, 503); }
});

test("si la base no responde, falla (se ve en Vercel) sin contar detalles", async () => {
  const url = process.env.JUMP_SUPABASE_URL;
  process.env.JUMP_SUPABASE_URL = "http://127.0.0.1:1";
  try {
    const r = await visitar();
    assert.equal(r.status, 500);
    assert.deepEqual(r.cuerpo, { ok: false, error: "La base de JUMP no responde." });
  } finally { process.env.JUMP_SUPABASE_URL = url; }
});

test("Vercel la llama una vez al día", () => {
  const { crons } = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"));
  assert.match(crons.find((c) => c.path === "/api/jump-activa")?.schedule ?? "", /^\d{1,2} \d{1,2} \* \* \*$/);
});

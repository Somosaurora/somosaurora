// GET /api/jump-activa — Visita diaria a la base de JUMP (Vercel Cron).
// Supabase pausa los proyectos gratuitos que pasan una semana con poca actividad, y con la base en pausa JUMP se queda sin
// ingreso, postulaciones ni encuestas. Esta visita hace las mismas consultas que la página pública, para que haya actividad
// todos los días, y de paso borra las huellas del voto público que ya vencieron. Ayuda, pero no es una garantía de Supabase.
//
// Seguridad: exige `Authorization: Bearer <CRON_SECRET>`, el mismo de /api/purge (Vercel lo envía solo). Sin secreto
// configurado no hace nada. No devuelve datos.
import { json } from "./_jump/http.js";
import { proximaClase, encuestaPublica, olvidarHuellas } from "./_jump/publico.js";

export const config = { runtime: "edge" };

export default async function handler(request) {
  if (request.method !== "GET") return json({ ok: false, error: "Método no permitido." }, 405);
  const secreto = process.env.CRON_SECRET || "";
  if (secreto.length < 16) return json({ ok: false, error: "CRON_SECRET no está configurado." }, 503);
  if (!sameString(request.headers.get("authorization") || "", `Bearer ${secreto}`)) return json({ ok: false, error: "No autorizado." }, 401);
  try {
    await Promise.all([proximaClase(), encuestaPublica(), olvidarHuellas()]);
    return json({ ok: true });
  } catch (e) {
    console.error("[jump-activa]", e && e.message);
    return json({ ok: false, error: "La base de JUMP no responde." }, 500);
  }
}

// Comparación sin salida temprana (evita filtrar el secreto por tiempos).
function sameString(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

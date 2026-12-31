// Utilidades privadas del servidor de Gran Marinero (no es una ruta pública: empieza con _).
// Base de datos: Upstash Redis conectado desde Vercel > Storage.
// Contraseña del vendedor: variable de entorno GM_VENDEDOR_CLAVE en Vercel (nunca en el código).
const crypto = require("node:crypto");
const COOKIE = "__Host-gm-vendedor";
const sha = (x) => crypto.createHash("sha256").update(String(x)).digest();
const envFin = (fin) => process.env["KV" + fin] || process.env["UPSTASH_REDIS" + fin] ||
  Object.keys(process.env).filter((k) => k.endsWith(fin) && !k.includes("READ_ONLY")).map((k) => process.env[k])[0];
const URL_DB = envFin("_REST_API_URL") || envFin("_REST_URL");
const TOKEN = envFin("_REST_API_TOKEN") || envFin("_REST_TOKEN");
const hayBase = () => Boolean(URL_DB && TOKEN);

async function db(cmds) {
  const r = await fetch(URL_DB + "/pipeline", {
    method: "POST",
    headers: { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify(cmds), signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error("db " + r.status);
  return (await r.json()).map((x) => { if (x.error) throw new Error("db"); return x.result; });
}
const db1 = async (cmd) => (await db([cmd]))[0];

const ipDe = (req) => String(req.headers["x-forwarded-for"] || req.headers["x-real-ip"] || "").split(",")[0].trim();
function cuerpo(req) {
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (_) { b = null; } }
  return b && typeof b === "object" && !Array.isArray(b) ? b : {};
}
function sinCache(res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
}
// Solo se aceptan cambios enviados desde la propia página.
function origenOk(req) {
  const o = String(req.headers.origin || "");
  const ok = ["https://granmarinero.com", "https://www.granmarinero.com", "https://granmarinero.vercel.app",
    ...["VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL"].map((k) => process.env[k]).filter(Boolean).map((h) => "https://" + h)];
  return ok.includes(o) && req.headers["sec-fetch-site"] !== "cross-site";
}
function leerCookie(req) {
  const v = String(req.headers.cookie || "").split(";").map((s) => s.trim()).filter((s) => s.startsWith(COOKIE + "="));
  if (v.length !== 1) return null;
  const x = v[0].slice(COOKIE.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(x) ? x : null;
}
const llaveSesion = (v) => "gm:sesion:" + sha(v).toString("hex");
function ponerCookie(res, v, seg) {
  res.setHeader("Set-Cookie", `${COOKIE}=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${seg}`);
}
async function esVendedor(req) {
  if (!hayBase()) return false;
  const v = leerCookie(req); if (!v) return false;
  return (await db1(["GET", llaveSesion(v)])) === "1";
}
async function entrar(req, res) {
  sinCache(res);
  if (!origenOk(req)) return res.status(403).json({ error: "origen" });
  const clave = process.env.GM_VENDEDOR_CLAVE || "";
  if (!clave || !hayBase()) return res.status(503).json({ error: "sin-configurar" });
  // Máximo 8 intentos cada 10 minutos por conexión.
  const k = "gm:intentos:" + Math.floor(Date.now() / 600000) + ":" + sha(ipDe(req)).toString("hex");
  const [n] = await db([["INCR", k], ["EXPIRE", k, 660]]);
  if (Number(n) > 8) return res.status(429).json({ error: "espera" });
  const p = cuerpo(req).clave;
  if (typeof p !== "string" || !p || p.length > 200 || !crypto.timingSafeEqual(sha(p), sha(clave))) return res.status(401).json({ error: "clave" });
  const v = crypto.randomBytes(32).toString("base64url"), seg = 60 * 60 * 12;
  await db1(["SET", llaveSesion(v), "1", "EX", seg]);
  const vieja = leerCookie(req); if (vieja) await db1(["DEL", llaveSesion(vieja)]);
  ponerCookie(res, v, seg);
  return res.status(200).json({ ok: true });
}
async function salir(req, res) {
  sinCache(res);
  if (!origenOk(req)) return res.status(403).json({ error: "origen" });
  const v = leerCookie(req); if (v && hayBase()) await db1(["DEL", llaveSesion(v)]);
  ponerCookie(res, "", 0);
  return res.status(200).json({ ok: true });
}
module.exports = { db, db1, hayBase, ipDe, cuerpo, sinCache, origenOk, esVendedor, entrar, salir };

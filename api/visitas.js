// Contador de visitas de Gran Marinero.
// POST {t:"v"|"wa"|"tr"|"pd", o:origen, d:aparato} suma 1 (v = visita, wa = dudas por WhatsApp, tr = pago por transferencia, pd = pedido confirmado).
// POST {reset:true} (vendedor) pone todo en cero.  GET (vendedor) devuelve totales, origen, aparato y ciudades (30 días).
const b = require("./_base");
const TIPOS = ["v", "wa", "tr", "pd"];
const ORIGENES = ["facebook", "instagram", "google", "tiktok", "whatsapp", "otro", "directo"];
const DIA = 86400, MIAS = "gm:mias";
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|vercel|preview|screenshot|facebookexternalhit|whatsapp\/|pingdom|uptime|python|curl|wget|node-fetch|axios|playwright|puppeteer/i;
const dia = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mazatlan" }).format(d);
const ultimos = (n) => Array.from({ length: n }, (_, i) => dia(new Date(Date.now() - i * 864e5)));
const hashObj = (a) => { const o = {}; for (let i = 0; a && i < a.length; i += 2) o[a[i]] = Number(a[i + 1]); return o; };
const suma = (os) => os.reduce((acc, o) => { for (const k in o) acc[k] = (acc[k] || 0) + o[k]; return acc; }, {});

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!b.hayBase()) return res.status(503).json({ error: "sin-base" });
  try {
    const x = b.cuerpo(req);
    if (req.method === "POST" && x.reset) {
      if (!b.origenOk(req) || !await b.esVendedor(req)) return res.status(401).json({ error: "sesion" });
      const keys = ["gm:ultimas"];
      TIPOS.forEach((t) => { keys.push(`gm:${t}:total`); ultimos(45).forEach((d) => keys.push(`gm:${t}:${d}`)); });
      ultimos(45).forEach((d) => keys.push(`gm:origen:${d}`, `gm:aparato:${d}`, `gm:ciudad:${d}`));
      await b.db([["DEL", ...keys]]);
      return res.status(200).json({ ok: true });
    }
    if (req.method === "POST") {
      if (BOT.test(String(req.headers["user-agent"] || ""))) return res.status(204).end();
      const ip = b.ipDe(req);
      if (ip) { const [mia] = await b.db([["EXISTS", `${MIAS}:${ip}`]]); if (mia) return res.status(204).end(); }
      const t = x.t; if (!TIPOS.includes(t)) return res.status(400).json({ error: "tipo" });
      const hoy = dia(new Date()), k = `gm:${t}:${hoy}`, exp = DIA * 40;
      const cmds = [["INCR", `gm:${t}:total`], ["INCR", k], ["EXPIRE", k, exp]];
      if (t === "v") {
        const o = ORIGENES.includes(x.o) ? x.o : "otro";
        const ap = x.d === "celular" ? "celular" : "computadora";
        let ciudad = ""; try { ciudad = decodeURIComponent(req.headers["x-vercel-ip-city"] || ""); } catch (_) {}
        const pais = req.headers["x-vercel-ip-country"] || "";
        ciudad = ((ciudad || "Desconocida") + (pais && pais !== "MX" ? ` (${pais})` : "")).slice(0, 60);
        cmds.push(["HINCRBY", `gm:origen:${hoy}`, o, 1], ["EXPIRE", `gm:origen:${hoy}`, exp]);
        cmds.push(["HINCRBY", `gm:aparato:${hoy}`, ap, 1], ["EXPIRE", `gm:aparato:${hoy}`, exp]);
        cmds.push(["HINCRBY", `gm:ciudad:${hoy}`, ciudad, 1], ["EXPIRE", `gm:ciudad:${hoy}`, exp]);
        cmds.push(["LPUSH", "gm:ultimas", JSON.stringify({ f: Date.now(), o, d: ap, c: ciudad })], ["LTRIM", "gm:ultimas", 0, 19]);
      }
      await b.db(cmds);
      return res.status(204).end();
    }
    if (req.method === "GET") {
      b.sinCache(res);
      if (!await b.esVendedor(req)) return res.status(401).json({ error: "sesion" });
      // Las visitas desde la conexión del vendedor no se cuentan por 30 días.
      const ip = b.ipDe(req); if (ip) await b.db([["SET", `${MIAS}:${ip}`, "1", "EX", DIA * 30]]);
      const dias = ultimos(30), keys = [];
      TIPOS.forEach((t) => { keys.push(`gm:${t}:total`); dias.forEach((d) => keys.push(`gm:${t}:${d}`)); });
      const cmds = [["MGET", ...keys]];
      ["origen", "aparato", "ciudad"].forEach((h) => dias.forEach((d) => cmds.push(["HGETALL", `gm:${h}:${d}`])));
      cmds.push(["LRANGE", "gm:ultimas", 0, 9]);
      const r = await b.db(cmds), vals = r[0], out = {};
      TIPOS.forEach((t, j) => {
        const base = j * 31, n = (i) => Number(vals[base + 1 + i] || 0), s = (a) => Array.from({ length: a }, (_, i) => n(i)).reduce((p, q) => p + q, 0);
        out[t] = { hoy: n(0), semana: s(7), mes: s(30), total: Number(vals[base] || 0) };
      });
      const parte = (i) => suma(r.slice(1 + i * 30, 1 + (i + 1) * 30).map(hashObj));
      out.origen = parte(0); out.aparato = parte(1); out.ciudad = parte(2);
      out.ultimas = (r[r.length - 1] || []).map((s) => { try { return JSON.parse(s); } catch (_) { return null; } }).filter(Boolean);
      return res.status(200).json(out);
    }
    return res.status(405).end();
  } catch (e) { return res.status(500).json({ error: "db" }); }
};

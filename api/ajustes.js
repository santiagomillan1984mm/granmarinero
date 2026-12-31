// Ajustes que el vendedor cambia: precios, tipo de cambio y datos bancarios.
// GET (público): devuelve los ajustes guardados para que la tienda los use.
// POST (solo vendedor): {precios:{"medusa-0":130,...}, tc, banco, titular, clabe}
const b = require("./_base");
const LLAVE = "gm:ajustes";
// Dígito verificador de la CLABE (estándar de Banxico): evita guardar una CLABE con un número mal tecleado.
function clabeOk(c) {
  if (!/^\d{18}$/.test(c)) return false;
  const w = [3, 7, 1]; let s = 0;
  for (let i = 0; i < 17; i++) s += (Number(c[i]) * w[i % 3]) % 10;
  return (10 - (s % 10)) % 10 === Number(c[17]);
}
const texto = (x, max) => typeof x === "string" && x.trim().length > 1 && x.trim().length <= max && !/[<>]/.test(x) ? x.trim() : null;
module.exports = async (req, res) => {
  try {
    if (req.method === "GET") {
      res.setHeader("Cache-Control", "public, max-age=0, s-maxage=30, stale-while-revalidate=300");
      if (!b.hayBase()) return res.status(200).json({});
      const v = await b.db1(["GET", LLAVE]);
      let c = {}; try { c = JSON.parse(v || "{}") || {}; } catch (_) {}
      return res.status(200).json(c);
    }
    if (req.method === "POST") {
      b.sinCache(res);
      if (!b.origenOk(req)) return res.status(403).json({ error: "origen" });
      if (!b.hayBase()) return res.status(503).json({ error: "sin-base" });
      if (!await b.esVendedor(req)) return res.status(401).json({ error: "sesion" });
      const x = b.cuerpo(req), c = { precios: {} };
      const pr = x.precios && typeof x.precios === "object" ? x.precios : {};
      const ks = Object.keys(pr); if (ks.length > 60) return res.status(400).json({ error: "precios" });
      for (const k of ks) {
        const n = Math.round(Number(pr[k]));
        if (!/^[a-z]{2,20}-\d$/.test(k) || !Number.isFinite(n) || n < 1 || n > 100000) return res.status(400).json({ error: "precio", k });
        c.precios[k] = n;
      }
      const tc = Math.round(Number(x.tc) * 100) / 100;
      if (!Number.isFinite(tc) || tc < 5 || tc > 50) return res.status(400).json({ error: "tc" });
      c.tc = tc;
      const banco = texto(x.banco, 40), titular = texto(x.titular, 80), clabe = String(x.clabe || "").replace(/\D/g, "");
      if (!banco) return res.status(400).json({ error: "banco" });
      if (!titular) return res.status(400).json({ error: "titular" });
      if (!clabeOk(clabe)) return res.status(400).json({ error: "clabe" });
      const of = Array.isArray(x.ofertas) ? x.ofertas : [];
      if (of.length > 20) return res.status(400).json({ error: "oferta" });
      const fecha = (d) => d === "" || d == null ? "" : (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);
      c.ofertas = [];
      for (const o of of) {
        const titulo = texto(o && o.titulo, 60), tipo = o && o.tipo, valor = Math.round(Number(o && o.valor));
        const prods = Array.isArray(o && o.productos) ? o.productos.filter((k) => k === "todos" || /^[a-z]{2,20}(-\d)?$/.test(k)).slice(0, 60) : [];
        const desde = fecha(o.desde), hasta = fecha(o.hasta);
        if (!titulo || !["pct", "precio"].includes(tipo) || !prods.length || desde === null || hasta === null ||
            (tipo === "pct" ? !(valor >= 1 && valor <= 90) : !(valor >= 1 && valor <= 100000)) || (desde && hasta && hasta < desde)) return res.status(400).json({ error: "oferta" });
        c.ofertas.push({ id: String(o.id || "").replace(/[^a-z0-9]/gi, "").slice(0, 20) || Date.now().toString(36), titulo, tipo, valor, productos: prods, desde, hasta, activa: o.activa !== false });
      }
      Object.assign(c, { banco, titular, clabe, cambio: Date.now() });
      await b.db1(["SET", LLAVE, JSON.stringify(c)]);
      return res.status(200).json(c);
    }
    return res.status(405).end();
  } catch (e) { return res.status(503).json({ error: "no-disponible" }); }
};
module.exports.clabeOk = clabeOk;

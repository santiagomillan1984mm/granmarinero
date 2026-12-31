// Pedidos de la tienda.
// POST (público) {items:[{k,q,n,s,p}], cliente:{nombre,tel,ciudad,dir}, entrega, pago, total} -> {folio}
// GET (vendedor) -> últimos pedidos.  POST {folio, estado} (vendedor) -> cambia el estado.  POST {folio, borrar:true} (vendedor) -> lo elimina.
const b = require("./_base");
const ESTADOS = ["nuevo", "pagado", "enviado", "entregado", "cancelado"];
const txt = (x, max) => String(x == null ? "" : x).replace(/[<>]/g, "").trim().slice(0, max);
module.exports = async (req, res) => {
  b.sinCache(res);
  if (!b.hayBase()) return res.status(503).json({ error: "sin-base" });
  try {
    const x = b.cuerpo(req);
    if (req.method === "GET") {
      if (!await b.esVendedor(req)) return res.status(401).json({ error: "sesion" });
      const folios = await b.db1(["LRANGE", "gm:pedidos", 0, 199]);
      if (!folios || !folios.length) return res.status(200).json([]);
      const vals = await b.db1(["MGET", ...folios.map((f) => "gm:pedido:" + f)]);
      return res.status(200).json(vals.map((v) => { try { return JSON.parse(v); } catch (_) { return null; } }).filter(Boolean));
    }
    if (req.method !== "POST") return res.status(405).end();
    if (!b.origenOk(req)) return res.status(403).json({ error: "origen" });
    if (x.borrar) {
      if (!await b.esVendedor(req)) return res.status(401).json({ error: "sesion" });
      if (!/^GM-\d{1,6}$/.test(x.folio || "")) return res.status(400).json({ error: "datos" });
      await b.db([["DEL", "gm:pedido:" + x.folio], ["LREM", "gm:pedidos", 0, x.folio]]);
      // El contador vuelve al número del último pedido que queda (si no queda ninguno, el siguiente será GM-0001).
      const quedan = (await b.db1(["LRANGE", "gm:pedidos", 0, 499])) || [];
      const max = quedan.reduce((m, f) => Math.max(m, Number(String(f).slice(3)) || 0), 0);
      await b.db1(["SET", "gm:pedido:seq", String(max)]);
      return res.status(200).json({ ok: true, siguiente: "GM-" + String(max + 1).padStart(4, "0") });
    }
    if (x.estado) {
      if (!await b.esVendedor(req)) return res.status(401).json({ error: "sesion" });
      if (!ESTADOS.includes(x.estado) || !/^GM-\d{1,6}$/.test(x.folio || "")) return res.status(400).json({ error: "datos" });
      const v = await b.db1(["GET", "gm:pedido:" + x.folio]); if (!v) return res.status(404).json({ error: "no-existe" });
      const p = JSON.parse(v); p.estado = x.estado; p.cambio = Date.now();
      await b.db1(["SET", "gm:pedido:" + x.folio, JSON.stringify(p), "EX", 86400 * 400]);
      return res.status(200).json(p);
    }
    // Nuevo pedido: máximo 10 por hora por conexión.
    const k = "gm:lim-pedido:" + Math.floor(Date.now() / 3600000) + ":" + b.ipDe(req);
    const [n] = await b.db([["INCR", k], ["EXPIRE", k, 3700]]);
    if (Number(n) > 10) return res.status(429).json({ error: "espera" });
    const items = (Array.isArray(x.items) ? x.items : []).slice(0, 40).map((i) => ({
      k: txt(i.k, 24), n: txt(i.n, 80), s: txt(i.s, 12), q: Math.max(1, Math.min(99, Math.round(Number(i.q) || 1))),
      p: Math.max(0, Math.min(100000, Math.round(Number(i.p) || 0))), of: !!i.of }));
    const c = x.cliente || {};
    const cliente = { nombre: txt(c.nombre, 80), tel: txt(c.tel, 20).replace(/[^\d+ ]/g, ""), ciudad: txt(c.ciudad, 80), dir: txt(c.dir, 200) };
    const entrega = x.entrega === "local" ? "local" : "nacional", pago = x.pago === "efectivo" ? "efectivo" : "transferencia";
    if (!items.length || cliente.nombre.length < 2 || cliente.tel.replace(/\D/g, "").length < 10 || cliente.dir.length < 4) return res.status(400).json({ error: "datos" });
    const total = items.reduce((s, i) => s + i.p * i.q, 0);
    const num = await b.db1(["INCR", "gm:pedido:seq"]), folio = "GM-" + String(num).padStart(4, "0");
    const pedido = { folio, fecha: Date.now(), items, cliente, entrega, pago, total, idioma: x.idioma === "en" ? "en" : "es", estado: "nuevo" };
    await b.db([["SET", "gm:pedido:" + folio, JSON.stringify(pedido), "EX", 86400 * 400], ["LPUSH", "gm:pedidos", folio], ["LTRIM", "gm:pedidos", 0, 499]]);
    return res.status(200).json({ folio });
  } catch (e) { return res.status(503).json({ error: "no-disponible" }); }
};

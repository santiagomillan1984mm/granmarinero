// Sesión del modo vendedor. POST ?accion=entrar {clave} · POST ?accion=salir · GET (¿hay sesión?)
const b = require("./_base");
module.exports = async (req, res) => {
  b.sinCache(res);
  const accion = new URL(req.url, "https://x").searchParams.get("accion");
  try {
    if (req.method === "POST" && accion === "entrar") return await b.entrar(req, res);
    if (req.method === "POST" && accion === "salir") return await b.salir(req, res);
    if (req.method === "GET") {
      if (!b.hayBase() || !process.env.GM_VENDEDOR_CLAVE) return res.status(200).json({ ok: false, falta: !b.hayBase() ? "base" : "clave" });
      return res.status(200).json({ ok: await b.esVendedor(req) });
    }
    return res.status(405).end();
  } catch (e) { return res.status(503).json({ error: "no-disponible" }); }
};

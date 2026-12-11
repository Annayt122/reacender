// GET /api/status?id=...: diz só se o pedido já foi pago (a página do Pix pergunta isso de tempos em tempos).

const C = require('./_cakto');

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return C.responder(res, 405, { erro: 'metodo' });
  }
  if (!C.ativo()) return C.responder(res, 503, { erro: 'indisponivel' });

  const id = String((req.query && req.query.id) || new URL(req.url, 'http://x').searchParams.get('id') || '');
  if (!/^[0-9a-fA-F-]{32,36}$/.test(id)) return C.responder(res, 400, { erro: 'id' });

  if (!C.permitir('status:' + C.ipDoCliente(req), 40, 60 * 1000)) {
    return C.responder(res, 429, { erro: 'limite', esperar: 15 });
  }

  let r;
  try {
    r = await C.chamar('GET', '/public_api/orders/' + encodeURIComponent(id) + '/', { tempo: 10000 });
  } catch (e) {
    return C.responder(res, 504, { erro: 'falha' });
  }
  if (r.status === 200 && r.dados) return C.responder(res, 200, { status: r.dados.status || 'desconhecido' });
  if (r.status === 404) return C.responder(res, 200, { status: 'desconhecido' });
  if (r.status === 429) return C.responder(res, 429, { erro: 'limite', esperar: r.esperar || 15 });
  return C.responder(res, 502, { erro: 'falha' });
};

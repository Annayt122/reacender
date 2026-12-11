// GET /api/checkout-config: diz à página se o pagamento no site está ligado.
// Fica ligado quando CAKTO_CLIENT_ID e CAKTO_CLIENT_SECRET existem nas variáveis de ambiente da Vercel.
// Sem elas, o site continua mandando o comprador para o checkout da Cakto, como antes.

const C = require('./_cakto');

module.exports = async (req, res) => {
  if (!C.ativo()) return C.responder(res, 200, { ativo: false }, 'public, max-age=0, s-maxage=60');
  const taxa = await C.taxaServico();
  return C.responder(res, 200, {
    ativo: true,
    // O SDK do cartão roda no navegador e só precisa do client_id (que não é segredo).
    sdk: process.env.CAKTO_SDK_CLIENT_ID || process.env.CAKTO_CLIENT_ID,
    taxa: taxa == null ? C.CATALOGO.taxaServicoPadrao : taxa,
  }, 'public, max-age=0, s-maxage=300, stale-while-revalidate=600');
};

// POST /api/pagar: cria a cobrança na Cakto (Pix ou cartão) sem o comprador sair do site.
// O cartão chega aqui só como token de uso único, gerado no navegador pelo SDK da Cakto.

const C = require('./_cakto');

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return C.responder(res, 405, { erro: 'metodo' });
  }
  if (!C.ativo()) return C.responder(res, 503, { erro: 'indisponivel' });
  if (!C.mesmaOrigem(req)) return C.responder(res, 403, { erro: 'origem' });

  const ip = C.ipDoCliente(req);
  if (!C.permitir('pagar:' + ip, 12, 10 * 60 * 1000)) {
    return C.responder(res, 429, { erro: 'limite', mensagem: 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.' });
  }

  const b = C.lerCorpo(req);
  if (!b) return C.responder(res, 400, { erro: 'dados', mensagem: 'Pedido inválido.' });

  const achado = C.pacote(String(b.pacote || ''));
  if (!achado || !achado.pacote.oferta) {
    return C.responder(res, 400, { erro: 'pacote', mensagem: 'Este pacote não está disponível agora.' });
  }

  const cli = C.validarCliente(b.cliente || {});
  // Livro impresso: sem endereço completo, a Cakto recusa (e você não teria para onde enviar).
  const ent = achado.pacote.fisico ? C.validarEndereco(b.endereco) : null;
  const errosCampos = cli.erros.concat(ent ? ent.erros : []);
  if (errosCampos.length) {
    return C.responder(res, 400, { erro: 'dados', campos: errosCampos, mensagem: 'Confira os campos marcados.' });
  }

  const metodo = b.metodo === 'cartao' ? 'cartao' : b.metodo === 'pix' ? 'pix' : null;
  if (!metodo) return C.responder(res, 400, { erro: 'dados', mensagem: 'Escolha Pix ou cartão.' });

  const idem = String(b.idem || '');
  if (!/^[A-Za-z0-9-]{16,100}$/.test(idem)) return C.responder(res, 400, { erro: 'dados', mensagem: 'Pedido inválido.' });

  const fingerprint = String(b.fingerprint || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 100) || idem;

  const payload = {
    paymentMethod: metodo === 'pix' ? 'pix' : 'credit_card',
    customer: {
      name: cli.nome,
      email: cli.email,
      phone: cli.telefone,
      docType: 'cpf',
      docNumber: cli.cpf,
      fingerprint,
      ...(ip ? { ip } : {}),
    },
    items: [{ offerId: achado.pacote.oferta, quantity: 1 }],
  };
  if (ent) payload.address = ent.endereco;
  const meta = C.utms(b.utm);
  if (Object.keys(meta).length) payload.metadata = meta;

  if (metodo === 'cartao') {
    const tokenCartao = String((b.cartao && b.cartao.token) || '');
    const ref = String(b.antifraude || '');
    if (!tokenCartao || tokenCartao.length > 400 || !ref || ref.length > 200) {
      return C.responder(res, 400, { erro: 'cartao', mensagem: 'Confira os dados do cartão.' });
    }
    payload.card = { token: tokenCartao };
    payload.installments = 1;
    payload.antifraud_profiling_attempt_reference = ref;
  }

  let r;
  try {
    r = await C.chamar('POST', '/public_api/payments/', {
      corpo: payload,
      cabecalhos: { 'X-Idempotency-Key': idem },
      tempo: 30000,
    });
  } catch (e) {
    console.error('[checkout] falha ao chamar a Cakto:', e.name, e.message);
    // Com a mesma chave de idempotência, repetir não cobra duas vezes.
    return C.responder(res, 504, { erro: 'falha', tentar: true, mensagem: 'O pagamento demorou para responder. Tente de novo.' });
  }

  if (r.status === 200 || r.status === 201) {
    const d = r.dados || {};
    const saida = { id: d.id, ref: d.refId, status: d.status, valor: d.amount };
    if (d.pix && d.pix.qrCode) saida.pix = { codigo: d.pix.qrCode, expira: d.pix.expirationDate || null };
    return C.responder(res, 200, saida);
  }

  const erro = C.lerErro(r.dados);
  console.error('[checkout] Cakto respondeu', r.status, JSON.stringify({ campos: erro.campos, mensagem: erro.mensagem }));

  if (r.status === 400 || r.status === 422) {
    const doCartao = erro.campos.includes('cartao');
    return C.responder(res, 400, {
      erro: doCartao ? 'cartao' : 'dados',
      campos: erro.campos,
      mensagem: doCartao ? 'Confira os dados do cartão.' : (erro.mensagem || 'Confira os seus dados.'),
    });
  }
  if (r.status === 409) {
    // "payload diferente": a página manda de novo com outra chave. "Em processamento": espera e repete a mesma.
    const outraChave = /payload/i.test(erro.mensagem);
    return C.responder(res, 409, { erro: outraChave ? 'chave' : 'processando', tentar: true, mensagem: 'Seu pagamento ainda está sendo processado.' });
  }
  if (r.status === 429) return C.responder(res, 429, { erro: 'limite', esperar: r.esperar, mensagem: 'Muitas tentativas. Espere um pouco e tente de novo.' });
  if (r.status === 401 || r.status === 403) return C.responder(res, 503, { erro: 'indisponivel' });
  return C.responder(res, 502, { erro: 'falha', tentar: true, mensagem: 'O pagamento está instável agora. Tente de novo em instantes.' });
};

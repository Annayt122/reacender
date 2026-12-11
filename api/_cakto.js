// Funções compartilhadas pelas rotas de pagamento (a Vercel não publica arquivos de /api que começam com "_").
// As chaves da Cakto ficam só nas variáveis de ambiente da Vercel, nunca no código do site.

const CATALOGO = require('../catalogo.json');

const BASE = (process.env.CAKTO_API_BASE || 'https://api.cakto.com.br').replace(/\/+$/, '');

function ativo() {
  return Boolean(process.env.CAKTO_CLIENT_ID && process.env.CAKTO_CLIENT_SECRET);
}

// ---------- token OAuth (reaproveitado enquanto vale; a Cakto dá 10 horas) ----------
let tokenCache = null; // { valor, expira }
let tokenPedido = null;

async function token(forcar) {
  if (!forcar && tokenCache && Date.now() < tokenCache.expira) return tokenCache.valor;
  if (!tokenPedido) {
    tokenPedido = (async () => {
      const r = await comTempo(BASE + '/public_api/token/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({
          client_id: process.env.CAKTO_CLIENT_ID,
          client_secret: process.env.CAKTO_CLIENT_SECRET,
        }).toString(),
      }, 15000);
      const d = await lerJson(r);
      if (!r.ok || !d || !d.access_token) {
        const e = new Error('token_cakto_' + r.status);
        e.status = r.status;
        throw e;
      }
      const vida = Math.max(60, Number(d.expires_in) || 3600);
      tokenCache = { valor: d.access_token, expira: Date.now() + (vida - 300) * 1000 };
      return tokenCache.valor;
    })().finally(() => { tokenPedido = null; });
  }
  return tokenPedido;
}

function comTempo(url, opcoes, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { ...opcoes, signal: ctrl.signal }).finally(() => clearTimeout(t));
}

async function lerJson(r) {
  const txt = await r.text();
  if (!txt) return null;
  try { return JSON.parse(txt); } catch (_) { return { _texto: txt.slice(0, 300) }; }
}

// Chama a API da Cakto. Com 401 pega um token novo e tenta uma vez de novo.
async function chamar(metodo, caminho, { corpo, cabecalhos = {}, tempo = 25000 } = {}, segunda) {
  const tk = await token(Boolean(segunda));
  const r = await comTempo(BASE + caminho, {
    method: metodo,
    headers: {
      Authorization: 'Bearer ' + tk,
      Accept: 'application/json',
      ...(corpo ? { 'Content-Type': 'application/json' } : {}),
      ...cabecalhos,
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  }, tempo);
  if (r.status === 401 && !segunda) return chamar(metodo, caminho, { corpo, cabecalhos, tempo }, true);
  return { status: r.status, dados: await lerJson(r), esperar: Number(r.headers.get('retry-after')) || null };
}

// ---------- taxa de serviço que a Cakto cobra do comprador (para mostrar o total certo) ----------
let taxaCache = null; // { valor, expira }

async function taxaServico() {
  if (taxaCache && Date.now() < taxaCache.expira) return taxaCache.valor;
  try {
    const r = await chamar('GET', '/public_api/fees/', { tempo: 10000 });
    if (r.status !== 200 || !r.dados) throw new Error('fees_' + r.status);
    const taxas = Array.isArray(r.dados.customerFees) ? r.dados.customerFees : [];
    let soma = 0;
    for (const t of taxas) {
      if (t.paymentMethod && !['pix', 'credit_card'].includes(t.paymentMethod)) continue;
      soma += Number(t.amount) || 0;
    }
    const valor = Math.round(soma * 100) / 100;
    taxaCache = { valor, expira: Date.now() + 60 * 60 * 1000 };
    return valor;
  } catch (e) {
    console.error('[checkout] não consegui ler a taxa de serviço:', e.message);
    return null;
  }
}

// ---------- catálogo ----------
function pacote(id) {
  for (const [livroId, livro] of Object.entries(CATALOGO.livros)) {
    for (const p of livro.pacotes) if (p.id === id) return { livroId, livro, pacote: p };
  }
  return null;
}

// ---------- quem está pedindo ----------
function ipDoCliente(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || String(req.headers['x-real-ip'] || '') || (req.socket && req.socket.remoteAddress) || '';
}

function mesmaOrigem(req) {
  const origem = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origem) {
    try { return new URL(origem).host === host; } catch (_) { return false; }
  }
  const site = req.headers['sec-fetch-site'];
  return !site || site === 'same-origin';
}

// Limite simples por IP, por instância (segura curiosos; a Cakto também limita do lado dela).
const tentativas = new Map();
function permitir(chave, maximo, janelaMs) {
  const agora = Date.now();
  const lista = (tentativas.get(chave) || []).filter((t) => agora - t < janelaMs);
  if (lista.length >= maximo) { tentativas.set(chave, lista); return false; }
  lista.push(agora);
  tentativas.set(chave, lista);
  if (tentativas.size > 5000) tentativas.clear();
  return true;
}

// ---------- validação dos dados do comprador ----------
const so = (v) => String(v == null ? '' : v).replace(/\D/g, '');

function cpfValido(v) {
  const c = so(v);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  for (const n of [9, 10]) {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i);
    const d = ((s * 10) % 11) % 10;
    if (d !== Number(c[n])) return false;
  }
  return true;
}

function telefone(v) {
  let t = so(v);
  if ((t.length === 12 || t.length === 13) && t.startsWith('55')) t = t.slice(2);
  return /^[1-9]{2}9?\d{8}$/.test(t) ? t : null;
}

function validarCliente(c) {
  const erros = [];
  const nome = String(c.nome || '').replace(/\s+/g, ' ').trim();
  if (nome.length < 5 || nome.length > 120 || nome.split(' ').length < 2) erros.push('nome');
  const email = String(c.email || '').trim().toLowerCase();
  if (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) erros.push('email');
  const tel = telefone(c.telefone);
  if (!tel) erros.push('telefone');
  const cpf = so(c.cpf);
  if (!cpfValido(cpf)) erros.push('cpf');
  return { erros, nome, email, telefone: tel ? '55' + tel : '', cpf };
}

// Endereço de entrega (só nos pacotes com livro impresso). A Cakto exige quando o produto mostra os campos de endereço.
const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
const texto = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function validarEndereco(e) {
  e = e && typeof e === 'object' ? e : {};
  const erros = [];
  const cep = so(e.cep);
  if (cep.length !== 8 || /^0+$/.test(cep)) erros.push('cep');
  const rua = texto(e.rua, 120);
  if (rua.length < 2) erros.push('rua');
  const numero = texto(e.numero, 15);
  if (!numero) erros.push('numero');
  const bairro = texto(e.bairro, 80);
  if (bairro.length < 2) erros.push('bairro');
  const cidade = texto(e.cidade, 80);
  if (cidade.length < 2) erros.push('cidade');
  const uf = texto(e.uf, 2).toUpperCase();
  if (!UFS.includes(uf)) erros.push('uf');
  const complemento = texto(e.complemento, 60);
  const endereco = { country: 'BR', state: uf, city: cidade, zipcode: cep, street: rua, neighborhood: bairro, number: numero };
  if (complemento) endereco.complement = complemento;
  return { erros, endereco };
}

function utms(u) {
  const saida = {};
  if (!u || typeof u !== 'object') return saida;
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'sck']) {
    const v = String(u[k] == null ? '' : u[k]).trim().slice(0, 200);
    if (v) saida[k] = v;
  }
  return saida;
}

// Transforma o erro 400 da Cakto em campos que a página entende.
const ROTULOS = {
  name: 'nome', email: 'email', phone: 'telefone', docNumber: 'cpf', docType: 'cpf',
  card: 'cartao', token: 'cartao', items: 'pacote', offerId: 'pacote',
  address: 'endereco', zipcode: 'cep', street: 'rua', number: 'numero', complement: 'complemento',
  neighborhood: 'bairro', city: 'cidade', state: 'uf',
};
function lerErro(dados) {
  const campos = new Set();
  let mensagem = '';
  const andar = (v, rotulo) => {
    if (v == null) return;
    if (typeof v === 'string') {
      if (!mensagem) mensagem = v;
      if (rotulo) campos.add(rotulo);
      return;
    }
    if (Array.isArray(v)) { v.forEach((x) => andar(x, rotulo)); return; }
    // Dentro de "card", um erro em "number" é do cartão, não do número da casa.
    if (typeof v === 'object') for (const [k, x] of Object.entries(v)) andar(x, rotulo === 'cartao' ? 'cartao' : (ROTULOS[k] || rotulo));
  };
  andar(dados, '');
  return { campos: [...campos], mensagem: String(mensagem).slice(0, 200) };
}

function responder(res, status, corpo, cache) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cache || 'no-store');
  res.end(JSON.stringify(corpo));
}

function lerCorpo(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (_) { b = null; } }
  return b && typeof b === 'object' ? b : null;
}

module.exports = {
  ativo, chamar, taxaServico, pacote, ipDoCliente, mesmaOrigem, permitir,
  validarCliente, validarEndereco, utms, lerErro, responder, lerCorpo, CATALOGO,
};

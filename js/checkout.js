/* ===== Página de pagamento: Pix e cartão sem sair do site =====
   - Pacote com livro impresso ("fisico" no catalogo.json): pede o endereço, com busca pelo CEP.
   - Cartão: o SDK da Cakto transforma os dados num token aqui no navegador. O número do cartão
     nunca passa pelo nosso servidor.
   - Pix: mostra o código e o QR Code e confere sozinho quando o pagamento cai. */
(() => {
  'use strict';
  const RC = window.RC;
  const form = document.getElementById('ck-form');
  if (!RC || !form) return;

  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
  const so = (v) => String(v == null ? '' : v).replace(/\D/g, '');
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = RC.esc;
  const uuid = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = crypto.getRandomValues(new Uint8Array(1))[0] & 15;
      return (c === 'x' ? r : (r & 3) | 8).toString(16);
    }));

  const ICONES = {
    copiar: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/><path d="M13 7V4.8A1.8 1.8 0 0011.2 3H4.8A1.8 1.8 0 003 4.8v6.4A1.8 1.8 0 004.8 13H7"/></svg>',
    certo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  };
  $$('[data-icone]').forEach((el) => { el.innerHTML = RC.ICONE[el.dataset.icone] || ''; });

  const depois = $('#ck-depois');
  const alerta = $('#ck-alerta');
  const botaoPagar = $('#ck-pagar');
  const cfgP = RC.config();

  let A = null;          // o pacote no carrinho: { livroId, livro, pacote }
  let CAT = null;
  let CFG = null;        // { ativo, sdk, taxa }
  let taxa = 0;
  let metodo = 'pix';
  let enviando = false;
  let pendente = null;   // tentativa sem resposta certa: repetir com a mesma chave não cobra duas vezes
  let acompanhamento = null;

  /* ---------- valores ---------- */
  const centavos = (v) => Math.round(Number(v) * 100) / 100;
  const totais = () => {
    const p = A.pacote;
    return {
      total: centavos(p.preco + taxa),
      de: p.de ? centavos(p.de + taxa) : null,
      eco: p.de ? centavos(p.de - p.preco) : 0,
    };
  };

  const desenharResumo = () => {
    const p = A.pacote;
    const t = totais();
    const itens = p.itens.map((i) => '<div class="ck-it"><div class="th"><img src="' + esc(i.capa) + '" alt="" width="40" height="60"><i>1</i></div>'
      + '<div class="n">' + RC.nq(i.nome) + '</div><div class="v">' + RC.preco(i.preco, i.de) + '</div></div>').join('');
    $('#ck-resumo').innerHTML = itens + '<div class="ck-linhas">'
      + '<div><span>Subtotal</span><span>' + RC.brl(p.preco) + '</span></div>'
      + (p.fisico ? '<div><span>Frete</span><span>Grátis</span></div>' : '')
      + (taxa ? '<div><span>Taxa de serviço</span><span>' + RC.brl(taxa) + '</span></div>' : '')
      + (t.eco ? '<div class="eco"><span>Você economiza</span><span>' + RC.brl(t.eco) + '</span></div>' : '')
      + '<div class="tot"><span>Total</span><span><small>BRL</small>' + RC.brl(t.total) + '</span></div></div>';

    const de = $('.ck-de-total');
    de.hidden = !t.de;
    de.textContent = t.de ? RC.brl(t.de) : '';
    $('.ck-valor-total').textContent = RC.brl(t.total);
    $('#ck-resbar').hidden = false;

    const n = p.itens.length;
    $('#ck-fim').innerHTML = '<div class="th"><img src="' + esc(p.itens[0].capa) + '" alt="" width="34" height="52"></div>'
      + '<div class="t"><b>Total</b><span>' + n + (n > 1 ? ' itens' : ' item') + '</span></div>'
      + '<div class="v">' + (t.de ? '<s>' + RC.brl(t.de) + '</s>' : '') + '<small>BRL</small><b>' + RC.brl(t.total) + '</b></div>';
  };

  const desenharTopo = () => {
    const av = A.livro.avaliacao;
    const p = $('#ck-av');
    if (av && av.nota) {
      p.innerHTML = '<span class="estrelas" aria-hidden="true">★★★★★</span>Nota ' + esc(av.nota) + ' de 5'
        + (av.total ? ' em ' + esc(av.total) + ' avaliações' : '') + ' de compradores verificados.';
    }
    p.hidden = !(av && av.nota);
    $('#ck-entrega').hidden = !A.pacote.fisico;
    $('#ck-sacola').href = (A.livro.pagina || 'index.html') + '#carrinho';
  };

  /* ---------- forma de pagamento ---------- */
  const escolherMetodo = (m) => {
    metodo = m === 'cartao' ? 'cartao' : 'pix';
    $$('.ck-opc').forEach((o) => {
      const on = o.dataset.opc === metodo;
      o.classList.toggle('sel', on);
      o.querySelector('input').checked = on;
    });
    $$('.ck-corpo-opc').forEach((c) => c.classList.toggle('on', c.dataset.para === metodo));
    if (metodo === 'cartao') prepararSdk().catch(() => {});
  };
  $$('.ck-opc input').forEach((i) => i.addEventListener('change', () => escolherMetodo(i.value)));

  /* ---------- máscaras ---------- */
  const MASCARA = {
    cpf: (v) => so(v).slice(0, 11).replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2'),
    telefone: (v) => {
      let d = so(v);
      if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
      d = d.slice(0, 11);
      if (d.length <= 2) return d ? '(' + d : '';
      if (d.length <= 6) return '(' + d.slice(0, 2) + ') ' + d.slice(2);
      if (d.length <= 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
      return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
    },
    cep: (v) => so(v).slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2'),
    'cc-num': (v) => so(v).slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 '),
    'cc-val': (v) => {
      let d = so(v).slice(0, 4);
      if (d.length === 1 && d > '1') d = '0' + d;
      return d.length > 2 ? d.slice(0, 2) + ' / ' + d.slice(2) : d;
    },
    'cc-cvv': (v) => so(v).slice(0, 4),
  };
  Object.keys(MASCARA).forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', (e) => {
      const m = MASCARA[id];
      let novo = m(el.value);
      const antes = el._ultimo || '';
      // Apagou só um separador (")", "-", "/"): apaga também o número antes dele.
      if (e.inputType && e.inputType.indexOf('delete') === 0 && so(novo) === so(antes) && novo.length >= antes.length && antes) {
        novo = m(so(novo).slice(0, -1));
      }
      el.value = novo;
      el._ultimo = novo;
    });
  });

  /* ---------- validação ---------- */
  const emailOk = (v) => v.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
  const nomeOk = (v) => v.length >= 5 && v.length <= 120 && v.split(' ').length >= 2;
  const cpfOk = (v) => {
    const c = so(v);
    if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
    for (const n of [9, 10]) {
      let s = 0;
      for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i);
      if (((s * 10) % 11) % 10 !== Number(c[n])) return false;
    }
    return true;
  };
  const telOk = (v) => /^[1-9]{2}9?\d{8}$/.test(so(v));
  const luhn = (n) => {
    let s = 0;
    let dobrar = false;
    for (let i = n.length - 1; i >= 0; i--) {
      let d = Number(n[i]);
      if (dobrar) { d *= 2; if (d > 9) d -= 9; }
      s += d;
      dobrar = !dobrar;
    }
    return s % 10 === 0;
  };
  const validade = (v) => {
    const d = so(v);
    if (d.length !== 4) return null;
    const mes = Number(d.slice(0, 2));
    const ano = 2000 + Number(d.slice(2));
    if (mes < 1 || mes > 12 || new Date(ano, mes, 1) <= new Date()) return null;
    return { mes: d.slice(0, 2), ano: d.slice(2) };
  };

  const cliente = () => ({
    email: $('#email').value.trim().toLowerCase(),
    nome: $('#nome').value.replace(/\s+/g, ' ').trim(),
    cpf: so($('#cpf').value),
    telefone: so($('#telefone').value),
  });
  const endereco = () => ({
    cep: so($('#cep').value),
    rua: $('#rua').value.replace(/\s+/g, ' ').trim(),
    numero: $('#numero').value.trim(),
    complemento: $('#complemento').value.replace(/\s+/g, ' ').trim(),
    bairro: $('#bairro').value.replace(/\s+/g, ' ').trim(),
    cidade: $('#cidade').value.replace(/\s+/g, ' ').trim(),
    uf: $('#uf').value,
  });

  const validar = () => {
    const e = [];
    const c = cliente();
    if (!emailOk(c.email)) e.push('email');
    if (!nomeOk(c.nome)) e.push('nome');
    if (!cpfOk(c.cpf)) e.push('cpf');
    if (!telOk(c.telefone)) e.push('telefone');
    if (A.pacote.fisico) {
      const d = endereco();
      if (d.cep.length !== 8) e.push('cep');
      if (d.rua.length < 2) e.push('rua');
      if (!d.numero) e.push('numero');
      if (d.bairro.length < 2) e.push('bairro');
      if (d.cidade.length < 2) e.push('cidade');
      if (!d.uf) e.push('uf');
    }
    if (metodo === 'cartao') {
      const n = so($('#cc-num').value);
      if (n.length < 13 || !luhn(n)) e.push('cc-num');
      if (!validade($('#cc-val').value)) e.push('cc-val');
      if (so($('#cc-cvv').value).length < 3) e.push('cc-cvv');
      if ($('#cc-nome').value.trim().length < 2) e.push('cc-nome');
    }
    return e;
  };

  const marcar = (campos) => {
    let primeiro = null;
    campos.forEach((c) => {
      const caixa = $('[data-campo="' + c + '"]');
      if (!caixa || caixa.closest('[hidden]')) return;
      caixa.classList.add('erro');
      if (!primeiro) primeiro = caixa;
    });
    if (primeiro) {
      primeiro.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const campo = primeiro.querySelector('input, select');
      if (campo) setTimeout(() => campo.focus({ preventScroll: true }), 250);
    }
    return Boolean(primeiro);
  };
  form.addEventListener('input', (e) => {
    const caixa = e.target.closest('.ck-campo');
    if (caixa) caixa.classList.remove('erro');
    guardarDados();
  });

  // "?" ao lado do campo: mostra para que ele serve
  $$('.ck-q').forEach((b) => b.addEventListener('click', () => {
    const caixa = b.closest('.ck-campo');
    const on = caixa.classList.toggle('dica-on');
    b.setAttribute('aria-expanded', on ? 'true' : 'false');
  }));

  // E-mail com erro de digitação comum (gmail.con, hotmial.com...): o acesso não chegaria.
  const TYPOS = {
    'gmail.con': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.cm': 'gmail.com', 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com',
    'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmail.com.br': 'gmail.com', 'gmaill.com': 'gmail.com',
    'hotmail.con': 'hotmail.com', 'hotmial.com': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'hotmail.co': 'hotmail.com', 'hotmai.com': 'hotmail.com',
    'outlok.com': 'outlook.com', 'outlook.con': 'outlook.com', 'outloo.com': 'outlook.com',
    'yahoo.con': 'yahoo.com', 'yaho.com': 'yahoo.com', 'yahoo.com.b': 'yahoo.com.br',
    'icloud.con': 'icloud.com', 'iclod.com': 'icloud.com', 'icoud.com': 'icloud.com',
  };
  const emailEl = $('#email');
  emailEl.addEventListener('blur', () => {
    const caixa = emailEl.closest('.ck-campo');
    const velho = caixa.querySelector('.sugestao');
    if (velho) velho.remove();
    const v = emailEl.value.trim().toLowerCase();
    const at = v.lastIndexOf('@');
    const certo = at > 0 && TYPOS[v.slice(at + 1)];
    if (!certo) return;
    const sugerido = v.slice(0, at + 1) + certo;
    const p = document.createElement('p');
    p.className = 'dica sugestao';
    p.style.display = 'block';
    p.innerHTML = 'Você quis dizer <button type="button" class="ck-link" style="padding:0">' + esc(sugerido) + '</button>?';
    p.querySelector('button').addEventListener('click', () => { emailEl.value = sugerido; p.remove(); guardarDados(); });
    caixa.appendChild(p);
  });

  /* ---------- guarda o que a pessoa digitou (só nesta aba; o cartão nunca é guardado) ---------- */
  const CAMPOS_GUARDADOS = ['email', 'nome', 'cpf', 'telefone', 'cep', 'rua', 'numero', 'complemento', 'bairro', 'cidade', 'uf'];
  let relogioGuardar = null;
  const guardarDados = () => {
    clearTimeout(relogioGuardar);
    relogioGuardar = setTimeout(() => {
      const d = {};
      CAMPOS_GUARDADOS.forEach((id) => { d[id] = document.getElementById(id).value; });
      RC.guardar('rc_cli', d, true);
    }, 300);
  };
  const restaurarDados = () => {
    const d = RC.ler('rc_cli', true);
    if (!d) return;
    CAMPOS_GUARDADOS.forEach((id) => {
      const el = document.getElementById(id);
      if (d[id] && !el.value) { el.value = d[id]; el._ultimo = d[id]; }
    });
    $('#uf').classList.toggle('cheio', Boolean($('#uf').value));
    if (so($('#cep').value).length === 8) mostrarEnvio();
  };

  /* ---------- endereço: busca pelo CEP ---------- */
  const buscarJson = async (url) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      return r.ok ? await r.json() : null;
    } finally { clearTimeout(t); }
  };
  const preencher = (id, v) => {
    const el = document.getElementById(id);
    if (!v || !el) return;
    el.value = v;
    if (id === 'uf') el.classList.add('cheio');
    el.closest('.ck-campo').classList.remove('erro');
  };
  const mostrarEnvio = () => {
    const f = (CAT && CAT.frete) || {};
    const caixa = $('#ck-envio');
    caixa.className = 'ck-envio pronto';
    caixa.innerHTML = '<span class="r" aria-hidden="true"></span><div><b>' + esc(f.nome || 'Correios') + '</b><small>'
      + esc([f.prazo, f.embalagem].filter(Boolean).join(' · ')) + '</small></div><span class="gr">Grátis</span>';
  };
  let cepBuscado = '';
  const buscarCep = async () => {
    const cep = so($('#cep').value);
    if (cep.length !== 8 || cep === cepBuscado) return;
    cepBuscado = cep;
    let d = null;
    try {
      const v = await buscarJson('https://viacep.com.br/ws/' + cep + '/json/');
      if (v && !v.erro) d = { rua: v.logradouro, bairro: v.bairro, cidade: v.localidade, uf: v.uf };
    } catch (_) {}
    if (!d) {
      try {
        const b = await buscarJson('https://brasilapi.com.br/api/cep/v1/' + cep);
        if (b && b.city) d = { rua: b.street, bairro: b.neighborhood, cidade: b.city, uf: b.state };
      } catch (_) {}
    }
    if (so($('#cep').value) !== cep) return; // mudou enquanto buscava
    mostrarEnvio();
    if (!d) {
      const caixa = $('[data-campo="cep"]');
      caixa.classList.add('erro');
      caixa.querySelector('.msg').textContent = 'Não achamos esse CEP. Confira os números ou preencha o endereço abaixo.';
      return;
    }
    preencher('rua', d.rua);
    preencher('bairro', d.bairro);
    preencher('cidade', d.cidade);
    preencher('uf', d.uf);
    guardarDados();
    (d.rua ? $('#numero') : $('#rua')).focus();
  };
  $('#cep').addEventListener('input', () => {
    $('[data-campo="cep"] .msg').textContent = 'Digite um CEP válido.';
    if (so($('#cep').value).length === 8) buscarCep();
  });
  $('#uf').addEventListener('change', () => $('#uf').classList.toggle('cheio', Boolean($('#uf').value)));

  /* ---------- SDK da Cakto (cartão): carrega só quando a pessoa escolhe cartão ---------- */
  let sdkP = null;
  const prepararSdk = () => {
    if (sdkP) return sdkP;
    sdkP = cfgP.then((cfg) => {
      if (!cfg || !cfg.sdk) throw new Error('sem_cliente');
      if (window.Cakto && window.Cakto.CaktoSDK) return cfg;
      return new Promise((ok, falha) => {
        const s = document.createElement('script');
        s.src = 'https://cakto-sdk.pages.dev/cakto-sdk.min.js';
        s.async = true;
        s.onload = () => ok(cfg);
        s.onerror = () => falha(new Error('sdk'));
        document.head.appendChild(s);
      });
    }).then((cfg) => {
      const sdk = new window.Cakto.CaktoSDK({ client_id: cfg.sdk });
      // O antifraude começa a observar a sessão agora; a referência dele vai junto com o pagamento.
      try { sdk.rcAntifraude = Promise.resolve(sdk.initAntifraud()).catch(() => null); } catch (_) { sdk.rcAntifraude = Promise.resolve(null); }
      return sdk;
    });
    sdkP.catch(() => { sdkP = null; });
    return sdkP;
  };

  const tokenizar = async (base) => {
    let sdk;
    try { sdk = await prepararSdk(); } catch (_) {
      mostrarAlerta('O pagamento com cartão não carregou. Confira a internet e tente de novo, ou pague com Pix.');
      return null;
    }
    const val = validade($('#cc-val').value);
    let tk;
    try {
      tk = await sdk.createToken({
        holderName: $('#cc-nome').value.replace(/\s+/g, ' ').trim().toUpperCase(),
        cardNumber: so($('#cc-num').value),
        expMonth: val.mes,
        expYear: val.ano,
        cvv: so($('#cc-cvv').value),
      });
    } catch (e) {
      const st = e && e.response && e.response.status;
      if (st === 400 || st === 422 || /inv[aá]lid|vencido/i.test(String(e && e.message))) {
        marcar(['cc-num']);
        mostrarAlerta('Confira os dados do cartão.');
      } else {
        mostrarAlerta('Não conseguimos falar com a operadora do cartão. Tente de novo em instantes, ou pague com Pix.');
      }
      return null;
    }
    if (!tk || !tk.cardToken) { mostrarAlerta('Confira os dados do cartão.'); return null; }
    try {
      await sdk.rcAntifraude;
      await Promise.race([sdk.completeAntifraudProfile(), esperar(4000)]);
    } catch (_) { /* o pagamento segue com a referência que já existe */ }
    let ref = '';
    try { ref = sdk.getAntifraudReference() || ''; } catch (_) {}
    return Object.assign({}, base, { cartao: { token: tk.cardToken }, antifraude: ref || base.idem });
  };

  /* ---------- envio ---------- */
  const fingerprint = () => {
    let f = RC.ler('rc_fp');
    if (!f) { f = uuid(); RC.guardar('rc_fp', f); }
    return f;
  };

  const carregando = (on) => {
    botaoPagar.disabled = on;
    botaoPagar.innerHTML = on ? '<span class="ck-girando"></span><span>Processando…</span>' : 'Pagar agora';
  };
  const mostrarAlerta = (html, alvo) => {
    const el = alvo || alerta;
    el.innerHTML = html;
    el.classList.add('on');
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const limparAlerta = () => { alerta.classList.remove('on'); alerta.innerHTML = ''; };
  const linkCakto = () => '<a href="' + esc(RC.linkCakto(A)) + '">pague pela página segura da Cakto</a>';

  const enviar = async (corpo) => {
    for (let i = 0; i < 4; i++) {
      let status = 0;
      let d = {};
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 45000);
        const r = await fetch('/api/pagar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(corpo),
          signal: ctrl.signal,
          credentials: 'same-origin',
        });
        clearTimeout(t);
        status = r.status;
        d = await r.json().catch(() => ({}));
      } catch (_) {
        d = { erro: 'falha' };
      }
      if (status === 200) return { ok: true, d };
      const semResposta = status === 0 || d.erro === 'falha' || d.erro === 'processando';
      if (d.erro === 'processando' && i < 3) { await esperar(2500 * (i + 1)); continue; }
      if (semResposta && i < 1) { await esperar(2000); continue; }
      if (semResposta) return { incerto: true, d };
      return { ok: false, status, d };
    }
    return { incerto: true, d: {} };
  };

  const tratarErro = (d) => {
    if (d.erro === 'dados' || d.erro === 'cartao') {
      const campos = [];
      (d.campos || []).forEach((c) => {
        if (c === 'cartao') campos.push('cc-num');
        else if (c === 'endereco') campos.push('cep');
        else campos.push(c);
      });
      if (d.erro === 'cartao' && !campos.length) campos.push('cc-num');
      marcar(campos);
      mostrarAlerta(esc(d.mensagem || 'Confira os campos marcados.'));
      return;
    }
    if (d.erro === 'pacote' || d.erro === 'indisponivel' || d.erro === 'origem') {
      mostrarAlerta('O pagamento aqui no site está fora do ar agora. Para não perder o seu pedido, ' + linkCakto() + '.');
      return;
    }
    if (d.erro === 'limite') { mostrarAlerta(esc(d.mensagem || 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.')); return; }
    mostrarAlerta(esc(d.mensagem || 'Não deu certo agora. Tente de novo em instantes.'));
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (enviando || !A) return;
    limparAlerta();
    $$('.ck-campo.erro').forEach((c) => c.classList.remove('erro'));
    const erros = validar();
    if (erros.length) { marcar(erros); return; }
    enviando = true;
    carregando(true);
    try { await pagar(); } catch (_) {
      mostrarAlerta('Não deu certo agora. Tente de novo em instantes.');
    } finally { enviando = false; carregando(false); }
  });

  const pagar = async () => {
    const cli = cliente();
    const base = { pacote: A.pacote.id, metodo, cliente: cli, fingerprint: fingerprint(), utm: RC.utms() };
    if (A.pacote.fisico) base.endereco = endereco();
    const cartaoAgora = metodo === 'cartao' ? [so($('#cc-num').value), so($('#cc-val').value), so($('#cc-cvv').value), $('#cc-nome').value.trim()] : null;
    const assinatura = JSON.stringify([base.pacote, metodo, cli, base.endereco || null, cartaoAgora]);

    let corpo;
    if (pendente && pendente.assinatura === assinatura) {
      corpo = pendente.corpo; // mesma chave e mesmo token: a Cakto devolve o resultado da primeira vez
    } else {
      base.idem = uuid();
      corpo = metodo === 'cartao' ? await tokenizar(base) : base;
      if (!corpo) return;
    }
    pendente = { assinatura, corpo };
    RC.px('AddPaymentInfo', RC.dadosPixel(A));

    const r = await enviar(corpo);
    if (r.incerto) {
      mostrarAlerta('O pagamento não respondeu a tempo. Toque em <b>Pagar agora</b> de novo: se a primeira tentativa já tiver passado, não cobramos duas vezes.');
      return;
    }
    pendente = null;
    if (!r.ok) { tratarErro(r.d || {}); return; }

    const d = r.d;
    const status = String(d.status || '');
    if (metodo === 'pix') {
      if (status === 'paid') { aprovado({ id: d.id, ref: d.ref, valor: d.valor, email: cli.email, endereco: base.endereco }); return; }
      if (!d.pix || !d.pix.codigo) { mostrarAlerta('Não conseguimos gerar o Pix agora. Tente de novo em instantes.'); return; }
      const pix = {
        id: d.id, ref: d.ref, codigo: d.pix.codigo, expira: d.pix.expira, valor: d.valor,
        email: cli.email, pacote: A.pacote.id, endereco: base.endereco || null, t: Date.now(),
      };
      RC.guardar('rc_pix', pix);
      mostrarPix(pix);
      return;
    }
    if (status === 'paid') { aprovado({ id: d.id, ref: d.ref, valor: d.valor, email: cli.email, endereco: base.endereco }); return; }
    if (['authorized', 'processing', 'waiting_payment', 'in_analysis'].includes(status) && d.id) {
      emAnalise({ id: d.id, ref: d.ref, valor: d.valor, email: cli.email, endereco: base.endereco });
      return;
    }
    marcar(['cc-num']);
    mostrarAlerta('O banco não aprovou o pagamento. Confira os dados, tente outro cartão ou pague com Pix, que aprova na hora.');
  };

  /* ---------- acompanhar o pedido até o pagamento cair ---------- */
  const PAGO = ['paid'];
  const PERDIDO = ['canceled', 'refused', 'blocked', 'refunded', 'chargedback', 'declined'];
  const expiraEm = (pix) => {
    if (!pix || !pix.expira) return null;
    const t = Date.parse(String(pix.expira).replace(' ', 'T'));
    return Number.isNaN(t) ? null : t;
  };

  const acompanhar = (pedido, aoMudar) => {
    let parado = false;
    let relogio = null;
    const inicio = Date.now();
    const agendar = (ms) => {
      clearTimeout(relogio);
      if (parado || document.hidden) return;
      relogio = setTimeout(checar, ms || (Date.now() - inicio < 120000 ? 4000 : 8000));
    };
    const checar = async () => {
      if (parado) return null;
      clearTimeout(relogio);
      let status = 0;
      let d = {};
      try {
        const r = await fetch('/api/status?id=' + encodeURIComponent(pedido.id), { cache: 'no-store', credentials: 'same-origin' });
        status = r.status;
        d = await r.json().catch(() => ({}));
      } catch (_) {}
      if (parado) return null;
      if (status === 200 && PAGO.includes(d.status)) { parar(); aoMudar('pago'); return 'pago'; }
      if (status === 200 && PERDIDO.includes(d.status)) { parar(); aoMudar('perdido'); return 'perdido'; }
      const exp = expiraEm(pedido);
      if (exp && Date.now() > exp + 3 * 60e3) { parar(); aoMudar('expirou'); return 'expirou'; }
      agendar(status === 429 ? (Number(d.esperar) || 15) * 1000 : 0);
      return 'esperando';
    };
    const aoVoltar = () => { if (document.hidden) clearTimeout(relogio); else checar(); };
    document.addEventListener('visibilitychange', aoVoltar);
    const parar = () => { parado = true; clearTimeout(relogio); document.removeEventListener('visibilitychange', aoVoltar); };
    checar();
    return { parar, checar };
  };

  const trocarTela = (html) => {
    if (acompanhamento) { acompanhamento.parar(); acompanhamento = null; }
    form.hidden = true;
    $('#ck-av').hidden = true;
    depois.hidden = false;
    depois.innerHTML = html;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const mostrarFormulario = (msg) => {
    if (acompanhamento) { acompanhamento.parar(); acompanhamento = null; }
    depois.hidden = true;
    depois.innerHTML = '';
    form.hidden = false;
    desenharTopo();
    if (msg) mostrarAlerta(msg);
  };

  /* ---------- tela do Pix ---------- */
  const carregarQr = () => (window.qrcode ? Promise.resolve() : new Promise((ok, falha) => {
    const s = document.createElement('script');
    s.src = 'js/vendor/qrcode.js';
    s.onload = ok;
    s.onerror = falha;
    document.head.appendChild(s);
  }));
  const desenharQr = async (codigo) => {
    const caixa = $('#ck-qr');
    try {
      await carregarQr();
      if (window.qrcode.stringToBytesFuncs && window.qrcode.stringToBytesFuncs['UTF-8']) window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs['UTF-8'];
      const q = window.qrcode(0, 'M');
      q.addData(codigo);
      q.make();
      if (caixa) caixa.innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    } catch (_) {
      if (caixa) caixa.closest('.ck-qrw').hidden = true;
    }
  };
  const copiar = async (texto) => {
    try { await navigator.clipboard.writeText(texto); return true; } catch (_) {}
    try {
      const t = document.createElement('textarea');
      t.value = texto;
      t.setAttribute('readonly', '');
      t.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(t);
      t.select();
      t.setSelectionRange(0, texto.length);
      const ok = document.execCommand('copy');
      t.remove();
      return ok;
    } catch (_) { return false; }
  };

  const mostrarPix = (pix) => {
    const valor = pix.valor != null && !Number.isNaN(Number(pix.valor)) ? Number(pix.valor) : totais().total;
    trocarTela('<div class="ck-pix">'
      + '<div class="ck-pix-cab"><span class="ic">' + RC.ICONE.pix + '</span><h2>Pague com Pix</h2><p class="valor">Valor: <b>' + RC.brl(valor) + '</b></p></div>'
      + '<div class="ck-cola"><p class="ck-rot">Pix copia e cola</p><div class="ck-codigo"><span id="ck-codigo"></span></div>'
      + '<button type="button" class="ck-copiar" id="ck-copiar">' + ICONES.copiar + '<span>Copiar código Pix</span></button></div>'
      + '<div class="ck-qrw"><p class="ck-rot">Ou leia o QR Code no app do banco</p><div class="ck-qr" id="ck-qr" role="img" aria-label="QR Code do Pix"></div></div>'
      + '<div class="ck-espera" role="status"><span class="ck-girando"></span><span id="ck-espera">Aguardando o pagamento…</span></div>'
      + '<p class="ck-expira" id="ck-expira"></p>'
      + '<ol class="ck-passos"><li>Abra o app do seu banco e entre na área Pix.</li><li>Escolha <b>Pix copia e cola</b> e cole o código. Ou leia o QR Code.</li>'
      + '<li>Confira o valor e confirme. A aprovação aparece aqui em segundos, e o acesso chega em <b>' + esc(pix.email || 'seu e-mail') + '</b>.</li></ol>'
      + '<div class="ck-acoes"><button type="button" class="ck-link" id="ck-ja-paguei">Já paguei</button>'
      + '<button type="button" class="ck-link fraco" id="ck-trocar">Trocar a forma de pagamento</button></div>'
      + '<div class="ck-alerta" id="ck-alerta-pix" role="alert"></div></div>');

    $('#ck-codigo').textContent = pix.codigo;
    desenharQr(pix.codigo);

    const botaoCopiar = $('#ck-copiar');
    botaoCopiar.addEventListener('click', async () => {
      const ok = await copiar(pix.codigo);
      if (ok) {
        botaoCopiar.classList.add('feito');
        botaoCopiar.lastElementChild.textContent = 'Código copiado! Agora cole no app do banco';
        setTimeout(() => { botaoCopiar.classList.remove('feito'); botaoCopiar.lastElementChild.textContent = 'Copiar código Pix'; }, 4000);
      } else {
        const sel = window.getSelection();
        const r = document.createRange();
        r.selectNodeContents($('#ck-codigo'));
        sel.removeAllRanges();
        sel.addRange(r);
        botaoCopiar.lastElementChild.textContent = 'Toque e segure no código para copiar';
      }
    });

    // contagem até o código vencer
    const exp = expiraEm(pix);
    const textoExp = $('#ck-expira');
    let relogioExp = null;
    const atualizarExp = () => {
      if (!exp || !document.body.contains(textoExp)) { clearInterval(relogioExp); return; }
      const falta = exp - Date.now();
      if (falta <= 0) { textoExp.textContent = 'Este código venceu.'; clearInterval(relogioExp); return; }
      if (falta > 3600e3) {
        const d = new Date(exp);
        textoExp.textContent = 'O código vale até ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ' de ' + d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + '.';
      } else {
        const m = Math.floor(falta / 60000);
        const s = Math.floor((falta % 60000) / 1000);
        textoExp.textContent = 'O código vale por ' + m + ':' + String(s).padStart(2, '0') + '.';
      }
    };
    atualizarExp();
    relogioExp = setInterval(atualizarExp, 1000);

    acompanhamento = acompanhar(pix, (estado) => {
      clearInterval(relogioExp);
      if (estado === 'pago') aprovado(pix);
      else if (estado === 'expirou') { RC.apagar('rc_pix'); mostrarFormulario('O código Pix venceu antes do pagamento. Toque em <b>Pagar agora</b> para gerar outro.'); }
      else { RC.apagar('rc_pix'); mostrarFormulario('Esse Pix foi cancelado. Toque em <b>Pagar agora</b> para gerar outro.'); }
    });

    $('#ck-ja-paguei').addEventListener('click', async () => {
      const txt = $('#ck-espera');
      txt.textContent = 'Conferindo o pagamento…';
      const r = acompanhamento ? await acompanhamento.checar() : null;
      if (r === 'esperando' && document.body.contains(txt)) {
        txt.textContent = 'Ainda não chegou. Depois de pagar, leva alguns segundos.';
        setTimeout(() => { if (document.body.contains(txt)) txt.textContent = 'Aguardando o pagamento…'; }, 6000);
      }
    });
    $('#ck-trocar').addEventListener('click', () => { RC.apagar('rc_pix'); mostrarFormulario(); });
  };

  /* ---------- cartão em análise ---------- */
  const emAnalise = (pedido) => {
    trocarTela('<div class="ck-pix"><div class="ck-pix-cab"><h2>Pagamento em análise</h2>'
      + '<p class="valor">O banco está conferindo o pagamento. Isso costuma levar menos de um minuto.</p></div>'
      + '<div class="ck-espera" role="status"><span class="ck-girando"></span><span>Aguardando a aprovação…</span></div>'
      + '<p class="ck-expira">Pode fechar esta página: se for aprovado, o acesso chega em ' + esc(pedido.email) + '.</p></div>');
    acompanhamento = acompanhar(pedido, (estado) => {
      if (estado === 'pago') aprovado(pedido);
      else mostrarFormulario('O banco não aprovou o pagamento. Tente outro cartão ou pague com Pix, que aprova na hora.');
    });
  };

  /* ---------- pagamento aprovado ---------- */
  const enderecoEmTexto = (e) => (e ? [e.rua + (e.numero ? ', ' + e.numero : ''), e.complemento, e.bairro, e.cidade + (e.uf ? '/' + e.uf : ''), e.cep ? 'CEP ' + String(e.cep).replace(/(\d{5})(\d{3})/, '$1-$2') : '']
    .filter(Boolean).join(' · ') : '');

  const aprovado = (pedido) => {
    const compras = RC.ler('rc_compras') || [];
    if (pedido.id && !compras.includes(pedido.id)) {
      const valor = Number(pedido.valor);
      RC.px('Purchase', RC.dadosPixel(A, Number.isNaN(valor) || !valor ? totais().total : valor), { eventID: 'pedido-' + pedido.id });
      RC.guardar('rc_compras', compras.concat(pedido.id).slice(-20));
    }
    RC.carrinho.limpar();
    RC.apagar('rc_pix');
    RC.apagar('rc_cli', true);
    const fisico = A.pacote.fisico;
    trocarTela('<div class="ck-ok"><div class="marca">' + ICONES.certo + '</div>'
      + '<h2>Pagamento aprovado!</h2>'
      + '<p>' + (fisico ? 'O e-book do ' : 'O acesso ao ') + '<b>' + esc(A.livro.nome) + '</b> foi enviado para <b>' + esc(pedido.email || 'o seu e-mail') + '</b>.</p>'
      + (pedido.ref ? '<p class="pedido">Pedido ' + esc(pedido.ref) + '</p>' : '')
      + (fisico ? '<div class="caixa"><b>Livro impresso:</b> vai pelos Correios para ' + esc(enderecoEmTexto(pedido.endereco)) + '. Quando ele for postado, você recebe o código de rastreio.</div>' : '')
      + '<div class="caixa"><b>Não achou o e-mail?</b> Procure no spam e na aba Promoções. Se não chegar em 10 minutos, <a href="index.html#contato">fale com a gente</a>.</div>'
      + '<a class="gv-btn" href="index.html">Voltar para a loja</a></div>');
  };

  /* ---------- resumo no celular ---------- */
  const barra = $('#ck-resbar button');
  barra.addEventListener('click', () => {
    const aberto = $('#ck-lado').classList.toggle('aberto');
    barra.setAttribute('aria-expanded', aberto ? 'true' : 'false');
  });

  /* ---------- começo ---------- */
  const iniciar = async () => {
    CAT = await RC.catalogo();
    if (!CAT) { $('#ck-vazio').hidden = false; return; }
    const q = new URLSearchParams(location.search);
    if (q.get('pacote') && RC.acharPacote(CAT, q.get('pacote'))) RC.carrinho.por(q.get('pacote'));
    A = RC.acharPacote(CAT, RC.carrinho.id());
    if (!A) { $('#ck-vazio').hidden = false; return; }

    taxa = Number(CAT.taxaServicoPadrao) || 0;
    desenharTopo();
    desenharResumo();
    restaurarDados();
    escolherMetodo(q.get('metodo') === 'cartao' ? 'cartao' : 'pix');

    // Pix gerado antes (o celular pode recarregar a página quando a pessoa vai ao app do banco)
    const salvo = RC.ler('rc_pix');
    const exp = expiraEm(salvo);
    const valeAinda = salvo && salvo.id && salvo.pacote === A.pacote.id && Date.now() - (salvo.t || 0) < 48 * 3600e3 && !(exp && Date.now() > exp + 3 * 60e3);
    if (valeAinda) mostrarPix(salvo);
    else { if (salvo) RC.apagar('rc_pix'); mostrarFormulario(); }

    CFG = await cfgP;
    if (!CFG || !CFG.ativo) {
      // Pagamento no site desligado (sem as chaves na Vercel): segue para o checkout da Cakto.
      location.replace(RC.linkCakto(A));
      return;
    }
    if (typeof CFG.taxa === 'number' && CFG.taxa !== taxa) { taxa = CFG.taxa; desenharResumo(); }
  };
  iniciar();
})();

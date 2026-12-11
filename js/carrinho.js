/* ===== Pacotes, carrinho lateral e o que a página de pagamento também usa =====
   Os pacotes de cada livro estão em catalogo.json (preço, oferta da Cakto, o que vem em cada um).
   Se o catálogo não carregar, a página fica como era: o botão leva ao checkout da Cakto (js/loja.js). */
(() => {
  'use strict';

  /* ---------- utilidades ---------- */
  const guardar = (k, v, sessao) => { try { (sessao ? sessionStorage : localStorage).setItem(k, JSON.stringify(v)); } catch (_) {} };
  const ler = (k, sessao) => { try { const v = (sessao ? sessionStorage : localStorage).getItem(k); return v ? JSON.parse(v) : null; } catch (_) { return null; } };
  const apagar = (k, sessao) => { try { (sessao ? sessionStorage : localStorage).removeItem(k); } catch (_) {} };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Como esc, mas sem quebrar "e-book" no hífen no fim da linha.
  const nq = (s) => esc(s).replace(/[0-9A-Za-zÀ-ÿ]+(?:-[0-9A-Za-zÀ-ÿ]+)+/g, '<span class="nq">$&</span>');
  const brl = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const preco = (v, de) => (Number(v) === 0 ? 'Grátis' : brl(v)) + (de ? '<s>' + brl(de) + '</s>' : '');

  /* ---------- de onde veio o comprador (UTMs do anúncio), guardado por 7 dias ---------- */
  const RASTREIO = /^(utm_[a-z]+|sck|src|fbclid|gclid|xcod)$/;
  const rastreio = () => {
    const atual = new URLSearchParams();
    new URLSearchParams(location.search).forEach((v, k) => { if (RASTREIO.test(k) && v) atual.append(k, v.slice(0, 200)); });
    const qs = atual.toString();
    if (qs) { guardar('rc_origem', { qs, t: Date.now() }); return qs; }
    const s = ler('rc_origem');
    return s && Date.now() - s.t < 7 * 864e5 ? s.qs : '';
  };
  const utms = () => {
    const q = new URLSearchParams(rastreio());
    const o = {};
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'sck'].forEach((k) => { const v = q.get(k); if (v) o[k] = v; });
    return o;
  };

  /* ---------- catálogo e carrinho (um pacote por vez: escolher outro troca) ---------- */
  let catalogoP = null;
  const catalogo = () => catalogoP || (catalogoP = fetch('catalogo.json', { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((c) => (c && c.livros ? c : null))
    .catch(() => null));

  const acharPacote = (cat, id) => {
    if (!cat || !id) return null;
    for (const livroId of Object.keys(cat.livros)) {
      const livro = cat.livros[livroId];
      const pacote = (livro.pacotes || []).find((p) => p.id === id && p.oferta);
      if (pacote) return { livroId, livro, pacote };
    }
    return null;
  };

  const carrinho = {
    id() { const c = ler('rc_carrinho'); return c && c.pacote && Date.now() - (c.t || 0) < 30 * 864e5 ? c.pacote : null; },
    por(id) { guardar('rc_carrinho', { pacote: id, t: Date.now() }); },
    limpar() { apagar('rc_carrinho'); },
  };

  /* ---------- pagamento no site ligado? Sem as chaves da Cakto na Vercel, segue para a Cakto ---------- */
  const config = () => {
    const c = ler('rc_cfg', true);
    if (c && Date.now() - c.t < 5 * 60e3) return Promise.resolve(c.v);
    const ctrl = new AbortController();
    const relogio = setTimeout(() => ctrl.abort(), 5000);
    return fetch('/api/checkout-config', { signal: ctrl.signal, credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((v) => { if (v) guardar('rc_cfg', { v, t: Date.now() }, true); return v; })
      .catch(() => null)
      .finally(() => clearTimeout(relogio));
  };

  const linkCakto = (a) => { const q = rastreio(); return 'https://pay.cakto.com.br/' + encodeURIComponent(a.pacote.oferta) + (q ? '?' + q : ''); };
  const linkCheckout = (metodo) => {
    const q = new URLSearchParams(rastreio());
    if (metodo) q.set('metodo', metodo);
    const s = q.toString();
    return '/checkout' + (s ? '?' + s : '');
  };

  /* ---------- Pixel do Meta ---------- */
  const px = (ev, dados, extra) => {
    try { if (window.fbq) { if (extra) window.fbq('track', ev, dados, extra); else window.fbq('track', ev, dados); } } catch (_) {}
  };
  const dadosPixel = (a, valor) => ({
    content_name: a.livro.nome + ' · ' + a.pacote.titulo,
    content_ids: [a.livro.chave],
    content_type: 'product',
    value: valor == null ? a.pacote.preco : valor,
    currency: 'BRL',
    num_items: 1,
  });

  const ICONE = {
    sacolaMais: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4.5 8.5h15l-1.2 12.5H5.7z"/><path d="M8.5 8.5V6.8a3.5 3.5 0 017 0v1.7"/><path d="M12 12.3v5.4M9.3 15h5.4"/></svg>',
    x: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/></svg>',
    lixo: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M3.5 5.5h13M8 5.5V3.8h4v1.7M5.3 5.5l.8 11h7.8l.8-11M8.4 8.6v5M11.6 8.6v5"/></svg>',
    caminhao: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M2.5 6.5h11v9h-11zM13.5 9.5h4l3 3.2v2.8h-7"/><circle cx="6.5" cy="17" r="1.8"/><circle cx="17" cy="17" r="1.8"/></svg>',
    pix: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5.283 18.36a3.505 3.505 0 0 0 2.493-1.032l3.6-3.6a.684.684 0 0 1 .946 0l3.613 3.613a3.504 3.504 0 0 0 2.493 1.032h.71l-4.56 4.56a3.647 3.647 0 0 1-5.156 0L4.85 18.36ZM18.428 5.627a3.505 3.505 0 0 0-2.493 1.032l-3.613 3.614a.67.67 0 0 1-.946 0l-3.6-3.6A3.505 3.505 0 0 0 5.283 5.64h-.434l4.573-4.572a3.646 3.646 0 0 1 5.156 0l4.559 4.559ZM1.068 9.422 3.79 6.699h1.492a2.483 2.483 0 0 1 1.744.722l3.6 3.6a1.73 1.73 0 0 0 2.443 0l3.614-3.613a2.482 2.482 0 0 1 1.744-.723h1.767l2.737 2.737a3.646 3.646 0 0 1 0 5.156l-2.736 2.736h-1.768a2.482 2.482 0 0 1-1.744-.722l-3.613-3.613a1.77 1.77 0 0 0-2.444 0l-3.6 3.6a2.483 2.483 0 0 1-1.744.722H3.791l-2.723-2.723a3.646 3.646 0 0 1 0-5.156"/></svg>',
  };

  // O que vem a mais no pacote, em uma linha (faixas do cartão e resumo do carrinho)
  const extras = (p) => p.itens.slice(1).map((i) => ({ txt: i.curto || i.nome, de: i.de, preco: i.preco }))
    .concat(p.fisico ? [{ txt: 'Frete grátis', preco: 0 }] : []);

  /* ---------- seletor de pacotes na página do livro ---------- */
  const livroDaPagina = (cat) => {
    const antigo = document.querySelector('.compra [data-cakto]');
    const livroId = antigo && Object.keys(cat.livros).find((k) => cat.livros[k].chave === antigo.dataset.cakto);
    return livroId ? { livroId, livro: cat.livros[livroId] } : null;
  };

  // Com o livro impresso à venda, as frases "nada é enviado" (data-impresso) mudam sozinhas.
  const ajustarTextos = (cat) => {
    const aqui = livroDaPagina(cat);
    const livros = aqui ? [aqui.livro] : Object.keys(cat.livros).map((k) => cat.livros[k]);
    const temImpresso = livros.some((l) => (l.pacotes || []).some((p) => p.fisico && p.oferta));
    if (!temImpresso) return;
    document.querySelectorAll('[data-impresso]').forEach((el) => { el.innerHTML = el.dataset.impresso; el.hidden = false; });
  };

  const montarSeletor = (cat) => {
    const caixa = document.querySelector('.compra');
    const aqui = livroDaPagina(cat);
    if (!caixa || !aqui) return false;
    const { livroId, livro } = aqui;
    const pacotes = (livro.pacotes || []).filter((p) => p.oferta);
    if (!pacotes.length) return false;

    let escolhido = (pacotes.find((p) => p.padrao) || pacotes[0]).id;
    const cartao = (p) => {
      const sel = p.id === escolhido;
      const itens = p.itens.map((i) => '<span class="pk-item"><img src="' + esc(i.capa) + '" alt="" width="58" height="87" loading="lazy">'
        + '<span class="n">' + nq(i.nome) + '</span><span class="v">' + preco(i.preco, i.de) + '</span></span>').join('<span class="pk-mais"></span>');
      // Frete grátis não tem preço riscado nem valor: a faixa só diz o nome.
      const faixas = extras(p).map((x) => '<span class="pk-faixa"><span>+ ' + nq(x.txt) + '</span>'
        + (Number(x.preco) === 0 && !x.de ? '' : '<span>' + (x.de ? '<s>' + brl(x.de) + '</s> ' : '') + (Number(x.preco) === 0 ? 'Grátis' : brl(x.preco)) + '</span>')
        + '</span>').join('');
      return '<label class="pk-card' + (sel ? ' sel' : '') + (p.selo ? ' tem-selo' : '') + '">'
        + '<input type="radio" name="rc-pacote" value="' + esc(p.id) + '"' + (sel ? ' checked' : '') + ' aria-label="' + esc(p.titulo + ', ' + brl(p.preco)) + '">'
        + (p.selo ? '<span class="pk-selo">' + esc(p.selo) + '</span>' : '')
        + '<span class="pk-radio" aria-hidden="true"></span>'
        + '<span class="pk-txt"><span class="pk-tit">' + nq(p.titulo) + '</span>' + (p.descricao ? '<span class="pk-desc">' + nq(p.descricao) + '</span>' : '') + '</span>'
        + '<span class="pk-preco">' + brl(p.preco) + (p.de ? '<s>' + brl(p.de) + '</s>' : '') + '</span>'
        + '<span class="pk-itens" aria-hidden="true">' + itens + (p.fisico ? '<span class="pk-frete">' + ICONE.caminhao + '<span>Frete grátis · ' + esc((cat.frete && cat.frete.nome) || 'Correios') + '</span></span>' : '') + '</span>'
        + '<span class="pk-faixas" aria-hidden="true">' + faixas + '</span>'
        + '</label>';
    };

    const seguro = caixa.querySelector('.seguro');
    caixa.id = caixa.id || 'comprar';
    caixa.classList.add('pk');
    caixa.innerHTML = '<div class="pk-lista" role="radiogroup" aria-label="Escolha o pacote">' + pacotes.map(cartao).join('') + '</div>'
      + '<button type="button" class="pk-add">' + ICONE.sacolaMais + '<span>Adicionar ao carrinho</span></button>';
    if (seguro) caixa.appendChild(seguro);

    caixa.addEventListener('change', (e) => {
      if (e.target.name !== 'rc-pacote') return;
      escolhido = e.target.value;
      caixa.querySelectorAll('.pk-card').forEach((c) => c.classList.toggle('sel', c.querySelector('input').checked));
    });
    caixa.querySelector('.pk-add').addEventListener('click', () => {
      const a = { livroId, livro, pacote: pacotes.find((p) => p.id === escolhido) };
      carrinho.por(escolhido);
      px('AddToCart', dadosPixel(a));
      atualizarBolinha();
      abrirGaveta();
    });

    // Os outros botões "Quero o livro" da página levam até a escolha do pacote.
    document.addEventListener('click', (e) => {
      const botao = e.target.closest && e.target.closest('[data-cakto]');
      if (!botao) return;
      e.preventDefault();
      e.stopPropagation();
      caixa.scrollIntoView({ behavior: 'smooth', block: 'start' });
      caixa.classList.remove('pk-pisca');
      void caixa.offsetWidth;
      caixa.classList.add('pk-pisca');
    }, true);
    return true;
  };

  /* ---------- carrinho lateral ---------- */
  let gaveta = null;
  let fundo = null;
  let focoAntes = null;

  const montarGaveta = () => {
    if (gaveta) return;
    fundo = document.createElement('div');
    fundo.className = 'gv-fundo';
    gaveta = document.createElement('aside');
    gaveta.className = 'gaveta';
    gaveta.setAttribute('role', 'dialog');
    gaveta.setAttribute('aria-modal', 'true');
    gaveta.setAttribute('aria-labelledby', 'gv-tit');
    gaveta.setAttribute('aria-hidden', 'true');
    gaveta.inert = true;
    document.body.append(fundo, gaveta);
    fundo.addEventListener('click', fecharGaveta);
    gaveta.addEventListener('click', (e) => {
      const alvo = e.target.closest('button');
      if (!alvo) return;
      if (alvo.classList.contains('gv-fechar')) fecharGaveta();
      else if (alvo.classList.contains('gv-lixo')) { carrinho.limpar(); atualizarBolinha(); desenharGaveta(); }
      else if (alvo.hasAttribute('data-ir')) finalizar(alvo, alvo.getAttribute('data-ir'));
    });
    document.addEventListener('keydown', (e) => {
      if (!gaveta.classList.contains('on')) return;
      if (e.key === 'Escape') fecharGaveta();
      if (e.key === 'Tab') { // o foco fica dentro do carrinho enquanto ele está aberto
        const f = [...gaveta.querySelectorAll('button, a[href]')].filter((x) => !x.disabled);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    });
  };

  const desenharGaveta = async () => {
    const cat = await catalogo();
    const a = acharPacote(cat, carrinho.id());
    let html = '<div class="gv-topo"><h2 id="gv-tit">Carrinho</h2>' + (a ? '<span class="gv-qtd">1</span>' : '')
      + '<button type="button" class="gv-fechar" aria-label="Fechar o carrinho">' + ICONE.x + '</button></div>';
    if (!a) {
      html += '<div class="gv-vazio"><p>Seu carrinho está vazio.</p><a href="index.html#livros">Ver os livros</a></div>';
    } else {
      const p = a.pacote;
      html += '<div class="gv-item"><img src="' + esc(p.itens[0].capa) + '" alt="" width="64" height="96">'
        + '<div><div class="n">' + nq(a.livro.nome) + '</div><span class="s">' + nq(p.titulo) + '</span>'
        + extras(p).map((x) => '<span class="s">+ ' + nq(x.txt) + '</span>').join('')
        + '<div class="p">' + brl(p.preco) + (p.de ? ' <s>' + brl(p.de) + '</s>' : '') + '</div>'
        + '<button type="button" class="gv-lixo">' + ICONE.lixo + 'Remover</button></div>'
        + '<div class="v">' + brl(p.preco) + '</div></div>'
        + '<div class="gv-total"><span>Total estimado</span><b>' + brl(p.preco) + ' BRL</b></div>'
        + '<p class="gv-nota">' + (p.fisico ? 'Frete grátis. ' : '') + 'Taxa de serviço calculada no checkout.</p>'
        + '<button type="button" class="gv-btn" data-ir="">Finalizar compra</button>'
        + '<button type="button" class="gv-btn gv-pix" data-ir="pix">' + ICONE.pix + 'Pagar com Pix</button>'
        + '<div class="gv-seguro"><span>🔒 Compra segura</span><span>' + (p.fisico ? 'E-book na hora' : 'Acesso imediato') + '</span><span>Garantia de 7 dias</span></div>';
    }
    gaveta.innerHTML = html;
  };

  const abrirGaveta = async () => {
    montarGaveta();
    await desenharGaveta();
    focoAntes = document.activeElement;
    gaveta.inert = false;
    gaveta.setAttribute('aria-hidden', 'false');
    void gaveta.offsetWidth; // deixa a animação de entrada acontecer
    fundo.classList.add('on');
    gaveta.classList.add('on');
    document.body.classList.add('gv-aberta');
    const fechar = gaveta.querySelector('.gv-fechar');
    if (fechar) fechar.focus({ preventScroll: true });
    config(); // já pergunta se o pagamento no site está ligado, para o clique em "Finalizar" ser rápido
  };

  function fecharGaveta() {
    if (!gaveta || !gaveta.classList.contains('on')) return;
    gaveta.classList.remove('on');
    fundo.classList.remove('on');
    document.body.classList.remove('gv-aberta');
    gaveta.setAttribute('aria-hidden', 'true');
    gaveta.inert = true;
    if (focoAntes && focoAntes.focus) focoAntes.focus({ preventScroll: true });
  }

  const finalizar = async (botao, metodo) => {
    const a = acharPacote(await catalogo(), carrinho.id());
    if (!a) { desenharGaveta(); return; }
    const antes = botao.innerHTML;
    botao.disabled = true;
    botao.innerHTML = '<span class="ck-girando"></span>';
    px('InitiateCheckout', dadosPixel(a));
    const cfg = await config();
    location.href = cfg && cfg.ativo ? linkCheckout(metodo) : linkCakto(a);
    setTimeout(() => { botao.disabled = false; botao.innerHTML = antes; }, 5000);
  };

  const atualizarBolinha = async () => {
    const n = acharPacote(await catalogo(), carrinho.id()) ? 1 : 0;
    document.querySelectorAll('.carrinho').forEach((el) => {
      let b = el.querySelector('.bolinha');
      if (n && !b) { b = document.createElement('span'); b.className = 'bolinha'; el.appendChild(b); }
      if (b) { if (n) b.textContent = String(n); else b.remove(); }
      el.setAttribute('aria-label', n ? 'Carrinho, 1 item' : 'Carrinho vazio');
    });
  };

  /* ---------- usado pela página de pagamento (js/checkout.js) ---------- */
  window.RC = { guardar, ler, apagar, esc, nq, brl, preco, extras, rastreio, utms, catalogo, acharPacote, carrinho, config, linkCakto, px, dadosPixel, ICONE };

  rastreio(); // guarda as UTMs desta visita
  if (document.querySelector('.carrinho, .compra [data-cakto]')) {
    catalogo().then((cat) => {
      if (!cat) return;
      montarSeletor(cat);
      ajustarTextos(cat);
      document.querySelectorAll('.carrinho').forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); abrirGaveta(); }));
      atualizarBolinha();
      if (location.hash === '#carrinho') {
        history.replaceState(null, '', location.pathname + location.search);
        abrirGaveta();
      }
    });
    // Voltando do pagamento pelo botão "voltar" do celular, o carrinho pode ter mudado.
    window.addEventListener('pageshow', (e) => { if (e.persisted) { atualizarBolinha(); if (gaveta && gaveta.classList.contains('on')) desenharGaveta(); } });
    window.addEventListener('storage', (e) => { if (e.key === 'rc_carrinho') atualizarBolinha(); });
  }
})();

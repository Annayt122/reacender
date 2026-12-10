/* ======================== CONFIG ========================
   Cole aqui os links da Cakto quando estiverem prontos.
   Os botões "Comprar" de cada livro usam estes links. */
var CONFIG = {
  CAKTO_LIVRO1: 'https://pay.cakto.com.br/quo54j7',   // Desejado de Novo  (R$ 37,90)
  CAKTO_LIVRO2: 'https://pay.cakto.com.br/3an7tsw',   // Nós Dois de Novo  (R$ 47,90)
  CAKTO_LIVRO3: 'https://pay.cakto.com.br/39gyqvf',   // O Que a Menopausa Faz com o Seu Casamento (R$ 19,90)
  BIBLIOTECA: '',     // link da área de membros da Cakto ("Minha Biblioteca")
  FORMULARIO: '',     // link do Formspree (https://formspree.io/f/xxxx) que recebe as mensagens do formulário
};
/* ======================================================== */

{
  // aviso discreto (alert não funciona em todo lugar)
  const aviso = (txt) => {
    let t = document.getElementById('aviso');
    if (!t) {
      t = document.createElement('div');
      t.id = 'aviso';
      t.className = 'aviso';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    t.textContent = txt;
    t.classList.add('on');
    clearTimeout(t._h);
    t._h = setTimeout(() => t.classList.remove('on'), 2600);
  };

  // botões de compra -> Cakto, levando as UTMs da URL
  const utm = location.search ? location.search.slice(1) : '';
  // Pixel do Meta: ViewContent na página do livro e InitiateCheckout no clique de compra
  const LIVROS = {
    CAKTO_LIVRO1: { nome: 'Desejado de Novo', valor: 37.90 },
    CAKTO_LIVRO2: { nome: 'Nós Dois de Novo', valor: 47.90 },
    CAKTO_LIVRO3: { nome: 'O Que a Menopausa Faz com o Seu Casamento', valor: 19.90 },
  };
  const px = (ev, key) => {
    const l = LIVROS[key];
    if (window.fbq && l) fbq('track', ev, { content_name: l.nome, content_ids: [key], content_type: 'product', value: l.valor, currency: 'BRL' });
  };
  const primeiro = document.querySelector('[data-cakto]');
  if (primeiro) px('ViewContent', primeiro.dataset.cakto);

  document.querySelectorAll('[data-cakto]').forEach((a) => {
    a.addEventListener('click', () => px('InitiateCheckout', a.dataset.cakto));
    const url = CONFIG[a.dataset.cakto];
    if (url) {
      a.href = url + (utm ? (url.indexOf('?') > -1 ? '&' : '?') + utm : '');
    } else {
      a.addEventListener('click', (e) => { e.preventDefault(); aviso('Checkout ainda não configurado.'); });
    }
  });

  // links internos levam as UTMs junto
  if (utm) {
    document.querySelectorAll('a[href$=".html"], a[href*=".html#"]').forEach((a) => {
      const [base, hash] = a.getAttribute('href').split('#');
      a.setAttribute('href', base + '?' + utm + (hash ? '#' + hash : ''));
    });
  }

  // Minha Biblioteca
  document.querySelectorAll('[data-biblioteca]').forEach((a) => {
    if (CONFIG.BIBLIOTECA) a.href = CONFIG.BIBLIOTECA;
    else a.addEventListener('click', (e) => { e.preventDefault(); aviso('Área de membros ainda não configurada.'); });
  });

  // menu do celular
  const burger = document.querySelector('.burger');
  if (burger) burger.addEventListener('click', () => document.querySelector('.mobile-menu').classList.toggle('aberto'));

  // galeria do produto
  const principal = document.querySelector('.galeria .principal img');
  document.querySelectorAll('.thumbs button').forEach((b) => {
    b.addEventListener('click', () => {
      principal.src = b.dataset.src;
      principal.alt = b.dataset.alt || '';
      document.querySelectorAll('.thumbs button').forEach((x) => x.classList.toggle('ativo', x === b));
    });
  });

  // todas as avaliações
  const mais = document.getElementById('mais-avaliacoes');
  if (mais) {
    mais.addEventListener('click', () => {
      document.querySelectorAll('.lista-av .extra').forEach((x) => x.classList.remove('extra'));
      mais.remove();
    });
  }
  // formulário de contato
  const form = document.getElementById('form');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!CONFIG.FORMULARIO) { aviso('Formulário ainda não configurado.'); return; }
      const bt = form.querySelector('button'); bt.disabled = true;
      try {
        const r = await fetch(CONFIG.FORMULARIO, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } });
        if (!r.ok) throw 0;
        form.reset(); document.getElementById('ok').style.display = 'block';
      } catch (_) { aviso('Não foi possível enviar agora. Tente de novo em instantes.'); }
      bt.disabled = false;
    });
  }
}

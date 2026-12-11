# Reacender

Site estático (HTML, CSS e JS). Publicado na Vercel sem etapa de build.

## Pagamento no próprio site (Pix e cartão)

O checkout fica em `/checkout` e cobra pela API da Cakto. O site nunca vê o número do cartão: o navegador troca o cartão por um código descartável (SDK da Cakto), e só esse código passa pelo servidor.

- `api/pagar.js`: cria a cobrança (Pix ou cartão).
- `api/status.js`: consulta se o pagamento foi aprovado.
- `api/checkout-config.js`: diz ao navegador se o checkout está ligado.
- `js/carrinho.js`: seletor de pacotes, carrinho lateral e pixel.
- `js/checkout.js`: formulário, Pix (QR Code), cartão e endereço.

### Ligar

Na Vercel, em Settings → Environment Variables (Production e Preview):

| Variável | O que é |
|---|---|
| `CAKTO_CLIENT_ID` | Client ID da chave de API da Cakto |
| `CAKTO_CLIENT_SECRET` | Client Secret da mesma chave. Nunca coloque no código. |
| `CAKTO_SDK_CLIENT_ID` | Opcional: só se a Cakto der um ID separado para o SDK de cartão |

Sem essas variáveis, os botões continuam levando para o checkout da Cakto (`pay.cakto.com.br`), como antes. Depois de criar ou mudar as variáveis, faça um novo deploy.

### Pacotes e preços

Tudo fica em `catalogo.json`. Cada livro tem pacotes (e-book, combo, impresso). Um pacote só aparece no site quando o campo `oferta` tem o código da oferta da Cakto (o final do link `pay.cakto.com.br/CODIGO`). O preço cobrado é o da oferta na Cakto: deixe o `preco` do catálogo igual ao da oferta.

Pacote com `"fisico": true` pede endereço (com busca de CEP) e manda o endereço para a Cakto. Na Cakto, o produto do impresso precisa estar com os campos de endereço ligados. Prazo, transportadora e embalagem do envio ficam em `frete`.

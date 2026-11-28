# Desenho -- FEAT-025 (cupom sem produto vai para a vitrine)

## O caso que motivou a spec

```
texto: "Novo cupom no Meli. 10% OFF, acima de R$ 79, Limite de R$ 30."
palavras significativas: ["cupom", "meli", "acima", "limite"]
pareceCupomSemProduto: false          <- DEVERIA ser true
textoCitaProduto("<titulo do produto extraido>"): false
```

`acima` (5 letras) e `limite` (6) passavam pelo filtro `length >= 5` como se nomeassem produto.
A oferta seguia o fluxo comum e publicava o produto que o **mergulhador** achou dentro da vitrine
de terceiro -- que nao tem relacao com o cupom. Era o "post fake" relatado.

## Fluxo

```
oferta chega (app.js)
  |
  +-- pareceCupomSemProduto(texto)?
  |     |
  |     +-- sim -> linkFinal = linkDaVitrinePropria()
  |     |            |
  |     |            +-- null (sem MELI_SOCIAL_ID) -> descarta: cupom-sem-vitrine
  |     |            |
  |     |            +-- ok -> publica nos DOIS canais
  |     |                     * WhatsApp: mensagem com o link da vitrine
  |     |                     * Instagram: story/post com CTA "ACHADOS DO GARIMPA"
  |     |
  |     +-- nao -> fluxo normal de produto (FEAT-021/022)
```

## Contrato

| Funcao | Hoje | Depois |
| :--- | :--- | :--- |
| `pareceCupomSemProduto(texto)` | `false` no caso real | `true` |
| `CTAS` | `grupo`, `oferta` | + `vitrine: { principal: 'ACHADOS DO GARIMPA', apoio: 'link na bio' }` |
| `linkDaVitrinePropria()` | usado so no fallback de vitrine | usado tambem no cupom generico |
| `resumoDoFluxo` | sem marca de cupom | `cupom: vitrine` para filtrar no log |

## Decisoes e por ques

- **Stopwords em vez de heuristica de tamanho.** O defeito nasceu de contar letras; a correcao
  lista o vocabulario de cupom. Uma lista explicita erra menos e e facil de auditar.
- **Vale nos dois canais.** O usuario confirmou: o cupom nao tem produto, entao o destino e o mesmo
  em qualquer lugar -- a vitrine.
- **CTA diferente dos outros dois.** `ENTRE NO GRUPO` e `LINK NA BIO` (oferta do dia) prometem
  produto/grupo. `ACHADOS DO GARIMPA` promete a vitrine, que e o que o link entrega.
- **Sem `MELI_SOCIAL_ID`, descarta.** Publicar o produto aleatorio e pior que nao publicar; e
  publicar sem rastreio fere a regra 1 do projeto.
- **Nao muda o dedup.** A chave continua sendo a do produto que veio no link: dois cupons
  diferentes que apontam para o mesmo MLB seguem deduplicados.

## Riscos

| Risco | Mitigacao |
| :--- | :--- |
| Stopword nova barrar oferta legitima | CA-2 fixa o caso "produto + cupom" que precisa continuar passando |
| Vitrine ficar vazia e o seguidor ver pagina sem oferta | curadoria da vitrine e operacional, nao de codigo |
| Cupom de outra loja (Amazon/Shopee) cair na regra | a regra so troca o link quando existe vitrine propria; sem ela, descarta com motivo claro |

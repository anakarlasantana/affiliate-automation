---
id: FEAT-025
titulo: Cupom sem produto aponta para a vitrine do garimpa
persona: operadora
prioridade: ALTA
origem: "28/11: 'Novo cupom no Meli. 10% OFF, acima de R$ 79, Limite de R$ 30.' passava pelas guardas e publicava o link de um produto ALEATORIO (o que o mergulhador extraiu da vitrine de terceiro). O seguidor clicava esperando o cupom e caia numa fritadeira. pareceCupomSemProduto devolvia false porque 'acima' (5 letras) e 'limite' (6) contavam como nome de produto."
estado: em-revisao
---

## História

Como operadora, quero que ofertas que **só anunciam um cupom** (sem dizer qual produto) apontem
para a **vitrine do garimpa**, com um CTA próprio, para que o seguidor nunca clique num link que
abre um produto sem relação com a postagem.

## Regras de negócio

- **Vocabulário de cupom não é produto.** `acima`, `limite`, `desconto`, `off`, `frete`, `valor`,
  `mínimo`, `máximo`, `aplicável`, `resgate`, `parcelado` descrevem a PROMOÇÃO, nunca o item.
- **Cupom genérico vai para a vitrine própria.** O link publicado é `linkDaVitrinePropria()`
  (`mercadolivre.com.br/social/<MELI_SOCIAL_ID>` + tracking), jamais o produto que o mergulhador
  achou dentro da página de terceiro.
- **CTA próprio no criativo.** O story do cupom diz `ACHADOS DO GARIMPA` / `link na bio` — a
  promessa fica honesta: o seguidor sabe que vai para a vitrine, não para um item.
- **Vale nos dois canais.** O mesmo link da vitrine vai no WhatsApp e no Instagram.
- **Sem `MELI_SOCIAL_ID` não há para onde mandar:** descarta com motivo `cupom-sem-vitrine`.
- **Cupom que cita produto** (ex.: "Air fryer Mondial com cupom") segue o fluxo normal: link do produto.

## Critérios de aceite

- **CA-1** -- When o texto for `Novo cupom no Meli. 10% OFF, acima de R$ 79, Limite de R$ 30.`,
  o sistema shall classificar como cupom sem produto (o caso real de 28/11).
  prova: `unit:test/bloqueio-oferta.test.js`
- **CA-2** -- When o texto citar um produto junto do cupom (`Air fryer Mondial com cupom`),
  o sistema shall NOT classificar como cupom sem produto.
  prova: `unit:test/bloqueio-oferta.test.js`
- **CA-3** -- When a oferta for cupom sem produto, o sistema shall usar `linkDaVitrinePropria()`
  como link final, sem publicar o produto extraído.
  prova: `unit:test/vitrine.test.js`
- **CA-4** -- When faltar `MELI_SOCIAL_ID`, o sistema shall descartar o cupom com motivo
  `cupom-sem-vitrine`, em vez de publicar link sem rastreio.
  prova: `unit:test/vitrine.test.js`
- **CA-5** -- O criativo do cupom shall usar o CTA `ACHADOS DO GARIMPA`.
  prova: `unit:test/midia.test.js`
- **CA-6** -- O `.env.example` shall documentar `MELI_SOCIAL_ID` como destino do cupom genérico.
  prova: `unit:test/vitrine.test.js`
- **CA-7** -- When a oferta for cupom sem produto, o link curto `/go/<chave>` shall apontar para
  a vitrine (nunca para o produto que o mergulhador extraiu).
  prova: `unit:test/vitrine.test.js`

## Não-objetivos

- Não altera o fluxo de oferta de produto normal (FEAT-021/022).
- Não estende a vitrine de cupom para Amazon/Shopee/Shein (cada uma precisa do próprio `SOCIAL_ID`).
- Não muda a captura nem o dedup: a chave do cupom continua sendo a do produto que veio no link.

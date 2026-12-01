---
id: FEAT-026
titulo: Limite diario, janelas e revalidacao de preco
persona: operadora
prioridade: ALTA
origem: "29/11: medido no acervo — a espera MEDIANA entre captura e publicacao era de 16,3h (p90 24,4h), porque a fila e FIFO e o preco fica congelado na captura. Chegada de 147 ofertas/dia contra teto de 100/dia: o backlog cresce 47/dia. Pedido: 100 stories/dia so no Instagram (WhatsApp sem teto), madrugada com menos volume sem pausar, intervalo fixo, e revalidar o preco antes de publicar para nao entregar oferta vencida."
estado: em-revisao
---

## História

Como operadora, quero que cada story publicado mostre **o preço do momento** e que o volume diário
respeite o Instagram — com menos ofertas na madrugada — para que quem está no grupo receba oferta
real e não propaganda de um preço que já mudou.

## Regras de negócio

- **O preço é revalidado antes de publicar.** Consulta a loja; se mudou pouco, republica a arte
  com o número novo; se mudou muito, descarta — publicar oferta morta destrói a confiança.
- **Teto de 100/dia só no story do Instagram.** O WhatsApp segue sem teto (`MAX_ENVIOS_DIA=0`):
  são canais com contadores próprios e o pedido da operação é diferente para cada um.
- **Madrugada tem MENOS volume, não pausa.** `MAX_STORIES_MADRUGADA` limita o quanto sai entre
  0h e 7h; o canal continua vivo.
- **Intervalo fixo entre stories.** Sem sorteio: a cadência previsível é preferível ao risco de
  afrouxar demais.
- **A foto original precisa sobreviver.** Sem ela não há como recompor com o preço novo — hoje ela
  é apagada do banco após o envio no WhatsApp.
- **Loja fora do ar não trava a publicação.** Sem resposta da API, publica com o preço da arte e
  registra o motivo (fail-open).
- **Oferta vencida não fica na fila para sempre.** TTL descarta o que passou da validade.

## Critérios de aceite

- **CA-1** -- When o story for publicado, o sistema shall consultar o preço atual na loja antes de
  gastar a chamada da Meta.
  prova: `unit:test/revalidar.test.js`
- **CA-2** -- O acervo shall guardar a foto original de cada oferta, para permitir recomposição, e
  apagá-la depois de publicar.
  prova: `unit:test/acervo.test.js`
- **CA-3** -- When a variação de preço for de até 2%, o sistema shall publicar a arte existente sem
  recompor (variação é ruído de arredondamento).
  prova: `unit:test/revalidar.test.js`
- **CA-4** -- When a variação ficar entre 2% e 30%, o sistema shall recompor o criativo com o preço
  novo antes de publicar.
  prova: `unit:test/revalidar.test.js`
- **CA-5** -- When a variação passar de 30% ou o produto não existir mais, o sistema shall descartar
  a oferta em vez de publicar preço enganoso.
  prova: `unit:test/revalidar.test.js`
- **CA-6** -- The teto de stories shall ser 100/dia no Instagram e ilimitado no WhatsApp.
  prova: `unit:test/janelas.test.js`
- **CA-7** -- When a hora operacional estiver na madrugada, o teto de stories shall cair para
  `MAX_STORIES_MADRUGADA`, sem pausar as publicações.
  prova: `unit:test/janelas.test.js`
- **CA-8** -- O intervalo entre stories shall ser fixo, sem variação aleatória.
  prova: `unit:test/janelas.test.js`
- **CA-9** -- O `.env.example` shall documentar `MAX_STORIES_MADRUGADA`, `REVALIDAR_PRECO`,
  `TOLERANCIA_RECOMPOR_PCT`, `TOLERANCIA_DESCARTAR_PCT` e `OFERTA_TTL_HORAS`.
  prova: `unit:test/janelas.test.js`

## Não-objetivos

- Não muda o layout do criativo (FEAT-027).
- Não altera o teto de posts do feed (`MAX_POSTS_DIA`) nem o `STORIES_POR_POST`.
- Não muda o dedup: oferta repetida continua barrada por identidade de produto.
- Não substitui o anti-ban de delay por envio — as janelas são uma camada acima dele.

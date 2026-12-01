---
id: FEAT-027
titulo: Fonte e posicao do titulo e preco no story
persona: operadora
prioridade: ALTA
origem: "29/11: os stories saem com fonte MONOESPACADA. O codigo aponta para /usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf, que NAO existe na VPS — `fc-match 'DejaVu Sans:bold'` cai em LiberationMono-Bold. Alem disso o titulo em y=1310 cai sobre a fita rosa do template (y=1305-1315) e o preco fica a 20px dele. Pedido: manter o layout, ajustando apenas FONTE e POSICAO do titulo e do preco, com validacao local obrigatoria antes de producao."
estado: em-revisao
---

## História

Como operadora, quero que o título e o preço do story usem uma fonte de marca e fiquem dentro da
faixa azul do template, **sem redesenhar o layout**, para que a arte pareça de loja e não de
planilha — e quero ver o resultado **no meu computador antes** de qualquer coisa ir para o ar.

## Regras de negócio

- **O layout é o atual.** Foto, CTA, fita rosa e a ordem das zonas não mudam.
- **A fonte precisa EXISTIR.** Antes de compor, o sistema verifica o arquivo; se faltar, avisa e usa
  fallback conhecido em vez de deixar o renderizador escolher (hoje cai em Liberation Mono).
- **Fonte de marca: Montserrat.** SemiBold no título, Black no preço. O caminho vem do `.env`
  (`FONTE_STORY`), não do código.
- **Título nunca sobre a fita rosa.** O template tem uma faixa rosa em `y=1305-1315`; o título
  começa em `y=1330` (2 linhas) ou `1325` (3 linhas).
- **Auto-fit por comprimento.** Título até 66 caracteres usa 2 linhas de 42px; acima disso, 3 linhas
  de 36px — os nomes reais do acervo chegam a 85 caracteres e eram truncados.
- **Validação local é obrigatória.** Nada vai para produção sem gerar a arte localmente e conferir
  fonte, tamanho e posições medidas no arquivo final.

## Critérios de aceite

- **CA-1** -- When a fonte configurada em `FONTE_STORY` não existir no disco, o sistema shall avisar
  uma vez e usar o fallback declarado, nunca deixar o renderizador escolher sozinho.
  prova: `unit:test/layout.test.js`
- **CA-2** -- O título shall ser desenhado com o tamanho e o contorno do template, começando em
  `y=1330` quando ocupar 2 linhas.
  prova: `unit:test/layout.test.js`
- **CA-3** -- O preço shall ser desenhado com `tamanho=116` e `contorno=4`, em `y=1460` quando o
  título ocupar 2 linhas.
  prova: `unit:test/layout.test.js`
- **CA-4** -- When o título passar de 66 caracteres, o sistema shall usar 3 linhas de 36px sem
  truncar o nome do produto.
  prova: `unit:test/layout.test.js`
- **CA-5** -- Nenhuma zona de texto shall sobrepor a fita rosa do template (`y=1305-1315`).
  prova: `unit:test/layout.test.js`
- **CA-6** -- When rodar `npm run ensaiar`, o sistema shall gerar a arte local e exibir a fonte, as
  dimensões e as posições medidas, ANTES de qualquer deploy.
  prova: `unit:test/layout.test.js`
- **CA-7** -- O `.env.example` shall documentar `FONTE_STORY` com o caminho da Montserrat.
  prova: `unit:test/layout.test.js`

## Não-objetivos

- Não muda a hierarquia do layout (o `De R$` continua depois do preço).
- Não mexe em foto, CTA, template base nem no criativo 4:5 do feed.
- Não altera legendas nem a lógica de publicação (FEAT-026).

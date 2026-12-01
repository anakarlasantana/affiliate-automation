# Desenho -- FEAT-026 (limites, janelas e revalidacao)

## O que foi medido no acervo real

```
espera mediana entre captura e publicacao .... 16,3h
p90 ......................................... 24,4h
chegada ..................................... 147 ofertas/dia  (6/hora)
capacidade .................................. 100/dia          (4,2/hora)
DEFICIT ..................................... 47/dia
```

A fila e FIFO e o preco fica congelado na captura, entao oferta de 16h atras vai ao ar com preco de
16h atras. O story do Instagram ainda fica 24h no ar: o erro se prolonga por mais de um dia.

## Bloqueio estrutural: a foto original nao sobrevive

```
HOJE:  foto original -> fila_envio (SQLite) -> enviada ao WhatsApp -> DELETE
       acervo guarda SO a composta (preco queimado no JPEG)

NOVO:  acervo guarda fotoOriginal -> permite recompor com o preco novo
       original apagado apos publicar (disco sob controle)
```

## Fluxo

```
ciclo() de publicacao
  |
  +-- teto efetivo (janelas.js)
  |      madrugada (0-7)  -> MAX_STORIES_MADRUGADA (5)
  |      resto do dia     -> MAX_STORIES_DIA (100)
  |
  +-- story pendente escolhido
         |
         +-- REVALIDAR_PRECO ligado?
                |
                +-- sem fotoOriginal -> publica (log: sem-original, legado)
                |
                +-- consulta a loja (timeout curto)
                       |
                       +-- falhou ....... fail-open: publica + log
                       +-- sumiu ........ DESCARTA (produto-indisponivel)
                       +-- ok -> decidirRevalidacao
                                  <= 2%  -> publica
                                  2-30%  -> RECOMPOE e publica
                                  > 30%  -> DESCARTA
```

## Contrato das funcoes novas

| Funcao | Forma |
| :--- | :--- |
| `tetoEfetivoDeStories({hora, maxStoriesDia, maxStoriesMadrugada, horasSilencio})` | `{ teto, janela }` |
| `decidirRevalidacao({precoAcervo, precoAtual, limiteRecompor, limiteDescartar})` | `{ acao, motivo, variacaoPct }` |

Ambas PURAS: hora e precos entram por parametro, o relogio e a rede ficam no chamador. Testaveis
com `assert.equal`, sem mock de tempo nem de HTTP.

## O que muda em cada arquivo

| Arquivo | Mudanca |
| :--- | :--- |
| `src/publicacao/janelas.js` (novo) | teto efetivo por janela |
| `src/publicacao/revalidar.js` (novo) | decisao de publicar/recompor/descartar |
| `src/midia/acervo.js` | campo `fotoOriginal`; apaga o arquivo ao publicar |
| `src/oferta.js` | grava a foto original junto da composta |
| `src/config.js` | 5 variaveis novas |
| `src/publicacao/automatica.js` | usa o teto efetivo e chama a revalidacao |
| `.env.example` | documenta as 5 variaveis |

## Decisoes e por ques

- **100 so no Instagram.** WhatsApp e Instagram tem contadores e publicos diferentes; o pedido da
  operacao tambem e diferente para cada um.
- **Madrugada limita, nao pausa.** O canal continua vivo (respeita quem compra de madrugada), mas
  com volume baixo. `MAX_STORIES_MADRUGADA=0` desliga a restricao.
- **Intervalo fixo.** Sorteio foi descartado pela operacao: afrouxa o ritmo e dificulta prever.
- **Tolerancia de 2% para recompor.** Abaixo disso e centavo/arredondamento; recompor gastaria
  ffmpeg por nada.
- **Tolerancia de 30% para descartar.** Acima disso o desconto evaporou; publicar seria enganoso.
- **Fail-open na consulta de preco.** Travar a publicacao porque a API da loja caiu e pior que
  publicar com o preco que ja estava na arte (e ficar registrado no log).
- **TTL 12h.** Com a revalidacao ativa, o TTL nao protege mais contra preco velho — ele evita
  publicar produto que saiu do ar. 12h cobre com folga a janela em que a oferta ainda interessa.

## Riscos

| Risco | Mitigacao |
| :--- | :--- |
| ffmpeg lento na recomposicao | timeout de 15s ja existente; falha -> publica com o preco atual + log |
| API da loja fora | timeout curto + fail-open |
| Originais enchem o disco | apaga apos publicar; TTL descarta o resto |
| Acervo antigo sem `fotoOriginal` | deploy limpa o acervo: o recurso nasce com ofertas novas |

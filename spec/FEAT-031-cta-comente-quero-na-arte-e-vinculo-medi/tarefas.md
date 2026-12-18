# Tarefas -- FEAT-031

- **T-1** · escopo: `src/midia/compor.js` · fronteira: produto · cobre: CA-1, CA-7 · wave: 1 (ctaPorPalavra -> principal `Comente ${palavra}`)
- **T-2** · escopo: `assets/template/story.json`, `assets/template/post.json`, `src/midia/layout.js` · fronteira: produto · cobre: CA-2 · wave: 1 (ajustar cta.tamanho se `Comente QUERO` nao couber; conferir no JPEG)
- **T-3** · escopo: `src/canais/publicacao.js` · fronteira: produto · cobre: CA-3, CA-4 · wave: 2 (remover guard que bloqueia producao; gravar sempre via database.js)
- **T-4** · escopo: `src/database.js`, `scripts/backfill-media-ofertas.mjs` · fronteira: produto · cobre: CA-6 · wave: 2 (backfill do acervo.json -> media_ofertas)
- **T-5** · escopo: `test/publicacao.test.js`, `test/media-ofertas.test.js` · fronteira: teste · cobre: CA-3, CA-4, CA-5 · wave: 2 (regressao caminho sem deps; isolar DB)
- **T-6** · escopo: `test/midia.test.js`, `test/layout.test.js`, `test/legenda.test.js`, `test/docs.test.js` · fronteira: teste · cobre: CA-1, CA-2, CA-7, CA-8 · wave: 1
- **T-7** · escopo: `README.md` · fronteira: produto · cobre: CA-8 · wave: 3 (depende T-4; documenta CTA e backfill)

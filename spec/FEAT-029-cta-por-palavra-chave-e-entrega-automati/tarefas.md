# Tarefas -- FEAT-029

- **T-1** · escopo: `src/config.js`, `.env.example` · fronteira: produto · cobre: CA-1, CA-4, CA-9 · wave: 1 (`ctaPalavra`, `storyTtlHoras`, `diretoComentariosAtivo`, `directPalavras`)
- **T-2** · escopo: `src/midia/compor.js`, `src/midia/legenda.js` · fronteira: produto · cobre: CA-1, CA-2 · wave: 1 (CTA por palavra-chave no feed/story + fallback "link na bio")
- **T-3** · escopo: `src/database.js` · fronteira: produto · cobre: CA-3, CA-4 · wave: 2 (`media_ofertas` + `interacoes_respondidas` + CRUD; TTL de STORY)
- **T-4** · escopo: `src/canais/publicacao.js` · fronteira: produto · cobre: CA-3 · wave: 2 (chama `registrarMediaOferta` apos publicar, best-effort)
- **T-5** · escopo: `src/canais/direct.js` · fronteira: produto · cobre: CA-5, CA-6, CA-7 · wave: 2 (`lerEventos`, `lerComentario`, filtro autor proprio)
- **T-6** · escopo: `src/canais/disparo.js` · fronteira: produto · cobre: CA-8 · wave: 2 (regra pura de decisao + montar link/fallback)
- **T-7** · escopo: `src/canais/instagram.js` · fronteira: produto · cobre: CA-5, CA-6 · wave: 2 (`enviarPrivateReply`, `responderComentario`)
- **T-8** · escopo: `src/servidor.js` · fronteira: produto · cobre: CA-5, CA-6, CA-7 · wave: 3 (depende T-3, T-4, T-5, T-6, T-7; roteia comments+messages, wiring, throttle)
- **T-9** · escopo: `test/legenda.test.js`, `test/layout.test.js`, `test/publicacao.test.js`, `test/media-ofertas.test.js`, `test/servidor.test.js`, `test/direct.test.js`, `test/disparo.test.js`, `test/docs.test.js` · fronteira: teste · cobre: CA-1, CA-2, CA-3, CA-4, CA-5, CA-6, CA-7, CA-8, CA-9, CA-10 · wave: 1-3
- **T-10** · escopo: `README.md`, `docs/harness/arquitetura.md` · fronteira: produto · cobre: CA-10 · wave: 4 (depende T-8; documenta CTA, webhooks e indice media_ofertas)

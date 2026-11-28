# Tarefas -- FEAT-023

- **T-1** -- escopo: `src/whatsapp/resiliencia.js` (novo) -- fronteira: produto -- cobre: CA-1, CA-2, CA-3 -- wave: 1
  (`PRESERVAR`, `CACHE_SEGURO`, `detectarTravamento`, `planejarRecuperacao`, `paginaResponde`,
  `recarregarPagina`, `limparCacheDoPerfil`)
- **T-2** -- escopo: `src/app.js`, `src/config.js`, `.env.example` -- fronteira: produto -- cobre: CA-1, CA-2, CA-3, CA-4 -- wave: 2 (depende T-1)
  (vigia no `conectarWhatsAppComRetry`; `config.whatsapp.travamentoSeg`; `WPP_CDP_PORT` nos
  `puppeteerOptions` + `obterPagina()` anexando por CDP)
- **T-3** -- escopo: `test/resiliencia.test.js` -- fronteira: teste -- cobre: CA-1, CA-2, CA-3, CA-4 -- wave: 1
  (12 testes: limite exato, ordem das 4 ações, cache apaga só o seguro, `.env.example` documentado)

# Tarefas -- FEAT-026

- **T-1** -- escopo: `src/publicacao/janelas.js` (novo) -- fronteira: produto -- cobre: CA-6, CA-7, CA-8 -- wave: 1
  (`tetoEfetivoDeStories`, funcao pura)
- **T-2** -- escopo: `src/publicacao/revalidar.js` (novo) -- fronteira: produto -- cobre: CA-1, CA-3, CA-4, CA-5 -- wave: 1
  (`decidirRevalidacao`, funcao pura)
- **T-3** -- escopo: `src/midia/acervo.js` -- fronteira: produto -- cobre: CA-2 -- wave: 1
  (campo `fotoOriginal` + remover o arquivo ao publicar)
- **T-4** -- escopo: `src/oferta.js` -- fronteira: produto -- cobre: CA-2 -- wave: 1
  (grava a foto original ao registrar)
- **T-5** -- escopo: `src/config.js`, `.env.example` -- fronteira: produto -- cobre: CA-9 -- wave: 1
- **T-6** -- escopo: `src/publicacao/automatica.js` -- fronteira: produto -- cobre: CA-1, CA-6, CA-7 -- wave: 2 (depende T-1, T-2)
  (teto efetivo no ciclo + revalidacao antes de publicar)
- **T-7** -- escopo: `test/janelas.test.js`, `test/revalidar.test.js`, `test/acervo.test.js` -- fronteira: teste -- cobre: CA-1..CA-9 -- wave: 1-2
- **T-8** -- escopo: `README.md`, `docs/` -- fronteira: doc -- cobre: CA-9 -- wave: 3

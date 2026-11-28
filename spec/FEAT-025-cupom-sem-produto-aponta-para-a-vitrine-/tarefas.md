# Tarefas -- FEAT-025

- **T-1** -- escopo: `src/midia/bloqueio-oferta.js` -- fronteira: produto -- cobre: CA-1, CA-2 -- wave: 1
  (stopwords de cupom no `VAZIAS` + ajuste da regra de `pareceCupomSemProduto`)
- **T-2** -- escopo: `src/midia/compor.js` -- fronteira: produto -- cobre: CA-5 -- wave: 1
  (`CTAS.vitrine = { principal: 'ACHADOS DO GARIMPA', apoio: 'link na bio' }`)
- **T-3** -- escopo: `src/app.js`, `src/redirecionador.js` -- fronteira: produto -- cobre: CA-3, CA-4 -- wave: 2 (depende T-1, T-2)
  (cupom generico -> `linkDaVitrinePropria()`; sem vitrine -> descarta `cupom-sem-vitrine`)
- **T-4** -- escopo: `test/bloqueio-oferta.test.js`, `test/vitrine.test.js`, `test/midia.test.js` -- fronteira: teste -- cobre: CA-1..CA-6 -- wave: 1
- **T-5** -- escopo: `.env.example`, `docs/links-afiliados-por-loja.md` -- fronteira: doc -- cobre: CA-6 -- wave: 3

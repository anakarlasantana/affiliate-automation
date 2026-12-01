# Tarefas -- FEAT-027

- **T-1** -- escopo: `src/config.js`, `.env.example` -- fronteira: produto -- cobre: CA-7 -- wave: 1
  (`fonteStory` lido de `FONTE_STORY` com fallback DejaVu)
- **T-2** -- escopo: `src/midia/layout.js` -- fronteira: produto -- cobre: CA-1 -- wave: 1
  (`verificarFonte()` + fonte vinda do config, sem hardcode)
- **T-3** -- escopo: `assets/template/story.json` -- fronteira: produto -- cobre: CA-2, CA-3, CA-5 -- wave: 1
  (titulo 42px y=1330, preco 116px contorno 4 y=1460, precoDe y=1590)
- **T-4** -- escopo: `src/midia/layout.js` -- fronteira: produto -- cobre: CA-4 -- wave: 2 (depende T-2, T-3)
  (`escolherLayoutDoTitulo`: 2 linhas/42px ate 66 chars, 3 linhas/36px acima)
- **T-5** -- escopo: `test/layout.test.js` -- fronteira: teste -- cobre: CA-1..CA-5, CA-7 -- wave: 1-2
- **T-6** -- escopo: `scripts/ensaiar-story.mjs` -- fronteira: ferramenta -- cobre: CA-6 -- wave: 2
  (imprime fonte, dimensoes e posicoes medidas no JPEG final)
- **T-7** -- escopo: VPS -- fronteira: infra -- cobre: CA-1 -- wave: 3 (instalar Montserrat + fc-cache)

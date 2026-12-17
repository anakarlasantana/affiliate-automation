# Tarefas -- FEAT-029

- **T-1** · escopo: `src/canais/publicacao.js` · fronteira: produto · cobre: CA-3, CA-4, CA-6 · wave: 1
  (`comentarioDoProduto({ titulo, link, chave, goBaseUrl, limite })`: titulo sanitizado + link de
  afiliado; sem link -> `/go/<chave>` ou omite; trunca por linha inteira sem cortar o link)
- **T-2** · escopo: `src/canais/instagram.js` · fronteira: produto · cobre: CA-8 · wave: 1
  (`comentar(ig, mediaId, texto, { http })` -> `POST <userId>/.../<mediaId>/comments` com `message`,
  no padrao `http` injetavel)
- **T-3** · escopo: `src/config.js`, `.env.example` · fronteira: produto · cobre: CA-7 · wave: 1
  (`comentarioProdutoAtivo` lido de `COMENTARIO_PRODUTO_ATIVO`, default ligado)
- **T-4** · escopo: `src/canais/publicacao.js` · fronteira: produto · cobre: CA-1, CA-2, CA-5 · wave: 2 (depende T-1, T-2, T-3)
  (`publicarDoAcervo` e `publicarPostDoAcervo` chamam `comentar` depois do `mediaId`, em try/catch
  best-effort; falha nao propaga nem desmarca `publicadoEm`)
- **T-5** · escopo: `test/publicacao.test.js` · fronteira: teste · cobre: CA-1, CA-2, CA-3, CA-4, CA-5, CA-6, CA-7 · wave: 3 (depende T-1, T-3, T-4)
- **T-6** · escopo: `test/instagram.test.js` · fronteira: teste · cobre: CA-8 · wave: 1
- **T-7** · escopo: `README.md`, `docs/harness/arquitetura.md` · fronteira: produto · cobre: CA-7 · wave: 3
  (documentar `COMENTARIO_PRODUTO_ATIVO` e o pre-requisito `instagram_manage_comments`)

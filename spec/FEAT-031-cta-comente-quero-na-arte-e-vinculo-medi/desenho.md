# Desenho -- FEAT-031

## Problema 1: CTA da arte sem a palavra-chave

`src/midia/compor.js` → `ctaPorPalavra()` hoje devolve `principal: 'COMENTE'` e
`apoio: '<palavra> · link no direct'`. A arte sai com "COMENTE" sem dizer a palavra.

**Correcao:**
```js
return { principal: `Comente ${alvo}`, apoio: `${alvo} · link no direct` };
```
- principal = `Comente QUERO` (faixa amarela, 1 linha) — imperativo + palavra exata.
- A legenda do feed/story continua com a promessa ("Comente QUERO e receba o link no Direct").
- Caibr na zona `cta` (story: x=540,y=1685,tamanho=58; post: x=540,y=1181,tamanho=48).
  Texto "Comente QUERO" (13 chars) e ~1.9x "COMENTE" (7) → se nao couber na largura,
  reduzir `cta.tamanho` (ex.: story 44, post 36) e conferir no JPEG (`npm run ensaiar`).

## Problema 2: o vinculo media_ofertas NAO e gravado em producao (bug)

`src/canais/publicacao.js`:
```js
function registrarVinculoMedia({ mediaId, postType, registro, chave, deps = {} } = {}) {
  if (!mediaId) return;
  const gravar = deps.registrarMedia;
  if (!gravar && !deps.canal) return;   // <-- guarda de teste; mata a producao
  ...
```
A producao (`src/publicacao/automatica.js:301-304`) chama `publicar({ chave })` **sem deps**
→ `deps.canal` e `undefined` → retorna sem gravar. `media_ofertas` fica vazio em producao
(só testes gravaram). Logo, comentario 'QUERO' → `buscarMediaOferta(mediaId)` = null → fallback.

**Correcao:** o default de `registrarMedia` passa a ser o `database.js` (import dinamico, como ja
estava no ramo morto). A guarda deixa de depender de `deps.canal`:
```js
const gravar = deps.registrarMedia || { registrarMediaOferta: (...a) => import('../database.js').then((m) => m.registrarMediaOferta(...a)) };
```
- Os testes que nao querem banco passam `registrarMedia: { registrarMediaOferta: () => {} }`.
- Continua best-effort: `try/catch` loga e segue (CA-4).

## Problema 3: testes sujam o banco de producao

- `test/media-ofertas.test.js` usa o `data/ofertas.db` real (data/ofertas.db via database.js).
- `test/publicacao.test.js` (CA-6, linha 288) publica com `canal` e sem `registrarMedia`
  → com a guarda antiga deixava passar ao ramo morto → gravou `media-9` no DB real.

**Correcao:**
- `test/media-ofertas.test.js`: criar DB em `os.tmpdir()` ou usar env para apontar `DATA_DIR`
  (ver como `database.js` le `DATA_DIR` — importa `DATA_DIR` de config). Alternativa minima:
  injetar `registrarMedia` no-op no teste de publicacao e limpar as linhas `media-*`/`t29-*`.
- `test/publicacao.test.js`: no CA-6 injetar `registrarMedia: { registrarMediaOferta: () => {} }`.
- Limpar em producao: `DELETE FROM media_ofertas WHERE media_id IN ('media-1','media-9') OR media_id LIKE 't29-%'`.

## Problema 4: publicacoes ja no ar sem vinculo (backfill)

O `acervo.json` tem, para cada chave publicada: `publicadoEm`, `mediaId`, `chave`, `titulo`, `link`, `formato`.
**Backfill** (novo `scripts/backfill-media-ofertas.mjs` + funcao pura em `src/midia/acervo.js` ou
`src/database.js`): para cada entry com `publicadoEm` e `mediaId`:·
```
post_type: formato 'post' -> IMAGE ; 'reel' -> REEL ; senao STORY
chave: chave do acervo (meli-MLB1 / meli-MLB1:post)
chave_url: String(chave).replace(/:post$|:reel$/, '').replace(/[^A-Za-z0-9_-]/g,'-')
affiliate_url: entry.link
expira_em: STORY ? publicadoEm + STORY_TTL_HORAS : null
```
Grava via `registrarMediaOferta` (idempotente, INSERT OR REPLACE por media_id).

## Fora do codigo (Meta)

A Meta so entrega `comments` de seguidor comum com o app **Live** e **Advanced Access** em
`instagram_manage_comments` (hoje o app tem so 2 admins nos roles → nenhum POST chegou ao endpoint).
Isso e configuracao do painel, nao codigo.

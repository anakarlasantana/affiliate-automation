# Desenho -- FEAT-029

## Fluxo ponta a ponta

```
PUBLICACAO
  publicarDoAcervo / publicarPostDoAcervo / publicarReelDoAcervo
    -> resultado.mediaId  (ja devolvido pela Graph API)
    -> registrarMediaOferta({ mediaId, postType, chave, titulo,
                              affiliateUrl, chaveUrl, expiraEm })
         -> tabela media_ofertas (SQLite, PK media_id)

WEBHOOK  POST /webhooks/instagram  (mesmo endpoint, mesma assinatura)
  lerEventos(payload)  -> lista tipada: dm | comment

  Fluxo FEED/REELS  (field=comments)
    lerComentario -> { commentId, texto, mediaId, autorId }
    autorId === IG_USER_ID ? ignora (anti-loop)
    deveResponder(texto, palavra) ? -> idempotencia comment:<id>
    buscarMediaOferta(mediaId) -> affiliateUrl | /go/<chaveUrl> | fallback | null
    enviarPrivateReply(commentId, montarResposta(link))
    (flag) responderComentario(commentId, "te respondi no direct")

  Fluxo STORY  (messages + message.reply_to.story.id)
    lerEvento -> { igsid, texto, mid, replyToStoryId }
    ignora is_echo ; deveResponder ; janela 24h ; idempotencia dm:<mid>
    buscarMediaOferta(replyToStoryId)  (aplica TTL 48h do STORY)
    enviarMensagem(sender.id, montarResposta(link))
```

## Modulos

| Arquivo | Responsabilidade | Puro? |
| :--- | :--- | :--- |
| `src/config.js` | `ctaPalavra` (CTA_PALAVRA), `storyTtlHoras`, `diretoComentariosAtivo`, lista de palavras | nao (env) |
| `src/midia/compor.js` | CTA desenhado na arte: palavra-chave vs "link na bio" | sim |
| `src/midia/legenda.js` | CTA na legenda do feed/story | sim |
| `src/canais/publicacao.js` | apos publicar, chama `registrarMediaOferta` (best-effort) | sim (deps) |
| `src/database.js` | tabelas `media_ofertas` e `interacoes_respondidas` + CRUD | nao (sqlite) |
| `src/canais/direct.js` | `lerEventos`, `lerComentario`, filtros, idempotencia | sim |
| `src/canais/disparo.js` | regra pura: decisao de disparo + montar link | sim |
| `src/canais/instagram.js` | `enviarPrivateReply`, `responderComentario` | deps http |
| `src/servidor.js` | routing comments+messages, wiring, throttle | nao |

## Schema (SQLite, idempotente -- padrao do `database.js`)

```sql
CREATE TABLE IF NOT EXISTS media_ofertas (
  media_id      TEXT PRIMARY KEY,
  post_type     TEXT NOT NULL,      -- STORY | IMAGE | CAROUSEL | REEL
  chave         TEXT NOT NULL,
  titulo        TEXT,
  affiliate_url TEXT,               -- registro.link (nosso rastreio)
  chave_url     TEXT,               -- fallback /go/<chave>
  criado_em     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  expira_em     TIMESTAMP           -- STORY: criado+TTL; NULL p/ feed
);
CREATE INDEX IF NOT EXISTS idx_media_ofertas_expira ON media_ofertas (expira_em);

CREATE TABLE IF NOT EXISTS interacoes_respondidas (
  chave_evento TEXT PRIMARY KEY,    -- 'comment:<id>' | 'dm:<mid>'
  tipo         TEXT NOT NULL,        -- COMMENT | DM
  igsid        TEXT,
  media_id     TEXT,
  status       TEXT NOT NULL DEFAULT 'pendente',
  criado_em    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

`media_ofertas` e a fonte do lookup (`media_id` = PK, O(1)). O `acervo.json` continua como esta.
`direct_respondidos` (FEAT-005) permanece; o motor novo usa `interacoes_respondidas`.

## Decisoes

- **Idempotencia atomica** via `INSERT OR IGNORE` na `chave_evento`; se nao inseriu = ja tratado.
- **Falha de envio**: status `pendente` -> `enviado`|`erro` (nao marca como respondido antes de ter
  certeza, ao contrario do `marcarRespondido` atual do Direct, que e legado).
- **Nao usa a fila anti-ban do WhatsApp**: a DM sai direto pela Graph API (`enviarMensagem`). O
  `sendQueue` e do cliente wppconnect (regra inviolavel nº 5 continua valendo para o grupo).
- **Resposta publica** no comentario e flag e roda DEPOIS da DM (nao atrasa o link).
- **Fallback**: `affiliate_url` -> `/go/<chave_url>` -> `obterChaveAtual`/goDestino -> descarta.
- **Palavra-chave**: reusa `deveResponder` (normaliza acento/caixa + boundary); aceita lista
  `DIRECT_PALAVRAS=QUERO,LINK` para backward-compat.

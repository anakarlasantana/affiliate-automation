---
id: FEAT-029
titulo: CTA por palavra-chave e entrega automatica do link via webhook (Feed e Story)
tipo: Improvement
persona: cliente
prioridade: ALTA
origem: "18/12: a publicacao usa CTA generico de 'Link na Bio', que gera alto atrito e baixa
  conversao. Evoluir para CTA por palavra-chave (ex.: QUERO) e entregar o link de afiliado na DM
  automaticamente, em tempo quasi-real, quando o seguidor interage com o Feed/Reels (comentario) ou
  o Story (reply)."
estado: aprovado
aprovado_por: Ana Karla Santana
aprovado_conta: t-ana.santana@cni.com.br
aprovado_em: 2026-12-18T12:38:37.447Z
aprovado_sha: 4750b66ea96fffd42dd4aec5d4cf91a8dd46ebc99f026266dcfebb1d60b882a1
avisos_aceitos: "CA-1: prova será conferida em ai verify proofs (após a implementação) | CA-2: prova
  será conferida em ai verify proofs (após a implementação) | CA-3: prova será conferida em ai
  verify proofs (após a implementação) | CA-4: prova será conferida em ai verify proofs (após a
  implementação) | CA-4: texto sem condição explícita (EARS recomendado) — aceito como texto-livre |
  CA-5: prova será conferida em ai verify proofs (após a implementação) | CA-6: prova será conferida
  em ai verify proofs (após a implementação) | CA-7: prova será conferida em ai verify proofs (após
  a implementação) | CA-7: texto sem condição explícita (EARS recomendado) — aceito como texto-livre
  | CA-8: prova será conferida em ai verify proofs (após a implementação) | CA-9: prova será
  conferida em ai verify proofs (após a implementação) | CA-9: texto sem condição explícita (EARS
  recomendado) — aceito como texto-livre | CA-10: prova será conferida em ai verify proofs (após a
  implementação) | CA-10: texto sem condição explícita (EARS recomendado) — aceito como texto-livre"
aprovado_terminal: "true"
aprovado_origem: git-config
plano_aprovado_por: Ana Karla Santana
plano_aprovado_conta: ""
plano_aprovado_em: 2026-12-18T12:39:47.023Z
plano_sha: de61a79ba24deb0205e90157b4ada34fa306c3c26bf3816bccf3a820fe7b8c11
plano_risco: 10 tarefas (limite 3 sem G2)
plano_terminal: "false"
---

## História

Como seguidor (cliente) de uma página de ofertas, quero comentar ou responder ao story com a
palavra-chave (ex.: `QUERO`) e receber **na hora** o link de afiliado no Direct, para comprar sem
ter que procurar o link na bio — e, como operadora, quero que o sistema identifique sozinho qual
produto gerou aquela interação e entregue o link certo, sem link sem rastreio e sem responder
duas vezes.

## Regras de negócio

- **CTA por palavra-chave.** As legendas (feed e story) e o CTA desenhado na arte passam a convidar
  a comentar/responder uma palavra-chave (padrão `QUERO`), configurável pelo `.env`. O `link na bio`
  continua existindo como **fallback** (quem não usa o Direct, e para a doc continuar coerente).
- **A palavra-chave é case-insensitive e sem acento.** `QUERO`, `quero`, `Quero!`, `quẽro` casam;
  `queroquero`/`linktree` não casam (boundary de palavra, como o `deveResponder` já faz).
- **Persistência do `media_id` no momento da publicação.** Ao publicar story, post, carrossel ou
  reel, o `mediaId` devolvido pela Graph API é vinculado à oferta num índice `media_id → oferta`
  (tabela `media_ofertas`): `post_type` (`STORY`/`IMAGE`/`CAROUSEL`/`REEL`), `chave`, `titulo`,
  `affiliate_url` (nosso link com rastreio), `chave_url` (fallback `/go/<chave>`) e `criado_em`.
- **TTL de Story.** Registro de `STORY` tem expiração (padrão 48 h, configurável); expirado, o
  disparo cai no fallback (link de vitrine `/go`), nunca inventa link. Feed/Reels não expiram.
- **Fluxo Feed/Reels (comentário).** Evento `field=comments` do webhook → ignora comentário do
  próprio perfil (`from.id === IG_USER_ID`) → valida a palavra-chave → idempotência por `comment_id`
  → busca `affiliate_url` pelo `media.id` → **private reply** (`POST /{ig-user-id}/messages` com
  `recipient:{comment_id}`) → resposta pública no comentário é opcional (flag, e sempre depois).
- **Fluxo Story (reply-to-story).** Evento `messages` com `message.reply_to.story.id` → ignora
  `is_echo` → valida a palavra-chave → janela de 24 h → idempotência por `mid` → busca
  `affiliate_url` pelo `reply_to.story.id` → DM (`POST /{ig-user-id}/messages` com
  `recipient:{id: sender.id}`).
- **Quase instantâneo, sem delay nosso.** A DM sai direto pela Graph API (fora da fila anti-ban do
  WhatsApp, que é do cliente wppconnect). O lookup é por chave primária no SQLite. O único atraso é
  a entrega do próprio webhook pela Meta (segundos, fora do nosso controle).
- **Nunca link sem rastreio.** Sem `affiliate_url`/`chave_url`/fallback configurado → descarte
  silencioso com log do motivo (`sem-media`, `expirado`, `sem-link`, `duplicado`,
  `fora-da-janela`, `sem-palavra`), coerente com a regra inviolável nº 1.
- **Idempotência atômica.** A Meta reenvia webhook: a chave do evento (`comment:<id>` / `dm:<mid>`)
  é única (`INSERT OR IGNORE`), então ninguém recebe duas DMs nem o mesmo comentário é respondido
  duas vezes.
- **Sem auto-resposta.** Comentário do próprio perfil e `is_echo` são ignorados (anti-loop).

## Critérios de aceite

- **CA-1** — When o feed/story é publicado, o sistema shall convidar a comentar/responder a
  palavra-chave (padrão `QUERO`) em vez de "link na bio", mantendo o modo "bio" como fallback.
  prova: `unit:test/legenda.test.js`
- **CA-2** — When o CTA por palavra-chave está ativo, o sistema shall desenhá-lo na arte composta
  do story (e do post), sem "link na bio" na arte.
  prova: `unit:test/layout.test.js`
- **CA-3** — When uma mídia é publicada (story, post, carrossel ou reel), o sistema shall persistir
  `media_id → oferta` com `post_type`, `chave`, `titulo`, `affiliate_url`, `chave_url` e `criado_em`.
  prova: `unit:test/publicacao.test.js`
- **CA-4** — O registro de `STORY` shall expirar em 48 h (configurável); expirado, o disparo shall
  usar o fallback de vitrine (/go) e nunca inventar link. Feed/Reels não expiram.
  prova: `unit:test/media-ofertas.test.js`
- **CA-5** — When chega um webhook `field=comments` com a palavra-chave num comentário de terceiro,
  o sistema shall enviar a DM por private reply (`recipient:{comment_id}`) com o link do produto
  atrelado ao `media.id`.
  prova: `unit:test/servidor.test.js`
- **CA-6** — When chega um webhook `messages` de reply-to-story com a palavra-chave, o sistema
  shall enviar a DM (`recipient:{id: sender.id}`) com o link atrelado ao `reply_to.story.id`.
  prova: `unit:test/servidor.test.js`
- **CA-7** — O sistema shall ignorar comentário do próprio perfil, `is_echo`, texto sem a
  palavra-chave e reenvio do mesmo `comment_id`/`mid` (idempotência), sem enviar DM duplicada.
  prova: `unit:test/direct.test.js`
- **CA-8** — When o `media.id` não existe no índice ou o STORY expirou, o sistema shall cair no
  fallback (/go<a chave> ou vitrine) ou descartar silenciosamente — nunca enviar link sem rastreio.
  prova: `unit:test/disparo.test.js`
- **CA-9** — O `.env.example` shall documentar a palavra-chave do CTA, o TTL do story, o kill switch
  do motor de comentários e a permissão `instagram_manage_comments`.
  prova: `unit:test/docs.test.js`
- **CA-10** — O README e `docs/harness/arquitetura.md` shall explicar o CTA por palavra-chave, o
  fluxo dos dois webhooks (comments e messages) e o índice `media_id → oferta`, mantendo a menção
  ao "link na bio" como fallback.
  prova: `unit:test/docs.test.js`

## Não-objetivos

- Não muda o layout do story nem o criativo 4:5 do feed (fonte/posição é a FEAT-027).
- Não mexe na fila anti-ban do WhatsApp nem no envio ao grupo.
- Não adiciona dependência nova (a Graph API é chamada por `axios`, já em uso; o banco é o SQLite
  `better-sqlite3` já em uso).
- Não persiste o conteúdo da mensagem/comentário (retenção mínima LGPD: guarda id e status).
- Não cria rota nova: o webhook continua em `POST /webhooks/instagram`.

## Histórico

- 2026-12-18T12:38:37.447Z — aprovado por Ana Karla Santana <t-ana.santana@cni.com.br> (Notebook, origem git-config); sha 4750b66ea96f; avisos aceitos: 14

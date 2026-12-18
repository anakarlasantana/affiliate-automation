---
id: FEAT-031
titulo: CTA 'Comente QUERO' na arte e vinculo media_ofertas em producao
tipo: Improvement
persona: cliente
prioridade: ALTA
origem: "18/12 (producao): (1) a arte sai com 'COMENTE' sozinho, sem a palavra-chave; o CTA
  recomendado e 'Comente QUERO'; (2) o vinculo media_id->oferta (FEAT-029) NAO e gravado em producao
  — guard 'if (!gravar && !deps.canal) return' bloqueia o caminho real (automatica.js chama publicar
  sem deps) — entao o comentario 'QUERO' cai no fallback em vez do link do post; (3) o npm run
  verify no deploy grava linhas de teste no media_ofertas de producao."
estado: aprovado
aprovado_por: Ana Karla Santana
aprovado_conta: ""
aprovado_em: 2026-12-18T14:35:58.917Z
aprovado_sha: c305ff851c228c5a2f4f5e97e255c5f0ea00002e00389559c7f6eb7d1abe5d57
avisos_aceitos: "CA-1: prova será conferida em ai verify proofs (após a implementação) | CA-2: prova
  será conferida em ai verify proofs (após a implementação) | CA-2: texto sem condição explícita
  (EARS recomendado) — aceito como texto-livre | CA-3: prova será conferida em ai verify proofs
  (após a implementação) | CA-4: prova será conferida em ai verify proofs (após a implementação) |
  CA-4: texto sem condição explícita (EARS recomendado) — aceito como texto-livre | CA-5: prova será
  conferida em ai verify proofs (após a implementação) | CA-5: texto sem condição explícita (EARS
  recomendado) — aceito como texto-livre | CA-6: prova será conferida em ai verify proofs (após a
  implementação) | CA-6: texto sem condição explícita (EARS recomendado) — aceito como texto-livre |
  CA-7: prova será conferida em ai verify proofs (após a implementação) | CA-7: texto sem condição
  explícita (EARS recomendado) — aceito como texto-livre | CA-8: prova será conferida em ai verify
  proofs (após a implementação) | CA-8: texto sem condição explícita (EARS recomendado) — aceito
  como texto-livre"
aprovado_terminal: "false"
aprovado_origem: declarado
plano_aprovado_por: Ana Karla Santana
plano_aprovado_conta: ""
plano_aprovado_em: 2026-12-18T14:35:59.199Z
plano_sha: ea50eab6217c3136cb51d9dc81571081bde6e662abc96bc31c328c952a4c2950
plano_risco: 7 tarefas (limite 3 sem G2)
plano_terminal: "false"
---

## História

Como seguidor, quero ver na faixa amarela da arte o convite **'Comente QUERO'** para saber exatamente o que digitar; como operadora, quero que o sistema grave o vínculo **media_id → oferta** a cada publicação para que o comentário 'QUERO' entregue o link do **produto daquela publicação**, sem que os testes sujem o banco de produção.

## Regras de negócio

- **CTA na arte = 'Comente <palavra>'** (preferido: **Comente QUERO**), 1 linha na faixa amarela — diz a ação E a palavra exata (sem ambiguidade de "quero/link/nada").
- A **legenda** e o **apoio** mantêm a promessa do link no Direct (a arte dá o gatilho).
- O texto tem de **caber** na zona `cta` do template (story/post) sem redesenhar o layout (FEAT-027).
- **O vínculo `media_ofertas` é obrigatório em produção**: ao publicar (story/post/reel) grava `mediaId -> {post_type, chave, titulo, affiliate_url, chave_url, expira_em}` (`affiliate_url` = `registro.link`).
- **Falha ao gravar o índice nunca desfaz a publicação** (best-effort, só loga) — mas tem de ser **tentado de verdade**, não silenciado por guarda de teste.
- **Testes não escrevem no banco de produção** (`data/ofertas.db` real).
- **Backfill**: os `mediaId` já publicados (no `acervo.json` com `publicadoEm`+`mediaId`) ganham vínculo para o 'QUERO' funcionar nas publicações já no ar.

## Critérios de aceite

- **CA-1** — When CTA_PALAVRA=QUERO, a arte do story/post shall mostrar **'Comente QUERO'** na faixa amarela.
  prova: `unit:test/midia.test.js`
- **CA-2** — 'Comente QUERO' shall caber na zona `cta` (largura na margem) sem redesenhar o layout; o tamanho do CTA pode ser ajustado.
  prova: `unit:test/layout.test.js`
- **CA-3** — When `publicarDoAcervo` publica **sem `deps`** (caminho real da produção), shall gravar `media_ofertas` com o `mediaId` real.
  prova: `unit:test/publicacao.test.js`
- **CA-4** — Gravar o vínculo shall ser best-effort: erro não desfaz a publicação e é logado.
  prova: `unit:test/publicacao.test.js`
- **CA-5** — `node --test` shall **não** gravar linhas em `media_ofertas`/`interacoes_respondidas` do banco real.
  prova: `unit:test/media-ofertas.test.js`
- **CA-6** — Shall existir backfill a partir do `acervo.json` (`publicadoEm`+`mediaId`) → grava `media_ofertas`.
  prova: `unit:test/media-ofertas.test.js`
- **CA-7** — A legenda shall manter 'Comente QUERO e receba o link no Direct' e o apoio 'QUERO · link no direct'.
  prova: `unit:test/legenda.test.js`
- **CA-8** — O README shall documentar o CTA 'Comente QUERO' e o backfill, mantendo 'link na bio' como fallback.
  prova: `unit:test/docs.test.js`

## Não-objetivos

- Não redesenha o layout; não mexe no webhook/Meta (depende do app Live/Advanced Access); não muda 'nunca link sem rastreio'; não adiciona dependência.

## Histórico

- 2026-12-18T14:35:58.917Z — aprovado por Ana Karla Santana <sem conta> (Notebook, origem declarado); sha c305ff851c22; avisos aceitos: 14

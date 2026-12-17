---
id: FEAT-029
titulo: Comentario com o link de afiliado no story e no post
persona: operadora
prioridade: ALTA
origem: "17/12: o story sai so com 'LINK NA BIO' e o post so com 'link na bio' — o seguidor nao ve o
  link do produto em lugar nenhum, porque a API do Instagram nao aceita link clicavel no story. A
  mesma oferta ja vai ao grupo do WhatsApp com o link de afiliado (meuLink/linkFinal, guardado em
  registro.link do acervo). Pedido: publicar o story e o post com um comentario do autor contendo o
  titulo do produto e esse link de afiliado."
estado: aprovado
aprovado_por: Ana Karla Santana
aprovado_conta: t-ana.santana@cni.com.br
aprovado_em: 2026-12-17T17:26:14.258Z
aprovado_sha: 241e353fc8ef4a8d5a494715df0b4f26ef4922e58978ffc5f15a5234fe505fca
avisos_aceitos: "CA-1: prova será conferida em ai verify proofs (após a implementação) | CA-2: prova
  será conferida em ai verify proofs (após a implementação) | CA-3: prova será conferida em ai
  verify proofs (após a implementação) | CA-3: texto sem condição explícita (EARS recomendado) —
  aceito como texto-livre | CA-4: prova será conferida em ai verify proofs (após a implementação) |
  CA-5: prova será conferida em ai verify proofs (após a implementação) | CA-6: prova será conferida
  em ai verify proofs (após a implementação) | CA-6: texto sem condição explícita (EARS recomendado)
  — aceito como texto-livre | CA-7: prova será conferida em ai verify proofs (após a implementação)
  | CA-7: texto sem condição explícita (EARS recomendado) — aceito como texto-livre | CA-8: prova
  será conferida em ai verify proofs (após a implementação) | CA-8: texto sem condição explícita
  (EARS recomendado) — aceito como texto-livre"
aprovado_terminal: "true"
aprovado_origem: git-config
plano_aprovado_por: Ana Karla Santana
plano_aprovado_conta: t-ana.santana@cni.com.br
plano_aprovado_em: 2026-12-17T17:27:51.582Z
plano_sha: 980dbe0d943b1c099f0d2e5d73f5725a296ffbd4623f1b8c57bf2e8b4d3d8c27
plano_risco: 7 tarefas (limite 3 sem G2)
plano_terminal: "true"
---

## História

Como operadora, quero que cada **story** e cada **post do feed** saiam com um **comentário** contendo
o **título do produto e o link de afiliado** (o mesmo que foi ao grupo do WhatsApp), para que quem
vê a publicação encontre o link real do produto — já que o Instagram não deixa link clicável no story.

## Regras de negócio

- **O link do comentário é o link de afiliado da oferta.** É o mesmo `linkFinal` que foi ao grupo do
  WhatsApp e que já está gravado em `registro.link` no acervo (`src/midia/acervo.js`). Não é a URL da
  loja sem tracking, não é "link na bio", não é outro link.
- **O comentário é do autor da publicação.** É um comentário normal, criado pela conta que publicou
  (`POST /<media_id>/comments` no Graph API), depois que o `mediaId` existe.
- **O comentário não pode desfazer a publicação.** Se o comentário falhar (permissão, API, rede), o
  story/post já publicado **fica publicado** e continua marcado no acervo — o erro só é logado.
- **Link quebrado nunca.** Se `registro.link` estiver vazio, o sistema usa o link curto `/go/<chave>`
  ou **omite** o comentário — nunca posta comentário com link inválido.
- **Texto sanitizado.** Título sem os asteriscos de negrito do WhatsApp e sem emoji que vira "tofu"
  no Instagram; o link nunca é cortado.
- **Vale para os dois formatos.** Story (9:16) e post do feed (4:5). Reels fica fora (não foi pedido).
- **Controle operacional.** `COMENTARIO_PRODUTO_ATIVO=0` desliga o comentário sem deploy.

## Critérios de aceite

- **CA-1** — When publicar um **story**, o sistema shall criar um comentário no media publicado com
  o **título do produto + o link de afiliado** da oferta.
  prova: `unit:test/publicacao.test.js`
- **CA-2** — When publicar um **post** do feed, o sistema shall criar o mesmo comentário (título +
  link de afiliado) no media publicado.
  prova: `unit:test/publicacao.test.js`
- **CA-3** — O link do comentário shall ser exatamente `registro.link` (o link de afiliado que foi ao
  grupo), e nunca a URL da loja sem tracking nem "link na bio".
  prova: `unit:test/publicacao.test.js`
- **CA-4** — If `registro.link` estiver vazio, o sistema shall usar o link curto `/go/<chave>` ou
  omitir o comentário — nunca comentar com link quebrado.
  prova: `unit:test/publicacao.test.js`
- **CA-5** — If o comentário falhar (API/permissão), o story/post já publicado shall permanecer
  publicado e marcado no acervo; o erro é logado e não propaga.
  prova: `unit:test/publicacao.test.js`
- **CA-6** — O texto do comentário shall ser sanitizado (sem `*` de negrito, sem emoji tofu) e
  truncado por linha inteira respeitando 2.200 caracteres, sem cortar o link.
  prova: `unit:test/publicacao.test.js`
- **CA-7** — `COMENTARIO_PRODUTO_ATIVO=0` shall suprimir o comentário.
  prova: `unit:test/publicacao.test.js`
- **CA-8** — O `comentar` shall chamar `POST /<media_id>/comments` com `message` no Graph API, no
  mesmo padrão `http` injetável dos outros chamados do canal.
  prova: `unit:test/instagram.test.js`

## Não-objetivos

- Não usa link sticker no story (a API do Instagram não suporta).
- Não encurta o link: o comentário aceita até 2.200 caracteres, o link de afiliado cabe inteiro.
- Não altera o criativo (imagem) nem a legenda do story/post.
- Não comenta em **reels**.
- Não muda a legenda do WhatsApp nem a bio.
- Ver `docs/debitos-tecnicos.md` (DT-003) para o domínio público: o link `/go/<chave>` depende de
  `GO_BASE_URL` estável; o link de afiliado em si (`registro.link`) não depende do nosso domínio.

## Pré-requisito de operação (não é código)

- O token do Instagram precisa da permissão **`instagram_manage_comments`** para criar o comentário.
  Sem ela, o comentário falha e o story/post continua publicado (CA-5).

## Histórico

- 2026-12-17T17:26:14.258Z — aprovado por Ana Karla Santana <t-ana.santana@cni.com.br> (Notebook, origem git-config); sha 241e353fc8ef; avisos aceitos: 12

# Desenho -- FEAT-029 (comentario com o link de afiliado no story e no post)

## O buraco medido

```
criativo do story  -> CTA "LINK NA BIO"  (src/midia/compor.js:30)
legenda do story   -> "titulo — preco\n🔗 link na bio"  (src/canais/publicacao.js:61-65)
post do feed       -> "🔗 Link na bio → abre a oferta"  (src/midia/legenda.js:264-268)
API do Instagram   -> nao aceita link clicavel no story, nem link sticker
comentario         -> NAO EXISTE (grep 'comments' em src/ = vazio)
```

O seguidor nao ve o link do produto em lugar nenhum. A oferta ja tem o link de afiliado (o mesmo
que foi ao grupo do WhatsApp) guardado em `registro.link` no acervo.

## Onde o link ja esta

`data/midia/acervo.json` -> cada chave tem:

```json
"meli-MLB5609794737": {
  "arquivo": "49921a35f6e1ae9117d1d03c6f1236c13d4737a2.jpg",
  "link": "https://produto.mercadolivre.com.br/MLB-5609794737-_JM?matt_tool=20619494&matt_word=affiliate",
  "preco": 4725,
  "titulo": "...",
  "publicadoEm": "...",
  "mediaId": "..."
}
```

`link` = `linkFinal` do `app.js:673-680` = `meuLink` do provider = o mesmo que foi ao WhatsApp.
Fonte unica de verdade; o comentario nao precisa de novo cadastro.

## Fluxo da correcao

```
publicarDoAcervo / publicarPostDoAcervo
  registro = acervo[chave]          -> titulo, link (link de afiliado)
      |
      +-- comentarioDoProduto({ titulo: registro.titulo, link: registro.link, ... })
      |      titulo sanitizado + " — " + link        (funcao pura, testavel)
      |      sem link? -> /go/<chave> ou omite
      |
      +-- publicarStory / publicarFeed  -> mediaId
      |
      +-- comentar(config.instagram, mediaId, comentario)   [try/catch, best-effort]
             POST <userId>/.../<mediaId>/comments?message=...&access_token=...
             falhou -> loga e segue; story/post fica publicado (CA-5)
```

## Contrato

| Funcao | Forma |
| :--- | :--- |
| `comentarioDoProduto({ titulo, link, chave, goBaseUrl, limite })` | `string` ou `''` (sem link valido) |
| `comentar(ig, mediaId, texto, { http })` | `Promise<string>` id do comentario |

## Decisoes e por ques

- **Link de afiliado inteiro, nao `/go`.** Voce pediu: o mesmo link que foi ao grupo. O comentario
  aceita 2.200 chars (o link tem ~93), entao nao precisa encurtar. O `/go/<chave>` fica so como
  fallback (CA-4) e o encurtador proprio fica fora desta spec.
- **Best-effort (CA-5).** O story/post ja esta no ar quando o comentario e criado; falha nele nao
  pode desfazer nem marcar como nao publicado.
- **Sanitiza o titulo.** `*MENOR PRECO*` do WhatsApp apareceria literal no comentario do IG; reaproveita
  `limparTextoDoGrupo`/`semEmoji`.
- **Flag no `.env`.** Desliga o comentario sem deploy, igual as outras flags do repo.

## Riscos

| Risco | Mitigacao |
| :--- | :--- |
| Token sem `instagram_manage_comments` | CA-5: falha do comentario nao derruba a publicacao; registrar como pre-requisito de operacao |
| `registro.link` vazio (oferta antiga/sem link) | CA-4: cai no `/go/<chave>` ou omite |
| Titulo gigante estourar 2.200 chars | CA-6: truncar por linha inteira, sem cortar o link |

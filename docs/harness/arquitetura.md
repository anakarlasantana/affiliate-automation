# Arquitetura — affiliate-automation

Mapa do fluxo real, com os nomes de função que existem no código. Serve para
responder "onde olhar" antes de editar. Para o contrato de loja, ver
[`contrato-provider.md`](contrato-provider.md).

## Fluxo de uma oferta

```
mensagem (WhatsApp/Telegram)
  └─ extrairLinks(texto)                         linkResolver.js
      └─ expandirLink(urlEncurtada)              resolve encurtador/meta refresh/JS
          └─ desembrulharAfiliadoRedirecionador  remove rede de afiliado de terceiro
              └─ sanitizarUrl(urlFinal, params)  remove tracking alheio
                  └─ ehPaginaNaoProduto(url)     registry: é vitrine/perfil/convite?
                  └─ resolverMergulhador(url)    registry: página intermediária?
                  └─ chaveProduto(url)           registry: identidade p/ dedup
                      └─ jaFoiEnviada(chave)     database: já publicamos este item?
                      └─ converterParaAfiliado(urlLimpa, urlOriginal)
                              └─ <Loja>Provider.converter()  nosso link
                      └─ imagem (cascata)            imagem.js + lojaApi.js
                      └─ SendQueue.enqueue(item)     fila anti-ban persistente
                          └─ envio ao grupo           wppconnect
                              └─ registrarEnvio(chave) database
```

`processarOferta()` em `src/app.js` é quem amarra esse encadeamento. Nenhum
outro módulo deve chamar o cliente do WhatsApp.

## Arquivo → responsabilidade → o que ele NÃO faz

| Arquivo | Responsabilidade | Não faz |
| :--- | :--- | :--- |
| `src/app.js` | orquestrador: listeners (wppconnect + Telegram), `processarOferta()`, boot resiliente (detecção de Chrome, versão do WhatsApp Web, limpeza de `SingletonLock`), `--doctor`, `--diag-midia` | não decide formato de link de loja; não implementa conversão |
| `src/config.js` | todas as variáveis de ambiente, caminhos absolutos derivados do arquivo, fuso de operação (`horaOperacional`, `inicioDoDiaOperacional`), janelas/delays anti-ban, validação de obrigatórias | não contém regra de negócio de loja |
| `src/linkResolver.js` | expandir encurtadores (`expandirLink`), redirect por JS (`extrairRedirectJS`), desembrulhar afiliados de terceiros, sanitizar (`sanitizarUrl`), extrair imagem (`extrairImagemProduto`, `extrairImagemDaLoja`, `extrairImagemDeUrl`, `extrairGaleria`) | não gera link de afiliado; não envia nada |
| `src/affiliates/index.js` | registry: `perfilDeUrl`, `ehPaginaNaoProduto`, `resolverMergulhador`, `paramsRemoverPara`, `chaveProduto`, `resumoLojas`, `converterParaAfiliado` | não implementa loja nenhuma |
| `src/affiliates/base.js` | contrato `AffiliateProvider` (campos estáticos + `perfil` + `converter`) | não é instanciado diretamente |
| `src/affiliates/<loja>.js` | o **Perfil da Loja**: domínios, credenciais exigidas, peculiaridades de URL e a conversão para o nosso link | não conhece fila, banco nem envio |
| `src/imagem.js` | cascata de imagem (mensagem → `downloadMedia` → og:image → API da loja → placeholder), validação de dimensão (`MIN_LADO_FOTO = 300`) e legenda (`LIMITE_LEGENDA_FOTO = 1000`) | não baixa link nem converte afiliado |
| `src/lojaApi.js` | imagens por API oficial da loja (`imagemPelaApiDaLoja`, `imagemShopee`, `lojasComApiDeImagem`) | não é usado para gerar link |
| `src/database.js` | SQLite (`data/ofertas.db`, WAL): dedup (`ofertas_enviadas`) + fila (`fila_envio`) | não aplica política anti-ban |
| `src/sendQueue.js` | `SendQueue`: fila em memória persistida em `data/fila-status.json`, `restaurarPendentes`, delays por faixa horária | não decide o que é oferta válida |
| `src/status.js` | `npm run status`: fila + credenciais faltantes | não envia |

## Fronteiras que o código respeita

- **Captura ≠ domínio.** `app.js` sabe *quando* enviar; `affiliates/` sabe *como*
  virar link nosso.
- **Persistência ≠ política.** `database.js` grava; `sendQueue.js` decide o ritmo
  (janelas quentes, silêncio, delays).
- **Rede ≠ parsing.** Toda saída HTTP passa por `linkResolver.js`, que é o único
  lugar que segue redirects e lê `<meta refresh>`/JS.
- **Ambiente ≠ código.** Nenhuma credencial ou fuso hardcoded: tudo em
  `src/config.js` a partir do `.env`.

## Canais e mídia (FEAT-003 a FEAT-006)

Módulos de lógica **pura** criados com as specs de Instagram (sem rede, sem token):

| Arquivo | Responsabilidade |
| :--- | :--- |
| `src/midia/preco.js` | extrai preço/desconto do texto ouvido e escolhe entre API e texto |
| `src/midia/quadro.js` | enquadramento 9:16 (cover), decisão PNG/WebP→JPEG, nome com hash |
| `src/redirecionador.js` | `/go/<chave>` → destino https + contagem de clique |
| `src/canais/base.js` | contrato `CanalPublisher` + `decidirPublicacao()` (kill switch, preço, quota, dedup, limite) |
| `src/canais/direct.js` | assinatura do webhook, leitura do evento, janela de 24 h, texto da DM |
| `src/canais/reels.js` | formato (carrossel/zoom), argv do ffmpeg 9:16 e payloads REELS/CAROUSEL |

**Implementado** (sem credencial, coberto por `node --test`):

| Arquivo | Faz |
| :--- | :--- |
| `src/midia/compor.js` | story 1080×1920 JPEG com faixa de preço e CTA (ffmpeg) |
| `src/midia/video.js` | Reel H.264 9:16 a partir das fotos (ffmpeg) |
| `src/servidor.js` | `GET /go/<chave>`, `GET /midia/<arquivo>`, `POST /webhooks/instagram` |
| `src/canais/instagram.js` | Graph API: container → `media_publish`, quota |
| `src/canais/index.js` | registry de canais (`InstagramStory`) |
| `scripts/verificar-ig.mjs` | checagem read-only de token/quota (`npm run verify:ig`) |
| `src/midia/acervo.js` | índice `chave → arquivo/link/preço` (`data/midia/acervo.json`) |
| `src/canais/publicacao.js` | guardas de publicação + legenda + quota → `npm run publicar` |
| `src/midia/layout.js` | composição sobre o template da marca (zonas, normalização, contain) |
| `assets/template/` | `story-base.png` (1080×1920) + `story.json` com as zonas medidas |
| `src/oferta.js` | ponto único do pipeline: grava destino sempre e mídia composta só com foto real (FEAT-009) |
| `src/instancia.js` | trava do perfil do Chrome (uma instância), janela do QR sem TTY e decisão de encerrar no `browserClose` (FEAT-010) |

**Ainda depende de credencial/infra** (não testável offline): publicar de verdade no Instagram
(`IG_USER_ID` + `IG_ACCESS_TOKEN` e domínio público), validar a galeria do Mercado Livre (OAuth) e
colocar HTTPS na frente do `npm run servidor` (Caddy/nginx).


## Verificação

`npm run check` (sintaxe de todos os arquivos) + `npm test` (`node --test`).
Testes cobrem `linkResolver` e `imagem`, que são justamente os módulos com
parsing frágil. `src/affiliates/*` não tem teste unitário hoje — mudança de
provider deve ser validada com uma url real e o `npm run doctor`.


## Débitos e pendências

O que foi **adiado de propósito** e o que foi **descoberto no uso** e ainda não
foi resolvido fica em [`docs/debitos-tecnicos.md`](../debitos-tecnicos.md), com
status, o que já existe, o que falta e qual decisão destrava.

Em aberto hoje:

- **DT-001 · Reels** — publicação pronta (container, `FINISHED`, teto, preflight de
  `video/mp4`), mas **nada gera o MP4**: `gerarVideo()` é código morto e a foto
  original não é guardada. Adiado para definir formato/duração/roteiro.
- **DT-002** — emoji no **story** ainda sai como `▯` (o `semEmoji` só vale no feed).
- **DT-003** — URL pública efêmera (túnel ngrok): quando muda, a mídia e a bio caem.
- **DT-004** — `app.js` sem teste de integração (o bug de TDZ passou por 181 testes).
- **DT-005** — 22 stories em quarentena sem foto original (decisão: apagar ou manter).


## Conexão do WhatsApp: resiliência (FEAT-023 / FEAT-024)

O `create()` do wppconnect, na VPS, às vezes fica parado em `isLogged` com a página **viva**
(`Auto close` decrementando) e nunca chega a `inChat`. O sintoma no log:

```
[wa] create pendurado ha 120s · ultimo estado=isLogged (ha 116s)
```

O que acontece a cada 30 s de vigia (`src/whatsapp/resiliencia.js`):

```
criarClienteWhatsApp()            Chromium sobe com --remote-debugging-port=$WPP_CDP_PORT
  └─ vigia de estado (30 s)
       └─ detectarTravamento({ estado, desde, agora, limiteSeg: WPP_TRAVAMENTO_SEG })
            └─ travado?
                 ├─ 1. obterPagina() via CDP -> recarregarPagina()   (processo e sessão intactos)
                 ├─ 2. limparCacheDoPerfil()                        (só caches: Cookies/LS/IDB ficam)
                 ├─ 3. reconectar (o retry do create)
                 └─ 4. precisa-qr -> exit(1) -> systemd religa
```

**Por que via CDP:** o `create()` do wppconnect 2.4.7 não expõe a `page` durante o próprio boot.
Sem a porta de debug, o único caminho seria matar o processo — exatamente o que se quer evitar.
A porta escuta **só em `127.0.0.1`** (o CDP não tem autenticação).

**Armadilha que já custou 3 ofertas (FEAT-024):** o `puppeteer-core.connect()` abre uma
**segunda** conexão, com `protocolTimeout` próprio. Como o `downloadMedia` roda na página obtida
por esse anexo, vale o **menor** timeout. Com `120000` no launch e `60000` no anexo, toda foto
grande falhava com `Runtime.callFunctionOn timed out`. Hoje há uma fonte única:
`config.whatsapp.protocolTimeoutMs` (`WPP_PROTOCOL_TIMEOUT`, padrão 120 s) — e o teste CA-5
recusa qualquer `protocolTimeout` literal.

**Prova em produção (28/11):** duas recuperações automáticas, ~15 s cada, sem QR:

```
17:30:49  🩹 TRAVAMENTO: 116s em "isLogged" — recarregando (tentativa 1)
17:30:50     pagina recarregada
17:31:05  ✅ WhatsApp conectado na tentativa 1/3
```


## Limites, janelas e revalidação de preço (FEAT-026 / FEAT-027)

### O problema medido

```
espera mediana entre captura e publicação ... 16,3h   (p90 24,4h)
chegada ..................................... 147 ofertas/dia
capacidade (teto) ........................... 100/dia
```

A fila é FIFO e o preço fica **queimado na imagem** no instante da captura. Publicar isso não é
"oferta atrasada": é informação errada — e o story ainda vive 24 h no ar depois.

### Fluxo do ciclo

```
ciclo()
  ├─ teto efetivo (janelas.js)
  │    0-7h  -> MAX_STORIES_MADRUGADA (5)      madrugada: menos volume, NÃO pausa
  │    resto -> MAX_STORIES_DIA (100)
  ├─ story pendente respeitando OFERTA_TTL_HORAS
  └─ revalidação (só se REVALIDAR_PRECO e houver fotoOriginal)
        consulta a loja (timeout 5 s)
          ├─ falhou/sem preço -> publica + log `preco-nao-verificado`  (fail-open)
          └─ ok -> decidirRevalidacao()
                    ≤2%     publica
                    2–30%   recompor.js refaz a arte com o preço novo
                    >30%    descarta (`preco-subiu-demais`)
```

### Por que a foto original passou a ficar no acervo

A original morria junto com a fila do WhatsApp (`DELETE FROM fila_envio`). Sem ela não havia de
onde recompor. Agora o acervo guarda `fotoOriginal` e **apaga o arquivo depois de publicar** — o
nome da mídia é o hash da foto, então recompor sobrescreve a composta sem deixar órfão.

### Onde cada regra mora

| Arquivo | Papel |
| :--- | :--- |
| `src/publicacao/janelas.js` | `tetoEfetivoDeStories` — puro, hora entra por parâmetro |
| `src/publicacao/revalidar.js` | `decidirRevalidacao` — puro, os dois preços entram por parâmetro |
| `src/publicacao/recompor.js` | refaz a arte a partir da original |
| `src/midia/acervo.js` | guarda/apaga `fotoOriginal` |
| `src/publicacao/automatica.js` | liga tudo; aceita `deps` para teste sem rede |

O teste de integração (`test/ciclo-revalidacao.test.js`) prova a **ligação** sem tocar em rede nem
ffmpeg; o `test/fluxo-completo.test.js` prova a **corrente** com ffmpeg real.

## Fluxo do Instagram (FEAT-011 a FEAT-014)

```
oferta ouvida (app.js)
   ├─ converterParaAfiliado() ............ nosso link
   ├─ foto real + preco (origem vence o texto)
   └─ registrarOferta() .................. src/oferta.js
        ├─ go-destinos.json : chave -> link de afiliado
        ├─ story 9:16  -> data/midia/<hash>.jpg      (chave `meli-MLB1`)
        └─ post  4:5   -> data/midia/<hash>-post.jpg (chave `meli-MLB1:post`)

ciclo automatico (src/publicacao/automatica.js)
   ├─ servidor de midia interno (src/servidor.js como FILHO, :3000 loopback)
   ├─ preflight: /health + /midia/<arquivo> (tipo certo por formato)
   ├─ escolha: story (12/dia) · post (6/dia, 1 a cada 2 stories) · reel (adiado)
   └─ publica -> canal Instagram -> marca publicadoEm + mediaId no acervo

visitante
   └─ GET /go/<chave> -> 302 link de afiliado | GET /go -> ultimo publicado
         (Caddy termina o HTTPS na VPS; a porta 3000 fica fechada)
```

A legenda (FEAT-014) é montada por regra: gancho ≤125 chars com produto e preço, desconto calculado,
cupom quando existir, CTA coerente com `GO_DESTINO` e até 10 hashtags.

## CTA por palavra-chave e entrega via webhook (FEAT-029)

```
publicacao (story/post/reel)
   └─ media_publish -> mediaId
        └─ registrarMediaOferta() .......... tabela media_ofertas (PK media_id)
             media_id -> {post_type, chave, titulo, affiliate_url, chave_url, expira_em}
             STORY expira em STORY_TTL_HORAS (48h); feed/reel nunca expira

webhook POST /webhooks/instagram  (mesma assinatura X-Hub-Signature-256)
   ├─ field=comments  -> private reply  (recipient:{comment_id})    [Feed/Reels]
   └─ messages (reply_to.story.id) -> DM (recipient:{id: sender.id}) [Story]

   lerEventos()  -> lista tipada (dm | comment)               src/canais/direct.js
   decidirDisparo() -> {enviar, motivo, link}  (PURA)         src/canais/disparo.js
   reservarInteracao('comment:<id>'|'dm:<mid>') -> idempotencia  tabela interacoes_respondidas
   enviarPrivateReply() / enviarMensagem()                    src/canais/instagram.js

   fallback: affiliate_url -> /go/<chave_url> -> /go (oferta atual) -> descarta
   filtros: is_echo, comentario do proprio perfil (IG_USER_ID), palavra-chave, TTL do STORY
```

`media_ofertas` é a fonte do lookup (por `media_id`, O(1)); o `acervo.json` continua como está. A
DM sai direto pela Graph API (fora da fila anti-ban do WhatsApp). A resposta pública no comentário
(`<comment_id>/replies`) é opcional (flag) e roda **depois** da DM. O CTA por palavra-chave (`QUERO`)
é configurável (`CTA_PALAVRA`) e o `link na bio` segue como fallback.

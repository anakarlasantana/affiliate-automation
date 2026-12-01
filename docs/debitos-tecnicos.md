# Débitos técnicos

Registro do que foi **adiado de propósito** e do que foi **descoberto no uso** e
ainda não foi resolvido. Cada item diz o que já existe, o que falta e **qual
decisão destrava**.

> Regra: débito é registrado no mesmo commit que o adia. Item resolvido sai daqui.

---

## DT-001 · Reels: a publicação está pronta, falta **gerar o vídeo**

**Status:** adiado por decisão de produto (27/11/2026) — precisa amadurecer o
formato antes de ligar.

### O que já está pronto e testado

| Peça | Onde | Prova |
| :--- | :--- | :--- |
| Container `REELS` com `share_to_feed=true` | `src/canais/instagram.js` | `test/instagram.test.js` |
| Espera do `status_code=FINISHED` antes de publicar | `publicarFeed` + `aguardarContainer` | teste verifica a **ordem** das chamadas |
| Publicação com teto próprio | `publicarReelDoAcervo` (`MAX_REELS_DIA`) | `test/auto-publicacao.test.js` |
| Preflight de `video/mp4` | `preflight({ esperado })` | idem |
| Escolha do formato no ciclo | `src/publicacao/automatica.js` | teste "reel publicado quando story/post não cabem" |

Ou seja: **se existir um MP4 na chave `<produto>:reel`, ele é publicado hoje.**
Nada no caminho de publicação falta.

### O que falta

1. **Ninguém gera o MP4.** `gerarVideo()` existe em `src/midia/video.js` (ffmpeg
   H.264 9:16, ≤30 s) e é **código morto** — nenhum módulo o chama.
2. **A foto original não é guardada.** `registrarOferta` compõe o story e o post
   e apaga a foto temporária. Sem ela não há de onde gerar o vídeo depois.
3. **Nada registra `<produto>:reel`** no acervo (`formato: 'reel'`).

### Por que foi adiado

- **Decisão de produto pendente:** formato (zoom na foto? slideshow? texto
  animado?), duração, capa e roteiro. Um reel genérico de foto parada converte
  menos que um story — não vale publicar só porque é tecnicamente possível.
- **Custo:** 5–15 s de CPU por vídeo 1080×1920. Em 56 ofertas/dia são ~10 min/dia
  de ffmpeg e ~1–3 MB por reel em disco.

### Opções (escolher uma quando houver decisão)

| Opção | Como fica | Custo |
| :--- | :--- | :--- |
| **A · na captura** | `registrarOferta` gera `<chave>:reel` junto com story e post | +5–15 s por oferta; disco cresce |
| **B · sob demanda** | `npm run preparar:reel -- <chave> --foto …` gera e registra; o ciclo publica | controle total, operação manual |
| **C · só ofertas fortes** *(recomendada)* | gera apenas quando desconto ≥ X% ou preço ≥ Y | menos volume, mais relevância |

### O que destrava

1. Definir o **roteiro/duração** do reel (produto).
2. Escolher A, B ou C.
3. Guardar a foto original (hoje é descartada) — pré-requisito de qualquer opção.
4. Implementar `gerarVideo` → `registrarNoAcervo(…, { formato: 'reel' })`.
5. Validar com `npm run verificar` + uma publicação real com `--seco` antes.

---

## DT-002 · Emoji no **story** ainda vira quadradinho (tofu)

**Status:** aberto — descoberto ao compor o primeiro post real.

`semEmoji()` foi aplicado no criativo do **feed** (`src/midia/feed.js`), mas o
**story** continua desenhando o título cru (`src/midia/layout.js` via `oferta.js`).
Um título como `OPORTUNIDADE RARA! 🎟️` sai com `▯` no JPEG.

**Correção:** aplicar `semEmoji()` no `textos.titulo` antes de compor o story
(~3 linhas em `src/oferta.js`) + teste de regressão.
**Impacto:** cosmético, mas aparece em boa parte das ofertas (títulos com emoji
são a regra nos grupos).

---

## DT-003 · URL pública efêmera (túnel ngrok)

**Status:** aberto — bloqueia a operação 24/7 de verdade.

`PUBLIC_BASE_URL`/`GO_BASE_URL` apontam para um túnel ngrok gratuito
(`…ngrok-free.dev`). Quando o túnel muda:

- a **Meta não consegue baixar a mídia** (volta 9004 — foi o erro de 27/11);
- **todo `/go` morre**, inclusive o link da bio.

**Correção:** domínio próprio + Caddy na VPS (item do deploy), com `systemd`
para o app (o servidor de mídia já sobe junto — FEAT-012 CA-7).

---

## DT-004 · `app.js` não tem teste de integração

**Status:** aberto — o bug mais caro da sessão passou por aqui.

Um bloco de preço foi inserido **antes** da declaração de `mensagemFinal`
(`const`, TDZ) e **toda oferta** quebrava com `Cannot access 'mensagemFinal'
before initialization`. Passou por `node --check` e por 181 testes; só o log em
produção pegou.

Hoje existe uma prova de **ordem** no texto do pipeline (`test/preco-origem.test.js`),
que é um paliativo. O correto é extrair o corpo de `processarOferta` para um
módulo importável e testá-lo com um cliente falso.

---

## DT-005 · 22 stories em quarentena que nunca serão publicados

**Status:** aberto — decisão pendente.

`data/midia/acervo-legado.json` guarda 22 stories compostos com as regras antigas
(preço de cupom, CTA "ENTRE NO GRUPO"). Eles saíram do acervo ativo para não
serem publicados errados, mas **as fotos originais não existem mais** — não são
recomponíveis.

**Decisão:** apagar os arquivos (liberar disco) ou manter como histórico.

---

## DT-006 · `logs/app.log` cresce sem rotação

**Status:** aberto — descoberto ao revisar a documentação.

O app espelha **tudo** em `logs/app.log` (`espelharLogsEmArquivo()`), inclusive o log do Instagram.
Num dia de operação normal o arquivo passa de 3 mil linhas; nada o rotaciona, então ele cresce
indefinidamente e ocupa disco no VPS.

**Correção:** `logrotate` (diário, 7 cópias, `compress`) **ou** limite no unit
(`SystemMaxUse=` no journal não cobre arquivo em disco). Alternativa simples: `logs/app.log` com
`copytruncate` no logrotate, já que o app escreve com `appendFileSync`.

**Impacto:** baixo no curto prazo (disco do VPS tem 41 G livres), alto no longo (um ano sem rotação
são centenas de MB e um `grep` lento na hora do incidente).

---

## DT-010 · Duas premissas do download em Node (FEAT-019) não validadas

**Status:** aberto — só se confirma com o app conectado ao WhatsApp.

A FEAT-019 baixa a mídia fora do Chromium, mas depende de dois fatos que **não
foram testados contra o WhatsApp real** (foram simulados com fakes):

| # | Premissa | Se falhar |
| :--- | :--- | :--- |
| 1 | `WPP.chat.getMessageById(id)` devolve `mediaData.directPath` **e** `mediaData.mediaKey` nesses nomes | `metadadosNaPagina` devolve `null` e o fallback **nunca aciona** |
| 2 | `https://mmg.whatsapp.net<directPath>` aceita `GET` sem cabeçalho de autenticação | download retorna `http-4xx` e a cascata segue para o site |

**O que está garantido apesar delas:** a oferta nunca é perdida — falha em
qualquer etapa cai na cascata (site → plano B → placeholder), com motivo no log.

**Como validar:** com o app conectado, mandar uma oferta com foto e procurar no log:
```
🖼️ Foto baixada FORA do Chromium (… KB) — wa-js não processou a imagem.
```
Se aparecer `metadados-incompletos` ou `http-4xx`, a premissa correspondente é falsa
— e a correção é ajustar o nome do campo (1) ou adicionar o header de auth (2).

---

## DT-011 · Lojas com credencial vazia são descartadas em silêncio útil

**Status:** aberto — depende de obter as credenciais (não é código).

Verificado em 28/11/2026 no `.env` da VPS: as linhas existem, mas **sem valor**.

| Loja | Variável | Estado |
| :--- | :--- | :--- |
| Amazon | `AMAZON_TAG` | vazia (`len=0`) |
| Shopee | `SHOPEE_SUB_ID` | vazia (`len=0`) |
| Shein | `SHEIN_AFFILIATE_ID` | vazia (`len=0`) |
| TikTok Shop | `TIKTOKSHOP_AFFILIATE_ID` | vazia (`len=0`) |

**O comportamento está correto:** a loja fica INATIVA e a oferta é descartada antes de baixar
HTML/imagem (`⏳ [Amazon] ignorada — falta AMAZON_TAG no .env`). Nunca se publica link sem o
rastreio. O problema é de **configuração**, não de código.

**Por que vira débito de observabilidade:** o sintoma final (`Nenhum link de produto utilizavel`)
é o mesmo de "link sem provider", e isso já custou tempo de diagnóstico. A linha específica existe,
mas fica soterrada entre `Exposing`/`Emitting` do wppconnect.

**Como fechar:**
1. obter as credenciais nos programas de afiliados (tabela em `README.md` § *Onde pegar cada credencial*);
2. preencher `.env` e reiniciar — a loja liga sozinha, sem deploy;
3. conferir com `npm run status` (lista ATIVAS x FALTAM).

**Ideia de melhoria (opcional):** um resumo por ciclo — `1 oferta descartada: Amazon (sem AMAZON_TAG)` —
para o motivo aparecer mesmo com `journalctl` filtrado.

---

## DT-012 · Revalidação de preço só cobre o story, e só onde há API

**Status:** aberto — decisão de produto sobre alcance.

A FEAT-026 passou a revalidar o preço **antes de publicar o story**. Duas lacunas ficaram de propósito:

| # | Lacuna | Efeito |
| :--- | :--- | :--- |
| 1 | **Post e reel** não são revalidados | só o story tem o preço corrigido; o post do feed pode sair com preço da captura |
| 2 | A consulta depende de `precoPelaApiDaLoja(loja, chave)` | onde a loja não tem API de preço (ou a credencial está vazia — ver DT-011), cai em `preco-nao-verificado` e publica com o preço da arte |

**O que está garantido:** o fluxo nunca trava por causa disso (`fail-open`), e o motivo fica no log.

**Como medir antes de decidir:** contar quantos ciclos terminam com `preco-nao-verificado` no log.
Se for raro, a lacuna é aceitável. Se for frequente, vale estender a revalidação ao post
(que é permanente no perfil — o erro dói mais) ou resolver a credencial da loja.

**Correção, quando priorizada:** o `recompor.js` já sabe refazer a arte com preço novo; falta o
compositor do feed aceitar o mesmo caminho.

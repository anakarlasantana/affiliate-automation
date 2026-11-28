# Desenho -- FEAT-023 (Plano B: nao travar, nao so recuperar)

## O travamento, medido

```
17:06  [wa] create pendurado ha 420s · ultimo estado=isLogged (ha 416s)
       Auto close remain: 1390s -> 1380s -> 1370s     <- pagina VIVA
```

Duas leituras que mudaram o desenho:

| Evidencia | Conclusao |
| :--- | :--- |
| `Auto close` decrementa normalmente | o Chromium responde; nao e CPU/memoria/pagina morta |
| estado fica em `isLogged` e nunca vira `inChat` | o handshake do WhatsApp Web nao completa |
| 12/18 execucoes conectam em ~17 s | o codigo esta certo; e falha externa intermitente |

## Fluxo (Plano B)

```
criarClienteWhatsApp(chave)              Chromium abre com --remote-debugging-port=9223
  └─ vigia de estado (30 s)
       └─ detectarTravamento({estado, desde, agora, limiteSeg: WPP_TRAVAMENTO_SEG})
            └─ travado?
                 ├─ 1. obterPagina() via CDP -> recarregarPagina()  <- reabre o WebSocket, sessao intacta
                 ├─ 2. limparCacheDoPerfil()                      <- cuida do JS antigo em cache
                 ├─ 3. reconectar (o retry do create, mesma sessao)
                 └─ 4. precisa-qr -> exit(1) -> systemd religa
```

O passo 1 precisa de acesso à página. O `create()` do wppconnect 2.4.7 não expõe a
`page` durante o próprio boot, então o Chromium passa a subir com
`--remote-debugging-port` (só em `127.0.0.1`) e o app se anexa por CDP
(`puppeteer-core.connect({ browserURL })`) para recarregar. Sem essa porta,
o único caminho seria matar o processo — exatamente o que o Plano B evita.

## Contrato

| Função | Forma |
| :--- | :--- |
| `detectarTravamento({ estado, desde, agora, limiteSeg })` | `{ travado, segundos, estado, limiteSeg }` |
| `planejarRecuperacao({ tentativa, limite })` | `{ acao, tentativa, motivo }` na ordem do plano |
| `paginaResponde(page)` | `boolean` (distingue reload de reconectar) |
| `recarregarPagina(page, { timeoutMs })` | `{ ok, motivo }` |
| `limparCacheDoPerfil(dirPerfil, { fs })` | `{ apagados, preservados, motivo }` |
| `PRESERVAR` / `CACHE_SEGURO` | listas explícitas (sessão vs. cache puro) |

## Decisoes e por ques

- **Reload primeiro:** é o que o "limpar cache + restart" faz, mas sem matar o processo e sem perder a
  sessão. Custa ~5 s contra ~180 s de um restart com sincronização.
- **Anexo por CDP e não por `browserWS`:** o wppconnect só aceita `browserWS` quando o browser é lançado
  por fora — o que exigiria gerenciar o Chromium nós mesmos. Passar `--remote-debugging-port` nos
  `puppeteerOptions` mantém um único browser, o mesmo que já roda, e ainda dá a página para recarregar.
- **Porta só em 127.0.0.1:** o CDP não tem autenticação; expô-lo seria deixar qualquer um controlar o
  WhatsApp. `WPP_CDP_PORT=0` desliga tudo e volta ao comportamento antigo.
- **90 s de limite:** conexão boa leva 17 s; 90 s dá 5x de margem sem parecer lento.
- **Ciclo de 30 s:** agir a cada 30 s evita recarregar repetidamente no mesmo travamento, e um único
  estado novo já rearma a contagem (`plano.ultimaEm` guarda o marco).
- **Cache depois do reload:** se o reload sozinho resolve, economiza a limpeza (que força baixar o JS de novo).
- **`paginaResponde` decide o caminho:** página viva -> reload; página morta -> reconectar direto.
- **`tokens/` nunca apagado:** QR é presencial; a sessão dura semanas.

## Riscos

| Risco | Mitigação |
| :--- | :--- |
| Reload não re-registrar o WebSocket | cai para limpar-cache e depois reconectar (3 tentativas) |
| Loop de restart | plano tem 4 passos e o último exige humano |
| Perder sessão ao limpar cache | só `Code Cache`/`Cache`; Cookies/IndexedDB preservados (provado 2x em 28/11) |
| `page.reload` indisponível em alguma versão | `recarregarPagina` devolve `sem-primitiva-reload` e o plano segue |
| CDP não subir (porta ocupada, flag ignorada) | `obterPagina` loga o motivo e devolve `null`; o plano segue para limpar cache |
| Dois apps no mesmo perfil disputando a porta | `adquirirTrava` (FEAT-010) já impede a segunda instância |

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
criarClienteWhatsApp(chave)
  └─ vigia de estado (5 s)
       └─ detectarTravamento({estado, desde, agora, limiteSeg:90})
            └─ travado?
                 ├─ 1. recarregarPagina(page)        <- reabre o WebSocket, sessao intacta
                 ├─ 2. limparCacheDoPerfil() + reload <- cuida do JS antigo em cache
                 ├─ 3. reconectar (novo cliente, mesma sessao)
                 └─ 4. precisa-qr -> exit(1) -> systemd religa
```

## Contrato

| Funcao | Forma |
| :--- | :--- |
| `detectarTravamento({ estado, desde, agora, limiteSeg })` | `{ travado, segundos }` |
| `planejarRecuperacao({ tentativa })` | `{ acao, motivo }` na ordem do plano |
| `paginaResponde(page, { timeoutMs })` | `boolean` (distingue reload de reconectar) |
| `recarregarPagina(page, { timeoutMs })` | `{ ok, motivo }` |
| `limparCacheDoPerfil({ perfil })` | `{ limpo, preservados, semPerfil }` |

## Decisoes e por ques

- **Reload primeiro:** e o que o "limpar cache + restart" faz, mas sem matar o processo e sem perder a
  sessao. Custa ~5 s contra ~180 s de um restart com sincronizacao.
- **90 s de limite:** conexao boa leva 17 s; 90 s da 5x de margem sem parecer lento.
- **Cache depois do reload:** se o reload sozinho resolve, economiza a limpeza (que forca baixar o JS de novo).
- **`paginaResponde` decide o caminho:** pagina viva -> reload; pagina morta -> reconectar direto.
- **`tokens/` nunca apagado:** QR e presencial; a sessao dura semanas.

## Riscos

| Risco | Mitigacao |
| :--- | :--- |
| Reload nao re-registrar o WebSocket | cai para limpar-cache e depois reconectar (3 tentativas) |
| Loop de restart | plano tem 4 passos e o ultimo exige humano |
| Perder sessao ao limpar cache | so `Code Cache`/`Cache`; Cookies/IndexedDB preservados (provado 2x em 28/11) |
| `page.reload` indisponivel em alguma versao | `recarregarPagina` devolve `sem-primitiva-reload` e o plano segue |

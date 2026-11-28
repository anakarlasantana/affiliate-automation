---
id: FEAT-023
titulo: Resiliencia da conexao do WhatsApp
persona: operadora
prioridade: ALTA
origem: "28/11: create() travou 420s em isLogged enquanto o Auto close decrementava normalmente (pagina viva). 12/18 execucoes conectaram em ~17s, entao nao e bug de codigo: o handshake do WhatsApp Web nao completa. WPP_TENTATIVAS=1 deixou a producao parada ate intervencao manual. A 1a versao (limpar cache + exit) so curava o sintoma: foi refeita como Plano B (recarregar a pagina via CDP, processo vivo)."
estado: em-revisao
---

## História

Como operadora, quero que o app **destrave a conexão sozinho, sem reiniciar o processo** — recarregando a
página que ficou presa em `isLogged` — para a produção voltar em segundos e a sessão nunca ser perdida.

## Regras de negócio

- **Recarregar antes de reiniciar.** O travamento medido tem a página VIVA (`Auto close` decrementando):
  recarregar reabre o WebSocket e resolve o caso sem matar o processo.
- **Nunca apagar `tokens/` automaticamente.** QR é decisão humana — a sessão é o ativo mais caro.
- **Limpar cache só como segunda tentativa:** resolve o caso em que o JS antigo em cache impede a
  transição (aconteceu 2x em 28/11), mas custa mais que o reload.
- **Ordem de custo crescente:** reload -> limpar cache -> reconectar -> precisa QR.
- **Anexar via CDP, não via reinício.** O Chromium do wppconnect abre com `--remote-debugging-port`
  (`WPP_CDP_PORT`, só em `127.0.0.1`) para o app conseguir recarregar a página de fora do `create()`.
  Sem essa porta o travamento voltaria a exigir `exit(1)`.
- **Sair com código != 0** é o último recurso: sob systemd, `Restart=always` religa em 30 s.
- `WPP_TENTATIVAS=1` é valor de teste; produção usa 3.

## Critérios de aceite

- **CA-1** -- When o `create()` ficar no mesmo estado por mais de `WPP_TRAVAMENTO_SEG` (90 s por padrão),
  o sistema shall detectar o travamento e registrar o estado e o tempo (a página viva continua respondendo).
  prova: `unit:test/resiliencia.test.js`
- **CA-2** -- When houver travamento, o sistema shall tentar **recarregar a página** primeiro, sem matar o
  processo e sem tocar em `tokens/`.
  prova: `unit:test/resiliencia.test.js`
- **CA-3** -- A ordem das tentativas shall ser `reload-pagina` -> `limpar-cache` -> `reconectar` ->
  `precisa-qr`, e a limpeza de cache shall preservar `Cookies`/`Local Storage`/`IndexedDB`.
  prova: `unit:test/resiliencia.test.js`
- **CA-4** -- O `.env.example` shall documentar `WPP_TENTATIVAS=3`, `WPP_TRAVAMENTO_SEG=90` e `WPP_CDP_PORT`.
  prova: `unit:test/resiliencia.test.js`

## Não-objetivos

- Não apaga `tokens/` automaticamente nem tenta QR sozinho.
- Não muda a lógica de download de mídia (FEAT-017/019).
- Não substitui o systemd: quem religa continua sendo o supervisor.

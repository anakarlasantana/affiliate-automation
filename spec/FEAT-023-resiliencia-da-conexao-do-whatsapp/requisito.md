---
id: FEAT-023
titulo: Resiliencia da conexao do WhatsApp
persona: operadora
prioridade: ALTA
origem: "28/11: create() travou 420s em isLogged enquanto o Auto close decrementava normalmente (pagina viva). 12/18 execucoes conectaram em ~17s, entao nao e bug de codigo: o handshake do WhatsApp Web nao completa. WPP_TENTATIVAS=1 deixou a producao parada ate intervencao manual."
estado: em-revisao
---

## Historia

Como operadora, quero que o app **destrave a conexao sozinho, sem reiniciar o processo** -- recarregando a
pagina que ficou presa em `isLogged` -- para a producao voltar em segundos e a sessao nunca ser perdida.

## Regras de negocio

- **Recarregar antes de reiniciar.** O travamento medido tem a pagina VIVA (`Auto close` decrementando):
  recarregar reabre o WebSocket e resolve o caso sem matar o processo.
- **Nunca apagar `tokens/` automaticamente.** QR e decisao humana -- a sessao e o ativo mais caro.
- **Limpar cache so como segunda tentativa:** resolve o caso em que o JS antigo em cache impede a
  transicao (aconteceu 2x em 28/11), mas custa mais que o reload.
- **Ordem de custo crescente:** reload -> limpar cache -> reconectar -> precisa QR.
- **Sair com codigo != 0** e o ultimo recurso: sob systemd, `Restart=always` religa em 30 s.
- `WPP_TENTATIVAS=1` e valor de teste; producao usa 3.

## Criterios de aceite

- **CA-1** -- When o `create()` ficar no mesmo estado por mais de 90 s, o sistema shall detectar o travamento
  e registrar o estado e o tempo (a pagina viva continua respondendo).
  prova: `unit:test/resiliencia.test.js`
- **CA-2** -- When houver travamento, o sistema shall tentar **recarregar a pagina** primeiro, sem matar o
  processo e sem tocar em `tokens/`.
  prova: `unit:test/resiliencia.test.js`
- **CA-3** -- A ordem das tentativas shall ser `reload-pagina` -> `limpar-cache` -> `reconectar` ->
  `precisa-qr`, e a limpeza de cache shall preservar `Cookies`/`Local Storage`/`IndexedDB`.
  prova: `unit:test/resiliencia.test.js`
- **CA-4** -- O `.env.example` shall documentar `WPP_TENTATIVAS=3` e `WPP_TRAVAMENTO_SEG=90`.
  prova: `unit:test/resiliencia.test.js`

## Nao-objetivos

- Nao apaga `tokens/` automaticamente nem tenta QR sozinho.
- Nao muda a logica de download de midia (FEAT-017/019).
- Nao substitui o systemd: quem religa continua sendo o supervisor.

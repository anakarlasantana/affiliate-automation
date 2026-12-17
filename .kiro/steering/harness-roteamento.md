<!-- harness:umbrella:start -->
# Harness — guarda-chuva (harness-roteamento)

> Se existe `.harness/` neste projeto, **todo pedido roda pelo harness**:
> execute o comando `ai …` correspondente e responda com a **saída real**
> (nunca de memória). O harness aplica o contexto enxuto (mapa direcional,
> grafo, lições), o modelo por etapa e as travas de qualidade.

## Antes de ler arquivo ou responder

1. `ai ops knowledge show "<termo>"` — mapa direcional do fluxo (0 crédito).
2. `graphify query "<pergunta>"` — subgrafo focado, só se o mapa não bastar.
3. `ai ops alloc` — qual agente/modelo cada etapa usa.

## Pedido → comando

| Pedido | Comando |
| :--- | :--- |
| entender/validar uma demanda | `ai ops demand briefing <ID>` e `ai ops demand validate <ID>` |
| abrir spec | `ai spec new <ID> "<título>"`, depois `ai spec review <ID>` |
| plano da HU | `ai plan create <ID>`, depois `ai plan verify <ID>` |
| implementar | `ai build code <T-id> "<instrução>" --spec <ID>` |
| revisar/simplificar/entregar | `ai build review|simplify|ship <T-id>` |
| bug | `ai build debug <T-id> "<bug>"` |
| pronto? | `ai verify ready`; jornada `ai verify e2e` |
| custo | `ai ops cost` (`--kiro` mede o real) |
| erro repetido | `ai ops lessons capture …` (vira check, não aviso em prosa) |

## Regras que não se negociam

- **Aprovar spec/plano é humano** (terminal). O agente nunca aprova.
- **Nunca edite** `AGENTS.md`, `.kiro/steering/**`, `.clinerules/**` nem
  `.harness/context.json` para fazer um gate passar. Regra que o agente edita não é regra.
- Critério só conta com **artefato** (saída de comando, `arquivo:linha`, screenshot). Sem artefato: `nao_verificado`.
- Não faça commit nem push sem pedido explícito.

<!-- harness:umbrella:end -->

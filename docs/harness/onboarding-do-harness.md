# Onboarding do harness neste repositório (espelho)

Fonte: `ai-harness/docs/como-configurar-um-repositorio.md` e
`ai-harness/docs/hooks-de-sessao.md`. Este arquivo é o recorte do que **este**
repositório precisa para o harness funcionar 100%.

## O que já está configurado aqui

| Peça | Onde |
| :--- | :--- |
| contrato do alvo | `.harness/context.json` (`lintCommand`, `testCommand`, `verification`, `umbrella`, **`mcpServers`+`mcpTools`**) |
| provider do modelo | `.env` → `HARNESS_PROVIDER=auto`, `HARNESS_BASE_URL`, `HARNESS_API_KEY`, `HARNESS_MODEL` |
| regra (guarda-chuva) | `.clinerules/harness-roteamento.md`, `.kiro/steering/`, `.cursor/rules/`, `CLAUDE.md`, `.github/copilot-instructions.md` (gerados por `ai ops umbrella sync --emit`) |
| **hooks de sessão** | `.harness/hook.mjs` + `.clinerules/hooks/{TaskStart,UserPromptSubmit,TaskComplete}` (Cline), `.kiro/hooks/harness-sessao.{json,sh}` (Kiro), `.claude/settings.json` (Claude) |

## Checklist (quando algo falhar)

1. `ai ops doctor` → `Provider: openai (auto)` + modelo (não pode cair em `kiro`).
2. `ai ops umbrella check` → `ok` (avisos de `cursor`/`copilot` são normais: sem hook).
3. `ai build code <T> "…" --spec <ID> --dry-run` → `mcpServers=1 mcpTools=N`.
4. `ai build code <T> "…" --spec <ID>` → `toolCalls ≥ 1`.
5. `ai verify ready` → `npm run verify` (check + test).
6. Dashboard: `curl http://127.0.0.1:3000/api/events` cresce a cada `ai ops hook …`.

## Hooks de sessão (o chat aciona o harness)

Cada provedor tem o seu formato de hook; todos chamam `.harness/hook.mjs`, que
repassa para `ai ops hook <evento>` (0 crédito):

- **Cline CLI**: `.clinerules/hooks/TaskStart` (início), `UserPromptSubmit` (mensagem), `TaskComplete` (fim) — o nome do arquivo é o evento.
- **Kiro**: `.kiro/hooks/harness-sessao.json` (`SessionStart`, `UserPromptSubmit`, `Stop`) + `harness-sessao.sh`.
- **Claude Code**: `.claude/settings.json` → `hooks.{SessionStart,UserPromptSubmit,Stop}` (mesclado, não sobrescreve hooks existentes).
- **Cursor / Copilot**: não têm hook de sessão — só a regra.

O `ai ops hook` só age se existir `.harness/` no cwd; sem isso sai 0 e não
escreve nada. Ele grava um evento em `.harness/logs/events.jsonl`
(`squad=chat`), garante o dashboard em `session_start` e imprime contexto curto.

Regerar depois de mexer em `umbrella.providers`:

```bash
ai ops umbrella sync --emit
ai ops umbrella check
```

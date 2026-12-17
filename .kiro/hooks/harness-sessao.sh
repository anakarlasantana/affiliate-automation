#!/usr/bin/env bash
# .kiro/hooks/harness-sessao.sh — hook de sessão do Kiro (gerado por `ai ops umbrella sync`).
# Chama o adaptador canônico com o evento normalizado; best-effort (sai 0 sempre).
set -uo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$RAIZ" || exit 0
exec node ".harness/hook.mjs" session_start < /dev/null 2>/dev/null || true

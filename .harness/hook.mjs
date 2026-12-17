#!/usr/bin/env node
// .harness/hook.mjs — adaptador único dos hooks de sessão (gerado por `ai ops umbrella sync`).
//
// POR QUE existe: cada provedor de chat tem um formato de hook diferente
// (Cline = arquivo-script em .clinerules/hooks/, Kiro = JSON em .kiro/hooks/,
// Claude = settings.json). TODOS chamam este script, que repassa o payload
// do stdin para `ai ops hook <evento>`. O harness normaliza e age (0 crédito).
//
// Best-effort: qualquer erro sai 0 — hook nunca quebra a sessão do chat.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, "..");
const evento = process.argv[2] || "";
let payload = "";
try { payload = readFileSync(0, "utf8"); } catch { /* stdin vazio */ }

const cli = process.env.AI_BIN || "ai";
const r = spawnSync(cli, ["ops", "hook", evento, "--cwd", raiz], {
  input: payload,
  encoding: "utf8",
  cwd: raiz,
  timeout: 15000,
});
if (r.stdout) process.stdout.write(r.stdout);
process.exit(0);

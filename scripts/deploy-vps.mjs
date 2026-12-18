#!/usr/bin/env node
/**
 * deploy-vps.mjs — atualiza a aplicação na VPS (FEAT-015).
 *
 *   node scripts/deploy-vps.mjs --host 147.15.55.124 --dry-run
 *   node scripts/deploy-vps.mjs --host 147.15.55.124 --dns garimpa-ai.duckdns.org --apply
 *   node scripts/deploy-vps.mjs --host 147.15.55.124 --rollback --backup <arquivo> --apply
 *
 * Regras que este script garante (e que o README não cobria):
 *  - `data/`, `tokens/`, `.env` e `logs/` NUNCA vão no rsync — no update, o banco
 *    de produção tem o dedup dos envios; sobrescrever faz o app reenviar tudo;
 *  - o `.env` é MERGE: lista as chaves que faltam em vez de copiar o exemplo por
 *    cima (o que apagaria as credenciais);
 *  - backup datado do banco + cópia do código em `.prev` antes de mexer;
 *  - nada sobe sem ffmpeg, Caddy, `npm ci` e `better-sqlite3` validados.
 *
 * Sem `--apply` nada é executado: imprime o plano.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import {
  argsSsh,
  blocoParaColar,
  chavesFaltantes,
  exclusoesRsync,
  hostDeMidia,
  normalizarPorta,
  passosRollback,
  sshDeRsync,
  validarAssets,
} from '../src/deploy.js';

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2);

const pegar = (nome, padrao = '') => {
  const pos = args.indexOf(`--${nome}`);
  return pos >= 0 ? args[pos + 1] : padrao;
};

const host = pegar('host');
const dns = pegar('dns');
const chave = pegar(
  'key',
  path.join(process.env.HOME || '', 'Downloads/ssh-key-2026-09-21.key'),
);
const usuario = pegar('user', 'ubuntu');
const porta = normalizarPorta(pegar('porta', '22'));
const alvo = pegar('alvo', '/opt/affiliate-automation');
const prev = `${alvo}.prev`;
const aplicar = args.includes('--apply');
const rollback = args.includes('--rollback');
const restaurarBanco = !args.includes('--so-codigo');

const log = (msg) => console.log(msg);
const passo = (n, msg) => console.log(`\n[${n}] ${msg}`);

function ssh(comando, { silencioso = false } = {}) {
  if (!aplicar) {
    log(`    ssh ${comando.slice(0, 130)}${comando.length > 130 ? '…' : ''}`);
    return '';
  }
  try {
    const saida = execFileSync(
      'ssh',
      // argsSsh: -o ConnectTimeout (não pendura minutos na porta fechada) e
      // `-p <porta>` quando a VPS usa SSH fora da 22 (--porta).
      [...argsSsh({ chave, usuario, host, porta }), comando],
      // ARMADILHA: com stdio 'inherit' o execFileSync devolve null e NÃO captura
      // stderr (o erro do ssh virava stack do Node, sem a dica). Por isso o stderr
      // vem por pipe SEMPRE; o stdout só é capturado no modo silencioso. O que o
      // usuário precisa ver (stdout do comando remoto) é ecoado na mão.
      {
        encoding: 'utf8',
        stdio: silencioso ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'],
      },
    );
    if (!silencioso && saida) process.stdout.write(saida);
    return silencioso ? saida ?? '' : '';
  } catch (erro) {
    const stderr = String(erro?.stderr || '');
    if (stderr && !silencioso) process.stderr.write(stderr);
    const txt = `${stderr} ${erro?.message || ''}`;
    if (/timed out|Connection timed out|Operation timed out/i.test(txt)) {
      console.error(`⛔ SSH sem resposta em ${host}:${porta} (timeout).`);
      console.error('   Causa típica: porta SSH bloqueada. Libere TCP ' + porta +
        ' na Security List do OCI e no iptables do host');
      console.error('   (`sudo iptables -I INPUT 5 -p tcp --dport ' + porta + ' -j ACCEPT`).');
      console.error('   Se a VPS usa outra porta: `--porta <n>` (ex.: --porta 2222).');
      process.exit(4);
    }
    throw erro;
  }
}

if (!host) {
  console.error(
    'uso: node scripts/deploy-vps.mjs --host <ip> [--dns <nome>] [--porta <ssh>] [--apply|--dry-run] [--rollback]',
  );
  process.exit(1);
}
if (!fs.existsSync(chave)) {
  console.error(`⛔ chave SSH não encontrada: ${chave}`);
  process.exit(1);
}

const assets = validarAssets(RAIZ);
if (!assets.ok) {
  console.error(`⛔ assets do template faltando: ${assets.faltando.join(', ')}`);
  process.exit(1);
}

const midia = hostDeMidia({ host, dns });

log('════════════════════════════════════════════════════════════');
log(`  DEPLOY ${aplicar ? 'REAL' : 'SIMULADO (--dry-run)'} · ${host} · ${alvo}`);
log(`  mídia pública: ${midia.baseUrl}`);
log('════════════════════════════════════════════════════════════');

if (rollback) {
  const backup = pegar('backup', '');
  passo(1, 'ROLLBACK');
  for (const comando of passosRollback({
    alvo,
    prev,
    bancoBackup: backup || null,
    restaurarBanco: restaurarBanco && Boolean(backup),
  })) {
    log(`    sudo ${comando}`);
    ssh(`sudo -n ${comando}`);
  }
  log('\n✅ rollback concluído — confira: journalctl -u affiliate-automation -n 40');
  process.exit(0);
}
passo(0, 'ferramentas obrigatórias no servidor (rsync, ffmpeg, caddy)');
// O deploy USA rsync (backup e envio) — faltava validar justamente ele.
ssh(
  'command -v rsync >/dev/null || { echo "rsync AUSENTE"; exit 1; }; ' +
    'command -v ffmpeg >/dev/null || { echo "ffmpeg AUSENTE"; exit 1; }; ' +
    'command -v caddy >/dev/null || { echo "caddy AUSENTE"; exit 1; }; ' +
    'rsync --version | head -1; ffmpeg -version | head -1; caddy version',
);
log('    (instalar com: sudo apt install -y rsync ffmpeg caddy)');

passo(1, 'backup do banco + cópia do código atual');
const carimbo = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const backupBanco = `${alvo}/data/ofertas.db.bak.${carimbo}`;
// `--exclude node_modules`: a cópia do código para `.prev` não precisa das
// dependências instaladas (o `npm ci` refaz) e copiar node_modules com build
// nativo dá "directory has vanished" (rsync code 24) quando o app está no ar —
// foi o que travou o deploy em 18/12. Também exclui `logs/` e `data/` (o banco
// já tem backup próprio acima).
ssh(
  `sudo -n cp ${alvo}/data/ofertas.db ${backupBanco} && ` +
    `sudo -n rsync -a --exclude node_modules --exclude logs --exclude data ${alvo}/ ${prev}/ ` +
    `|| sudo -n test $? -eq 24; echo backup-ok`,
);
log(`    backup do banco: ${backupBanco}`);

passo(2, 'enviando código (sem data/, tokens/, .env, logs/)');
log(`    rsync -a ${exclusoesRsync().join(' ')} ./ ${usuario}@${host}:${alvo}/`);
if (aplicar) {
  execFileSync(
    'rsync',
    [
      '-a',
      // O destino é do usuário `affiliate` e o SSH é do `ubuntu`: sem subir o
      // rsync remoto com sudo, o envio morre em "Permission denied" no /opt.
      '--rsync-path',
      'sudo -n rsync',
      '-e',
      sshDeRsync({ chave, porta }),
      ...exclusoesRsync(),
      './',
      `${usuario}@${host}:${alvo}/`,
    ],
    { cwd: RAIZ, stdio: 'inherit' },
  );
  ssh(`sudo -n chown -R affiliate:affiliate ${alvo}`);
}

passo(3, 'dependências e ferramentas (ffmpeg, Caddy, better-sqlite3)');
ssh(
  // PUPPETEER_SKIP_DOWNLOAD=1: o servidor usa o Chromium do sistema (CHROME_PATH),
  // não o browser que o puppeteer baixa do CDN do Chrome — baixar ali é
  // desnecessário e vira ponto de falha de rede no deploy.
  `cd ${alvo} && sudo -n -u affiliate env PUPPETEER_SKIP_DOWNLOAD=1 npm ci && ` +
    `sudo -n -u affiliate node -e "require('better-sqlite3')" && ` +
    `ffmpeg -version | head -1 && caddy version`,
);

passo(4, 'variáveis: só aponta o que falta (não sobrescreve o .env)');
let faltam = [];
if (aplicar) {
  // Leitura do .env do servidor tem de ser CONFIÁVEL: se vier vazia, o diff
  // mentiria (foi o bug de 27/11 — reportou 2 chaves quando faltavam 24).
  const envServidor = ssh(`sudo -n cat ${alvo}/.env`, { silencioso: true });
  if (!String(envServidor || '').trim()) {
    console.error(
      '⛔ não consegui ler o .env do servidor — abortando ANTES de mexer em qualquer coisa',
    );
    process.exit(3);
  }
  const envExemplo = fs.readFileSync(path.join(RAIZ, '.env.example'), 'utf8');
  faltam = chavesFaltantes(envServidor, envExemplo);
  if (faltam.length) {
    log(`    ⚠️  ${faltam.length} chave(s) faltando no .env do servidor:`);
    log(blocoParaColar(faltam).replace(/^/gm, '    '));
    log('    preencha o .env da VPS e rode de novo — o deploy NÃO copia o .env');
    // As chaves de mídia/Instagram são obrigatórias: sem elas o app sobe e não
    // publica. Parar aqui evita "deploy verde" com configuração incompleta.
    const obrigatorias = faltam.filter((c) =>
      /^(PUBLIC_BASE_URL|GO_BASE_URL|IG_USER_ID|IG_ACCESS_TOKEN|CHROME_PATH)$/.test(c),
    );
    if (obrigatorias.length) {
      console.error(`⛔ faltam chaves obrigatórias: ${obrigatorias.join(', ')}`);
      process.exit(2);
    }
  } else {
    log('    ✅ nenhuma chave faltando');
  }
} else {
  log('    (no --apply: compara .env do servidor com .env.example e lista o que falta)');
}

passo(5, 'Caddyfile com o host de mídia');
ssh(
  `sudo -n sed "s/SEU_HOST_AQUI/${midia.hostname}/" ${alvo}/deploy/Caddyfile > /tmp/Caddyfile && ` +
    `sudo -n cp /tmp/Caddyfile /etc/caddy/Caddyfile && sudo -n systemctl reload caddy`,
);

passo(6, 'verificação antes de religar');
ssh(`cd ${alvo} && sudo -n -u affiliate npm run verify`);

passo(7, 'religando o serviço');
ssh(
  `sudo -n systemctl daemon-reload && sudo -n systemctl restart affiliate-automation && ` +
    `sleep 5 && systemctl is-active affiliate-automation`,
);

passo(8, 'validação de fora');
log(`    curl -sI ${midia.baseUrl}/health`);
if (aplicar) {
  try {
    const saida = execFileSync(
      'curl',
      ['-sI', '-m', '15', `${midia.baseUrl}/health`],
      { encoding: 'utf8' },
    );
    log(`    ${saida.split(/\r?\n/)[0]}`);
  } catch (erro) {
    log(`    ⚠️  /health não respondeu: ${erro.message}`);
    log('    portas 80/443 abertas na Security List do OCI? caddy ativo?');
  }
}

log('\n────────────────────────────────────────────────────────────');
log(aplicar ? '✅ deploy concluído' : '🧪 simulação: rode com --apply para executar');
log('   acompanhar: sudo journalctl -u affiliate-automation -f');
log(`   PUBLIC_BASE_URL=${midia.baseUrl}  ·  GO_BASE_URL=${midia.baseUrl}`);

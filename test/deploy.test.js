/**
 * deploy.test.js — regras do deploy (FEAT-015).
 *
 * O que se prova aqui são as decisões que já causaram estrago: não sobrescrever
 * `data/`/`.env` no rsync, apontar as variáveis que faltam em vez de copiar o
 * exemplo por cima, validar os assets e saber voltar atrás.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  ASSETS_OBRIGATORIOS,
  EXCLUSOES,
  argsSsh,
  blocoParaColar,
  chavesDoEnv,
  chavesFaltantes,
  exclusoesRsync,
  hostDeMidia,
  normalizarPorta,
  passosRollback,
  sshDeRsync,
  validarAssets,
} from '../src/deploy.js';

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

/* ================= CA-1: o update não sobrescreve produção ================= */

test('CA-1: rsync nunca envia data/, tokens/ nem .env', () => {
  const args = exclusoesRsync();
  for (const proibido of ['data', 'tokens', '.env', 'logs', 'node_modules']) {
    assert.ok(EXCLUSOES.includes(proibido), `${proibido} deve estar excluído`);
    assert.ok(args.includes(proibido), `${proibido} precisa virar --exclude`);
  }
  // pares --exclude <item>
  assert.equal(args.length, EXCLUSOES.length * 2);
  assert.equal(args.filter((a) => a === '--exclude').length, EXCLUSOES.length);
});

/* ================= CA-2: .env é merge, não cópia ================= */

test('CA-2: aponta as chaves que faltam sem tocar nas existentes', () => {
  const servidor = 'SHOPEE_APP_ID=abc\nMEU_GRUPO_WHATSAPP=120@g.us\n';
  const exemplo =
    'SHOPEE_APP_ID=\nMEU_GRUPO_WHATSAPP=\nGO_DESTINO=\nMAX_POSTS_DIA=\n# comentario\n';

  assert.deepEqual(chavesFaltantes(servidor, exemplo), [
    'GO_DESTINO',
    'MAX_POSTS_DIA',
  ]);

  const bloco = blocoParaColar(['GO_DESTINO', 'MAX_POSTS_DIA']);
  assert.match(bloco, /#GO_DESTINO=/);
  assert.doesNotMatch(bloco, /SHOPEE_APP_ID/, 'não mexe no que já existe');
});

test('CA-2: chavesDoEnv ignora comentários e linhas vazias', () => {
  assert.deepEqual(chavesDoEnv('#A=1\n\nB=2\n  C=3\nD=\n'), ['B', 'C', 'D']);
});

/* ================= CA-5: assets do template ================= */

test('CA-5: os quatro assets existem no repositório', () => {
  const r = validarAssets(RAIZ);
  assert.equal(r.ok, true, `faltando: ${r.faltando.join(', ')}`);
  assert.equal(ASSETS_OBRIGATORIOS.length, 4);
});

test('CA-5: reprova quando falta asset', () => {
  const vazio = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-assets-'));
  try {
    const r = validarAssets(vazio);
    assert.equal(r.ok, false);
    assert.equal(r.faltando.length, 4);
  } finally {
    fs.rmSync(vazio, { recursive: true, force: true });
  }
});

/* ================= CA-8: host de mídia estável ================= */

test('CA-8: sem DNS, deriva o sslip.io do IP (sem conta)', () => {
  assert.deepEqual(hostDeMidia({ host: '147.15.55.124' }), {
    hostname: '147-15-55-124.sslip.io',
    baseUrl: 'https://147-15-55-124.sslip.io',
  });
});

test('CA-8: com DuckDNS usa o nome informado', () => {
  assert.equal(
    hostDeMidia({ host: '147.15.55.124', dns: 'garimpa-ai.duckdns.org' }).baseUrl,
    'https://garimpa-ai.duckdns.org',
  );
  assert.equal(
    hostDeMidia({ dns: 'https://garimpa-ai.duckdns.org/' }).hostname,
    'garimpa-ai.duckdns.org',
  );
});

test('CA-8: sem IP e sem DNS, reprova em vez de inventar', () => {
  assert.throws(() => hostDeMidia({}), /host inválido/);
});

/* ================= CA-10: rollback ================= */

test('CA-10: rollback para o serviço, volta código e banco, e sobe', () => {
  const passos = passosRollback({
    alvo: '/opt/affiliate-automation',
    prev: '/opt/affiliate-automation.prev',
    bancoBackup: '/opt/backups/ofertas-2026-11-27.db',
  });

  assert.equal(passos[0], 'systemctl stop affiliate-automation');
  assert.match(passos[1], /rsync -a --delete \/opt\/affiliate-automation\.prev\//);
  assert.ok(passos.some((p) => p.includes('cp /opt/backups/ofertas-2026-11-27.db')));
  assert.ok(passos.some((p) => p.includes('ofertas.db-wal')), 'limpa o WAL');
  assert.equal(passos.at(-1), 'systemctl start affiliate-automation');
});

test('CA-10: rollback só do código quando pedido', () => {
  const passos = passosRollback({
    alvo: '/opt/app',
    prev: '/opt/app.prev',
    bancoBackup: '/opt/b.db',
    restaurarBanco: false,
  });
  assert.equal(passos.some((p) => p.startsWith('cp ')), false);
});

/* ===== prova dos passos do script, do unit e do Caddyfile ===== */

const ler = (relativo) => fs.readFileSync(path.join(RAIZ, relativo), 'utf8');

test('CA-3: o backup acontece ANTES de enviar o código', () => {
  const script = ler('scripts/deploy-vps.mjs');
  const backup = script.indexOf('ofertas.db.bak');
  const envio = script.indexOf('passo(2,');
  assert.ok(backup > 0, 'script precisa gerar backup do banco');
  assert.ok(backup < envio, 'backup tem de vir antes do rsync de envio');
  assert.match(script, /rsync -a \$\{alvo\}\/ \$\{prev\}\/|\$\{alvo\}\/ \$\{prev\}/);
});

test('CA-4: o deploy valida ffmpeg, caddy e better-sqlite3', () => {
  const script = ler('scripts/deploy-vps.mjs');
  assert.match(script, /ffmpeg -version/);
  assert.match(script, /caddy version/);
  assert.match(script, /require\('better-sqlite3'\)/);
});

test('CA-6: npm ci e verify vêm antes de religar o serviço', () => {
  const script = ler('scripts/deploy-vps.mjs');
  const verify = script.indexOf('npm run verify');
  const restart = script.indexOf('systemctl restart affiliate-automation');
  assert.ok(script.includes('npm ci'), 'precisa reinstalar dependências');
  assert.ok(verify > 0 && restart > 0);
  assert.ok(verify < restart, 'verificar antes de religar');
});

test('CA-7: o unit mantém Restart=always e KillMode=control-group', () => {
  const unit = ler('deploy/affiliate-automation.service');
  assert.match(unit, /^Restart=always$/m);
  assert.match(unit, /^KillMode=control-group$/m);
  assert.match(unit, /^User=affiliate$/m);
});

test('CA-9: o Caddyfile encaminha para o loopback, sem expor o app', () => {
  const caddy = ler('deploy/Caddyfile');
  assert.match(caddy, /reverse_proxy 127\.0\.0\.1:3000/);
  assert.match(caddy, /SEU_HOST_AQUI/);
  assert.doesNotMatch(caddy, /:80\s|:443\s/, 'portas vêm do hostname, não fixas');
});

/* ===== regressão: o diff do .env não pode mentir ===== */

test('CA-2: chave COMENTADA no exemplo conta como faltante', () => {
  // Bug de 27/11: o bloco do Instagram estava todo `#CHAVE=` no .env.example e
  // o diff reportou 2 chaves quando faltavam 24.
  const servidor = 'SHOPEE_APP_ID=abc\n';
  const exemplo = 'SHOPEE_APP_ID=\n#IG_USER_ID=\n#PUBLIC_BASE_URL=https://x\n';

  assert.deepEqual(chavesFaltantes(servidor, exemplo), [
    'IG_USER_ID',
    'PUBLIC_BASE_URL',
  ]);
});

test('CA-2: comentário no .env REAL não vale como configuração', () => {
  assert.deepEqual(chavesDoEnv('#IG_USER_ID=\nSHOPEE_APP_ID=x\n'), ['SHOPEE_APP_ID']);
});

test('CA-2: chave repetida no exemplo aparece uma vez só', () => {
  const exemplo = 'MAX_REELS_DIA=1\n#MAX_REELS_DIA=1\n';
  assert.deepEqual(chavesFaltantes('', exemplo), ['MAX_REELS_DIA']);
});

test('CA-2: o .env.example do repositório cobre as chaves obrigatórias', () => {
  const exemplo = fs.readFileSync(path.join(RAIZ, '.env.example'), 'utf8');
  const chaves = chavesDoEnv(exemplo, { aceitarComentadas: true });
  for (const obrigatoria of [
    'PUBLIC_BASE_URL',
    'GO_BASE_URL',
    'IG_USER_ID',
    'IG_ACCESS_TOKEN',
    'CHROME_PATH',
  ]) {
    assert.ok(chaves.includes(obrigatoria), `exemplo precisa documentar ${obrigatoria}`);
  }
});

/* ================= FEAT-030: SSH em porta customizada + timeout ================= */

test('FEAT-030: normalizarPorta aceita 1-65535 e cai em 22 quando invalida', () => {
  assert.equal(normalizarPorta('2222'), 2222);
  assert.equal(normalizarPorta(22), 22);
  assert.equal(normalizarPorta('abc'), 22);
  assert.equal(normalizarPorta(''), 22);
  assert.equal(normalizarPorta('70000'), 22, 'acima do maximo volta ao padrao');
  assert.equal(normalizarPorta('0'), 22);
});

test('FEAT-030: argsSsh sempre tem ConnectTimeout e so usa -p fora da 22', () => {
  const base = { chave: '/k', usuario: 'ubuntu', host: '1.2.3.4' };
  const a22 = argsSsh(base);
  assert.ok(a22.includes('ConnectTimeout=15'), 'timeout evita o ssh pendurado');
  assert.ok(!a22.includes('-p'), 'porta 22 (padrao) nao precisa de -p');
  assert.equal(a22.at(-1), 'ubuntu@1.2.3.4');

  const a2222 = argsSsh({ ...base, porta: 2222 });
  assert.equal(a2222[a2222.indexOf('-p') + 1], '2222', '--porta vira -p');
  assert.equal(a2222.at(-1), 'ubuntu@1.2.3.4');
});

test('FEAT-030: sshDeRsync leva a porta e o timeout para o -e do rsync', () => {
  const padrao = sshDeRsync({ chave: '/k' });
  assert.match(padrao, /^ssh -i \/k /);
  assert.match(padrao, /ConnectTimeout=15/);
  assert.doesNotMatch(padrao, /-p 22/);

  const p2222 = sshDeRsync({ chave: '/k', porta: 2222 });
  assert.match(p2222, /-p 2222/);
});

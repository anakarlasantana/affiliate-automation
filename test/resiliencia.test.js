/**
 * resiliencia.test.js — destravar sem reiniciar (FEAT-023 · CA-1..CA-4, Plano B).
 *
 * Caso real: 28/11 o create() ficou 420s em `isLogged` com o `Auto close`
 * decrementando — página VIVA, handshake do WhatsApp Web incompleto. A primeira
 * ideia (limpar cache + exit) só curava; o Plano B recarrega a página primeiro.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  CACHE_SEGURO,
  PRESERVAR,
  detectarTravamento,
  limparCacheDoPerfil,
  paginaResponde,
  planejarRecuperacao,
  recarregarPagina,
} from '../src/whatsapp/resiliencia.js';

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

/* ============ CA-1: detecção do travamento ============ */

test('CA-1: 420s no mesmo estado é travamento (o caso real)', () => {
  const r = detectarTravamento({
    estado: 'isLogged',
    desde: 1000,
    agora: 1000 + 420_000,
    limiteSeg: 90,
  });
  assert.equal(r.travado, true);
  assert.equal(r.segundos, 420);
});

test('CA-1: 17s (conexão saudável) NÃO é travamento', () => {
  const r = detectarTravamento({
    estado: 'isLogged',
    desde: 0,
    agora: 17_000,
    limiteSeg: 90,
  });
  assert.equal(r.travado, false);
  assert.equal(r.segundos, 17, 'desde=0 é marco válido, não "sem marco"');
});

test('CA-1: exatamente no limite já conta como travado', () => {
  assert.equal(
    detectarTravamento({ estado: 'MAIN', desde: 0, agora: 90_000, limiteSeg: 90 }).travado,
    true,
  );
});

test('CA-1: sem estado ou sem marco não há travamento', () => {
  assert.equal(detectarTravamento({}).travado, false);
  assert.equal(detectarTravamento({ estado: 'MAIN', desde: null }).travado, false);
});

/* ============ CA-2: reload antes de reiniciar ============ */

test('CA-2: a primeira recuperação é recarregar a página', () => {
  assert.equal(planejarRecuperacao({ tentativa: 1 }).acao, 'reload-pagina');
});

test('CA-2: recarregar devolve ok quando a página recarrega', async () => {
  let chamou = 0;
  const page = {
    reload: async () => {
      chamou += 1;
    },
  };
  assert.deepEqual(await recarregarPagina(page), { ok: true, motivo: null });
  assert.equal(chamou, 1);
});

test('CA-2: sem primitiva de reload não quebra (o plano segue)', async () => {
  assert.deepEqual(await recarregarPagina({}), {
    ok: false,
    motivo: 'sem-primitiva-reload',
  });
});

test('CA-2: reload que lança devolve o motivo', async () => {
  const page = {
    reload: async () => {
      throw new Error('Target closed');
    },
  };
  const r = await recarregarPagina(page);
  assert.equal(r.ok, false);
  assert.match(r.motivo, /Target closed/);
});

/* ============ CA-3: ordem das tentativas e cache seguro ============ */

test('CA-3: a ordem e reload -> limpar-cache -> reconectar -> precisa-qr', () => {
  assert.deepEqual(
    [1, 2, 3, 4].map((t) => planejarRecuperacao({ tentativa: t }).acao),
    ['reload-pagina', 'limpar-cache', 'reconectar', 'precisa-qr'],
  );
});

test('CA-3: cache preserva Cookies / Local Storage / IndexedDB', () => {
  for (const p of ['Cookies', 'Local Storage', 'IndexedDB']) {
    assert.ok(PRESERVAR.includes(p), `${p} precisa estar em PRESERVAR`);
  }
  for (const c of CACHE_SEGURO) {
    assert.ok(
      !PRESERVAR.some((p) => c.includes(p)),
      `${c} nao pode estar em CACHE_SEGURO (guarda sessao)`,
    );
  }
});

test('CA-3: limparCacheDoPerfil apaga so caches e preserva a sessao', () => {
  const base = path.join(RAIZ, 'data', '.tmp-perfil-teste');
  fs.rmSync(base, { recursive: true, force: true });
  fs.mkdirSync(path.join(base, 'Cookies'), { recursive: true });
  fs.mkdirSync(path.join(base, 'Local Storage'), { recursive: true });
  fs.mkdirSync(path.join(base, 'Default', 'GPUCache'), { recursive: true });
  fs.writeFileSync(path.join(base, 'Default', 'GPUCache', 'x.bin'), 'cache');

  const r = limparCacheDoPerfil(base);

  assert.equal(fs.existsSync(path.join(base, 'Default', 'GPUCache')), false, 'cache apagado');
  assert.equal(fs.existsSync(path.join(base, 'Cookies')), true, 'Cookies preservados');
  assert.equal(fs.existsSync(path.join(base, 'Local Storage')), true, 'Local Storage preservado');
  assert.ok(r.apagados.length >= 1);
  assert.ok(r.preservados.some((p) => p.endsWith('Cookies')));

  fs.rmSync(base, { recursive: true, force: true });
});

/* ============ CA-4: documentacao no .env.example ============ */

test('CA-4: .env.example documenta WPP_TENTATIVAS, WPP_TRAVAMENTO_SEG e WPP_CDP_PORT', () => {
  const env = fs.readFileSync(path.join(RAIZ, '.env.example'), 'utf8');
  assert.match(env, /WPP_TENTATIVAS=3/);
  assert.match(env, /WPP_TRAVAMENTO_SEG=90/);
  assert.match(env, /WPP_CDP_PORT=9223/);
});

/* ============ CA-5 (FEAT-024): timeout unico para o protocolo CDP ============ */

test('CA-5: launch e anexo CDP usam o MESMO protocolTimeout', () => {
  const fonte = fs.readFileSync(path.join(RAIZ, 'src', 'app.js'), 'utf8');

  // Regressao de 28/11: o puppeteerOptions tinha 120000 e o pptr.connect()
  // do anexo CDP tinha 60_000. Como o downloadMedia roda na pagina obtida
  // pelo anexo, valia o MENOR: toda foto grande falhava na VPS com
  // "Runtime.callFunctionOn timed out".
  const literais = fonte.match(/protocolTimeout:\s*(\d[\d_]*)/g) || [];
  assert.deepEqual(
    literais,
    [],
    `protocolTimeout nao pode ser literal (divergiu antes): ${literais.join(', ')}. ` +
      'Use config.whatsapp.protocolTimeoutMs nos dois pontos.',
  );

  const usos = fonte.match(/protocolTimeout:\s*config\.whatsapp\.protocolTimeoutMs/g) || [];
  assert.ok(
    usos.length >= 2,
    `esperados 2 usos (launch + anexo CDP), encontrados ${usos.length}`,
  );
});

test('CA-5: config expoe protocolTimeoutMs com padrao de 120s', () => {
  const fonte = fs.readFileSync(path.join(RAIZ, 'src', 'config.js'), 'utf8');
  assert.match(
    fonte,
    /protocolTimeoutMs:\s*Math\.max\(\s*10_000,\s*parseInt\(process\.env\.WPP_PROTOCOL_TIMEOUT\s*\|\|\s*'120'/,
    'protocolTimeoutMs deve ter WPP_PROTOCOL_TIMEOUT com padrao 120 e piso de 10s',
  );
});

test('CA-5: .env.example documenta WPP_PROTOCOL_TIMEOUT', () => {
  const env = fs.readFileSync(path.join(RAIZ, '.env.example'), 'utf8');
  assert.match(env, /WPP_PROTOCOL_TIMEOUT=120/);
});

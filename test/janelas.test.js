/**
 * janelas.test.js — teto por faixa do dia (FEAT-026, CA-6..CA-8).
 *
 * O teto era um numero unico para as 24h: a madrugada recebia o mesmo volume de
 * 16h-20h, quando ha muito mais gente comprando. Aqui o teto depende da janela —
 * sem pausar o canal.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { tetoEfetivoDeStories } from '../src/publicacao/janelas.js';

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SILENCIO = [{ inicio: 0, fim: 7 }];

/* ===== CA-6: 100 no Instagram, sem teto no WhatsApp ===== */

test('CA-6: durante o dia o teto e MAX_STORIES_DIA (100)', () => {
  const r = tetoEfetivoDeStories({
    hora: 17,
    maxStoriesDia: 100,
    maxStoriesMadrugada: 5,
    horasSilencio: SILENCIO,
  });
  assert.equal(r.teto, 100);
  assert.equal(r.janela, 'dia');
  assert.equal(r.motivo, null);
});

test('CA-6: o teto de 100 vale em toda a faixa produtiva (7h-23h)', () => {
  for (const hora of [7, 9, 12, 16, 20, 22, 23]) {
    const r = tetoEfetivoDeStories({ hora, maxStoriesDia: 100, maxStoriesMadrugada: 5, horasSilencio: SILENCIO });
    assert.equal(r.teto, 100, `hora ${hora} deveria usar o teto do dia`);
  }
});

/* ===== CA-7: madrugada limita, NAO pausa ===== */

test('CA-7: na madrugada o teto cai para MAX_STORIES_MADRUGADA (5)', () => {
  for (const hora of [0, 3, 6]) {
    const r = tetoEfetivoDeStories({ hora, maxStoriesDia: 100, maxStoriesMadrugada: 5, horasSilencio: SILENCIO });
    assert.equal(r.teto, 5, `hora ${hora} deveria usar o teto da madrugada`);
    assert.equal(r.janela, 'madrugada');
  }
});

test('CA-7: a madrugada NAO pausa — o teto nunca e zero', () => {
  const r = tetoEfetivoDeStories({ hora: 3, maxStoriesDia: 100, maxStoriesMadrugada: 5, horasSilencio: SILENCIO });
  assert.ok(r.teto > 0, `madrugada precisa continuar publicando, veio teto=${r.teto}`);
});

test('CA-7: MAX_STORIES_MADRUGADA=0 desliga a restricao', () => {
  const r = tetoEfetivoDeStories({ hora: 3, maxStoriesDia: 100, maxStoriesMadrugada: 0, horasSilencio: SILENCIO });
  assert.equal(r.teto, 100, 'zero = sem restricao, vale o teto do dia');
});

test('CA-7: o teto da madrugada nunca passa o do dia', () => {
  const r = tetoEfetivoDeStories({ hora: 3, maxStoriesDia: 4, maxStoriesMadrugada: 50, horasSilencio: SILENCIO });
  assert.equal(r.teto, 4, 'usa o menor dos dois');
});

/* ===== CA-8: intervalo fixo (sem sorteio) ===== */

test('CA-8: o intervalo entre stories e fixo, sem variacao aleatoria', () => {
  const fonte = fs.readFileSync(path.join(RAIZ, 'src', 'publicacao', 'automatica.js'), 'utf8');
  // Nao pode haver Math.random na definicao do intervalo do story.
  const bloco = fonte.match(/const intervaloMs =[\s\S]{0,220}/);
  assert.ok(bloco, 'definicao de intervaloMs nao encontrada');
  assert.doesNotMatch(bloco[0], /Math\.random/, 'intervalo do story nao pode ser sorteado');
  assert.match(bloco[0], /intervaloStorySeg/, 'intervalo vem da config fixa');
});

/* ===== CA-9: documentacao ===== */

test('CA-9: o .env.example documenta as 5 variaveis da FEAT-026', () => {
  const env = fs.readFileSync(path.join(RAIZ, '.env.example'), 'utf8');
  for (const v of [
    'MAX_STORIES_MADRUGADA',
    'REVALIDAR_PRECO',
    'TOLERANCIA_RECOMPOR_PCT',
    'TOLERANCIA_DESCARTAR_PCT',
    'OFERTA_TTL_HORAS',
  ]) {
    assert.ok(env.includes(v), `.env.example deve documentar ${v}`);
  }
});

test('CA-9: o config le as 5 variaveis novas', () => {
  const fonte = fs.readFileSync(path.join(RAIZ, 'src', 'config.js'), 'utf8');
  for (const v of [
    'MAX_STORIES_MADRUGADA',
    'REVALIDAR_PRECO',
    'TOLERANCIA_RECOMPOR_PCT',
    'TOLERANCIA_DESCARTAR_PCT',
    'OFERTA_TTL_HORAS',
  ]) {
    assert.ok(fonte.includes(v), `config.js deve ler ${v}`);
  }
});

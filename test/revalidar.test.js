/**
 * revalidar.test.js — o preco do story ainda vale? (FEAT-026, CA-1..CA-5).
 *
 * Medido no acervo: espera mediana de 16,3h entre captura e publicacao, com o
 * preco congelado na foto. Publicar isso e entregar informacao errada — o story
 * ainda fica 24h no ar depois.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { decidirRevalidacao } from '../src/publicacao/revalidar.js';

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

/* ===== CA-3: variacao ate 2% e ruido ===== */

test('CA-3: variacao de 1% publica sem recompor', () => {
  const r = decidirRevalidacao({ precoAcervo: 100, precoAtual: 101 });
  assert.equal(r.acao, 'publicar');
  assert.ok(r.variacaoPct <= 2);
});

test('CA-3: preco identico publica sem recompor', () => {
  const r = decidirRevalidacao({ precoAcervo: 196, precoAtual: 196 });
  assert.equal(r.acao, 'publicar');
  assert.equal(r.variacaoPct, 0);
});

test('CA-3: exatamente 2% ainda publica (limite inclusivo)', () => {
  const r = decidirRevalidacao({ precoAcervo: 100, precoAtual: 102 });
  assert.equal(r.acao, 'publicar');
});

/* ===== CA-4: entre 2% e 30% recompoe ===== */

test('CA-4: variacao de 10% recompoe com o preco novo', () => {
  const r = decidirRevalidacao({ precoAcervo: 100, precoAtual: 110 });
  assert.equal(r.acao, 'recompor');
  assert.equal(r.motivo, null);
  assert.ok(r.variacaoPct > 2 && r.variacaoPct <= 30);
});

test('CA-4: preco caiu 20% tambem recompoe (oferta melhorou)', () => {
  const r = decidirRevalidacao({ precoAcervo: 100, precoAtual: 80 });
  assert.equal(r.acao, 'recompor');
});

test('CA-4: exatamente 30% ainda recompoe', () => {
  const r = decidirRevalidacao({ precoAcervo: 100, precoAtual: 130 });
  assert.equal(r.acao, 'recompor');
});

/* ===== CA-5: acima de 30% ou sumiu, descarta ===== */

test('CA-5: variacao acima de 30% descarta (oferta morreu)', () => {
  const r = decidirRevalidacao({ precoAcervo: 100, precoAtual: 145 });
  assert.equal(r.acao, 'descartar');
  assert.equal(r.motivo, 'preco-subiu-demais');
  assert.ok(r.variacaoPct > 30);
});

test('CA-5: preco sumiu (produto fora do ar) nao descarta por preco', () => {
  // Sem preco NOVO nao ha como afirmar que a oferta morreu: publica e registra.
  const r = decidirRevalidacao({ precoAcervo: 100, precoAtual: null });
  assert.equal(r.acao, 'publicar');
  assert.equal(r.motivo, 'preco-nao-verificado');
  assert.equal(r.variacaoPct, null);
});

/* ===== CA-1: sem preco anterior nao ha o que comparar ===== */

test('CA-1: acervo sem preco publica e registra o motivo', () => {
  const r = decidirRevalidacao({ precoAcervo: null, precoAtual: 150 });
  assert.equal(r.acao, 'publicar');
  assert.equal(r.motivo, 'sem-preco-anterior');
});

test('CA-1: o ciclo consulta a loja antes de publicar o story', () => {
  const fonte = fs.readFileSync(path.join(RAIZ, 'src', 'publicacao', 'automatica.js'), 'utf8');
  assert.match(fonte, /precoPelaApiDaLoja/, 'o ciclo precisa consultar a loja');
  assert.match(fonte, /decidirRevalidacao/, 'o ciclo precisa usar a decisao de revalidacao');
  assert.match(fonte, /recomporStory/, 'o ciclo precisa recompor quando o preco muda');
});

/* ===== tolerancias configuraveis ===== */

test('as tolerancias vem da config (nao sao fixas no codigo)', () => {
  const r = decidirRevalidacao({ precoAcervo: 100, precoAtual: 110, limiteRecompor: 20 });
  assert.equal(r.acao, 'publicar', 'com limite 20%, 10% e ruido');
});

test('o limite de descarte pode ser ajustado por parametro', () => {
  const r = decidirRevalidacao({ precoAcervo: 100, precoAtual: 120, limiteDescartar: 15 });
  assert.equal(r.acao, 'descartar');
});

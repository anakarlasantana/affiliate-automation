/**
 * acervo.test.js — foto original no acervo (FEAT-026, CA-2).
 *
 * Sem a original nao ha como recompor a arte quando o preco muda: ela era
 * apagada do banco junto com a fila do WhatsApp (DELETE em fila_envio).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { carregarAcervo, marcarPublicado, registrarNoAcervo } from '../src/midia/acervo.js';

function comDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acervo-orig-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('CA-2: registrar guarda a foto original ao lado da composta', () => {
  comDir((dir) => {
    registrarNoAcervo(dir, 'meli-MLB1', {
      arquivo: 'abc.jpg',
      link: 'https://x/1',
      preco: 100,
      titulo: 'Produto',
      fotoOriginal: 'orig-abc.jpg',
    });

    const acervo = carregarAcervo(dir);
    assert.equal(acervo['meli-MLB1'].fotoOriginal, 'orig-abc.jpg');
    assert.equal(acervo['meli-MLB1'].arquivo, 'abc.jpg');
  });
});

test('CA-2: re-registrar sem fotoOriginal PRESERVA a que ja existia', () => {
  comDir((dir) => {
    registrarNoAcervo(dir, 'meli-MLB2', { arquivo: 'x.jpg', fotoOriginal: 'orig-x.jpg', preco: 10 });
    // Atualizacao de preco sem passar a original de novo.
    registrarNoAcervo(dir, 'meli-MLB2', { arquivo: 'x.jpg', preco: 12 });

    const acervo = carregarAcervo(dir);
    assert.equal(acervo['meli-MLB2'].fotoOriginal, 'orig-x.jpg', 'nao pode perder a original');
    assert.equal(acervo['meli-MLB2'].preco, 12);
  });
});

test('CA-2: publicar APAGA o arquivo da foto original', () => {
  comDir((dir) => {
    fs.writeFileSync(path.join(dir, 'orig-y.jpg'), 'bytes');
    registrarNoAcervo(dir, 'meli-MLB3', {
      arquivo: 'y.jpg',
      fotoOriginal: 'orig-y.jpg',
      preco: 10,
    });

    assert.equal(fs.existsSync(path.join(dir, 'orig-y.jpg')), true, 'existe antes de publicar');

    marcarPublicado(dir, 'meli-MLB3', { mediaId: 'm1' });

    assert.equal(
      fs.existsSync(path.join(dir, 'orig-y.jpg')),
      false,
      'a original deve ser apagada apos publicar (economia de disco)',
    );
    const acervo = carregarAcervo(dir);
    assert.equal(acervo['meli-MLB3'].fotoOriginal, undefined, 'campo sai do acervo');
    assert.equal(acervo['meli-MLB3'].mediaId, 'm1');
  });
});

test('CA-2: publicar sem fotoOriginal funciona (registro antigo)', () => {
  comDir((dir) => {
    registrarNoAcervo(dir, 'meli-MLB4', { arquivo: 'z.jpg', preco: 10 });
    const r = marcarPublicado(dir, 'meli-MLB4', { mediaId: 'm2' });
    assert.equal(r.mediaId, 'm2');
    assert.ok(r.publicadoEm);
  });
});

test('CA-2: oferta.js grava a original antes de apagar a temporaria', () => {
  const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const fonte = fs.readFileSync(path.join(raiz, 'src', 'oferta.js'), 'utf8');

  const posCopia = fonte.indexOf('copyFileSync(fotoTemporaria');
  const posRm = fonte.indexOf('fs.rmSync(fotoTemporaria');
  assert.ok(posCopia > 0, 'precisa copiar a foto original');
  assert.ok(posRm > 0, 'precisa limpar a temporaria');
  assert.ok(
    posCopia < posRm,
    'a copia precisa acontecer ANTES de apagar a temporaria',
  );
});

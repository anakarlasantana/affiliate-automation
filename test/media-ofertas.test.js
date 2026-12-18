/**
 * media-ofertas.test.js — índice media_id -> oferta e TTL do STORY (FEAT-029 · CA-3, CA-4).
 *
 * Usa um SQLite TEMPORARIO (os.tmpdir()) via DB_PATH — nunca o data/ofertas.db
 * de producao (FEAT-031 CA-5).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// FEAT-031 CA-5: este teste NAO pode gravar no data/ofertas.db real. `database.js`
// le DB_PATH no import — apontamos para um arquivo temporario ANTES de importar.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'media-ofertas-'));
process.env.DB_PATH = path.join(TMP, 'ofertas.db');
const banco = await import('../src/database.js');
const {
  registrarMediaOferta,
  buscarMediaOferta,
  reservarInteracao,
  marcarInteracaoStatus,
  buscarInteracao,
} = banco;

let contador = 0;
const idUnico = (tag) => `t29-${tag}-${process.pid}-${Date.now()}-${contador++}`;

test('CA-3 (FEAT-029): registra media_id -> oferta e busca pelo media_id', () => {
  const mediaId = idUnico('media');
  const ok = registrarMediaOferta({
    mediaId,
    postType: 'IMAGE',
    chave: 'meli-MLB1:post',
    titulo: 'Fone JBL',
    affiliateUrl: 'https://produto.mercadolivre.com.br/MLB-1-_JM?matt_tool=20619494',
    chaveUrl: 'meli-MLB1',
  });
  assert.equal(ok, true);

  const oferta = buscarMediaOferta(mediaId);
  assert.equal(oferta.media_id, mediaId);
  assert.equal(oferta.post_type, 'IMAGE');
  assert.equal(oferta.chave, 'meli-MLB1:post');
  assert.equal(oferta.affiliate_url, 'https://produto.mercadolivre.com.br/MLB-1-_JM?matt_tool=20619494');
  assert.equal(oferta.chave_url, 'meli-MLB1');
  assert.equal(oferta.expirado, false, 'feed nao expira');
});

test('CA-3 (FEAT-029): sem mediaId ou chave nao registra', () => {
  assert.equal(registrarMediaOferta({ mediaId: '', chave: 'x' }), false);
  assert.equal(registrarMediaOferta({ mediaId: idUnico('m'), chave: '' }), false);
});

test('CA-4 (FEAT-029): STORY expirado (TTL vencido) devolve expirado=true', () => {
  const mediaId = idUnico('story-velho');
  const agora = Date.now();
  registrarMediaOferta({
    mediaId,
    postType: 'STORY',
    chave: 'meli-MLB2',
    affiliateUrl: 'https://x/1',
    expiraEm: new Date(agora - 60_000).toISOString().slice(0, 19).replace('T', ' '),
  });

  const oferta = buscarMediaOferta(mediaId, { agora });
  assert.equal(oferta.expirado, true);
});

test('CA-4 (FEAT-029): STORY dentro do TTL nao expirou', () => {
  const mediaId = idUnico('story-novo');
  const agora = Date.now();
  registrarMediaOferta({
    mediaId,
    postType: 'STORY',
    chave: 'meli-MLB3',
    affiliateUrl: 'https://x/2',
    expiraEm: new Date(agora + 48 * 3600_000).toISOString().slice(0, 19).replace('T', ' '),
  });

  const oferta = buscarMediaOferta(mediaId, { agora });
  assert.equal(oferta.expirado, false);
});

test('CA-4 (FEAT-029): media inexistente devolve null', () => {
  assert.equal(buscarMediaOferta(idUnico('nao-existe')), null);
  assert.equal(buscarMediaOferta(''), null);
});

test('CA-7 (FEAT-029): reservarInteracao e atomica (primeira vez true, depois false)', () => {
  const chave = `comment:${idUnico('c')}`;
  assert.equal(reservarInteracao(chave, { tipo: 'COMMENT', igsid: 'IGSID-1' }), true);
  assert.equal(reservarInteracao(chave, { tipo: 'COMMENT', igsid: 'IGSID-1' }), false);

  marcarInteracaoStatus(chave, 'enviado');
  assert.equal(buscarInteracao(chave).status, 'enviado');
});

/* ================= FEAT-031: backfill acervo -> media_ofertas (CA-6) ================= */

test('CA-6 (FEAT-031): derivarMediaOfertaDoAcervo deriva post_type/TTL por formato', async () => {
  const mod = (await import('../src/database.js'));
  const derivar = mod.derivarMediaOfertaDoAcervo;

  const story = derivar('meli-MLB1', {
    mediaId: 'm-story-1',
    link: 'https://x/1',
    titulo: 'Fone',
    publicadoEm: '2026-12-18T10:00:00.000Z',
  }, { storyTtlHoras: 48 });
  assert.equal(story.postType, 'STORY');
  assert.equal(story.mediaId, 'm-story-1');
  assert.equal(story.affiliateUrl, 'https://x/1');
  assert.equal(story.chaveUrl, 'meli-MLB1');
  assert.ok(story.expiraEm, 'STORY expira');

  const post = derivar('meli-MLB1:post', {
    mediaId: 'm-post-1', formato: 'post', link: 'https://x/2', publicadoEm: '2026-12-18T10:00:00.000Z',
  });
  assert.equal(post.postType, 'IMAGE');
  assert.equal(post.chaveUrl, 'meli-MLB1');
  assert.equal(post.expiraEm, null, 'feed nao expira');

  const reel = derivar('meli-MLB1:reel', { mediaId: 'm-reel-1', publicadoEm: '2026-12-18T10:00:00.000Z' });
  assert.equal(reel.postType, 'REEL');

  assert.equal(derivar('sem-media', { titulo: 'x' }), null, 'sem mediaId nao deriva');
});

test('CA-6 (FEAT-031): backfill grava o vinculo a partir do acervo', async () => {
  const mod = (await import('../src/database.js'));
  const acervo = {
    'meli-BK1': { mediaId: 'bk-story-1', link: 'https://x/s', titulo: 'S', publicadoEm: '2026-12-18T10:00:00.000Z' },
    'meli-BK1:post': { mediaId: 'bk-post-1', formato: 'post', link: 'https://x/p', publicadoEm: '2026-12-18T10:00:00.000Z' },
    'sem-publicar': { titulo: 'x' },
  };
  const r = mod.backfillMediaOfertasDoAcervo(acervo, { storyTtlHoras: 48 });
  assert.equal(r.gravadas, 2);
  assert.equal(r.ignoradas, 1);
  assert.equal(mod.buscarMediaOferta('bk-story-1').chave, 'meli-BK1');
  assert.equal(mod.buscarMediaOferta('bk-post-1').post_type, 'IMAGE');
});

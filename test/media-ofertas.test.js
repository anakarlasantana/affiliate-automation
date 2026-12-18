/**
 * media-ofertas.test.js — índice media_id -> oferta e TTL do STORY (FEAT-029 · CA-3, CA-4).
 *
 * Usa o SQLite real do projeto (data/ofertas.db). Os IDs de teste são únicos
 * (prefixo `t29-`) para não colidir com dados reais e são limpos ao final.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  registrarMediaOferta,
  buscarMediaOferta,
  reservarInteracao,
  marcarInteracaoStatus,
  buscarInteracao,
} from '../src/database.js';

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

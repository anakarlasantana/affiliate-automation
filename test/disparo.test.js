/**
 * disparo.test.js — regra pura do disparo por palavra-chave (FEAT-029 · CA-8).
 *
 * Sem rede, sem banco: decide QUEM recebe QUAL link e QUANDO descartar.
 * Regra inviolável nº1: nunca sai link sem o nosso rastreio.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { decidirDisparo, resolverLink, MOTIVOS_DISPARO } from '../src/canais/disparo.js';

const OFERTA = {
  media_id: 'm-1',
  post_type: 'IMAGE',
  chave: 'meli-MLB1',
  affiliate_url: 'https://produto.mercadolivre.com.br/MLB-1-_JM?matt_tool=20619494',
  chave_url: 'meli-MLB1',
  expirado: false,
};

const LINK_CURTO = (chave) => (chave ? `https://go.exemplo.com.br/go/${chave}` : null);

/* ---------------- resolverLink ---------------- */

test('CA-8: prefere o affiliate_url (nosso rastreio) quando existe', () => {
  const r = resolverLink({ oferta: OFERTA, linkCurto: LINK_CURTO });
  assert.equal(r.link, OFERTA.affiliate_url);
  assert.equal(r.motivo, null);
});

test('CA-8: sem affiliate_url cai no /go/<chave> (link curto nosso)', () => {
  const r = resolverLink({
    oferta: { ...OFERTA, affiliate_url: null },
    linkCurto: LINK_CURTO,
  });
  assert.equal(r.link, 'https://go.exemplo.com.br/go/meli-MLB1');
});

test('CA-8: media desconhecido usa fallback (vitrine) e nunca inventa link', () => {
  const r = resolverLink({ oferta: null, fallback: 'https://go.exemplo.com.br/go' });
  assert.equal(r.link, 'https://go.exemplo.com.br/go');
  assert.equal(r.motivo, MOTIVOS_DISPARO.SEM_MEDIA);

  const semFallback = resolverLink({ oferta: null, fallback: null });
  assert.equal(semFallback.link, null);
  assert.equal(semFallback.motivo, MOTIVOS_DISPARO.SEM_MEDIA);
});

test('CA-8: STORY expirado usa fallback e marca expirado; sem fallback, descarta', () => {
  const com = resolverLink({
    oferta: { ...OFERTA, expirado: true },
    fallback: 'https://go.exemplo.com.br/go',
  });
  assert.equal(com.link, 'https://go.exemplo.com.br/go');
  assert.equal(com.expirado, true);

  const sem = resolverLink({ oferta: { ...OFERTA, expirado: true }, fallback: null });
  assert.equal(sem.link, null);
  assert.equal(sem.motivo, MOTIVOS_DISPARO.EXPIRADO);
});

test('CA-8: oferta sem nenhum link e sem fallback descarta (sem-link)', () => {
  const r = resolverLink({
    oferta: { ...OFERTA, affiliate_url: null, chave_url: null },
    fallback: null,
    linkCurto: LINK_CURTO,
  });
  assert.equal(r.link, null);
  assert.equal(r.motivo, MOTIVOS_DISPARO.SEM_LINK);
});

/* ---------------- decidirDisparo ---------------- */

const EVENTO_COMMENT = {
  tipo: 'comment',
  commentId: 'c-1',
  texto: 'QUERO',
  mediaId: 'm-1',
  autorId: 'IGSID-1',
};

const EVENTO_STORY = {
  tipo: 'dm',
  igsid: 'IGSID-1',
  texto: 'QUERO',
  mid: 'mid-1',
  storyId: 'm-story',
  quando: Date.now(),
};

test('CA-8: comentario valido com oferta envia o link', () => {
  const d = decidirDisparo({
    evento: EVENTO_COMMENT,
    palavras: ['QUERO', 'LINK'],
    igUserId: '1784',
    oferta: OFERTA,
    linkCurto: LINK_CURTO,
  });
  assert.equal(d.enviar, true);
  assert.equal(d.link, OFERTA.affiliate_url);
});

test('CA-7: comentario do proprio perfil e ignorado (auto-loop)', () => {
  const d = decidirDisparo({
    evento: { ...EVENTO_COMMENT, autorId: '1784' },
    igUserId: '1784',
    oferta: OFERTA,
  });
  assert.equal(d.enviar, false);
  assert.equal(d.motivo, MOTIVOS_DISPARO.AUTO_LOOP);
});

test('CA-7: mensagem com is_echo e ignorada', () => {
  const d = decidirDisparo({
    evento: { ...EVENTO_STORY, isEcho: true },
    oferta: OFERTA,
  });
  assert.equal(d.enviar, false);
  assert.equal(d.motivo, MOTIVOS_DISPARO.ECHO);
});

test('CA-7: evento ja reservado (idempotencia) nao dispara de novo', () => {
  const d = decidirDisparo({ evento: EVENTO_COMMENT, jaReservada: true, oferta: OFERTA });
  assert.equal(d.enviar, false);
  assert.equal(d.motivo, MOTIVOS_DISPARO.DUPLICADO);
});

test('CA-7: DM fora da janela de 24h nao dispara', () => {
  const d = decidirDisparo({
    evento: EVENTO_STORY,
    oferta: OFERTA,
    dentroDaJanela: false,
  });
  assert.equal(d.enviar, false);
  assert.equal(d.motivo, MOTIVOS_DISPARO.FORA_DA_JANELA);
});

test('CA-8: reply-to-story usa o storyId para achar a oferta', () => {
  const d = decidirDisparo({
    evento: EVENTO_STORY,
    oferta: { ...OFERTA, media_id: 'm-story' },
    linkCurto: LINK_CURTO,
  });
  assert.equal(d.enviar, true);
  assert.equal(d.link, OFERTA.affiliate_url);
});

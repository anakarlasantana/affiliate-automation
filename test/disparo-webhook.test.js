/**
 * disparo-webhook.test.js — fluxo ponta a ponta do webhook FEAT-029 (CA-5, CA-6, CA-7).
 *
 * Sobe o servidor real numa porta efêmera e injeta as dependências (sem rede,
 * sem SQLite): prova o ROUTING do webhook (comments vs messages) e a chamada
 * certa (private reply vs DM), com idempotência e filtros.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import http from 'node:http';

import { criarServidor } from '../src/servidor.js';

const SEGREDO = 'segredo-de-teste';
const assinar = (corpo) =>
  `sha256=${createHmac('sha256', SEGREDO).update(corpo, 'utf8').digest('hex')}`;

const OFERTA_IMAGE = {
  media_id: 'm-1', post_type: 'IMAGE', chave: 'meli-MLB1:post',
  affiliate_url: 'https://produto.mercadolivre.com.br/MLB-1-_JM?matt_tool=20619494',
  chave_url: 'meli-MLB1', expirado: false,
};

const OFERTA_STORY = {
  media_id: 'm-story', post_type: 'STORY', chave: 'meli-MLB2',
  affiliate_url: 'https://produto.mercadolivre.com.br/MLB-2-_JM?matt_tool=20619494',
  chave_url: 'meli-MLB2', expirado: false,
};

function configDeTeste(over = {}) {
  return {
    publicacao: {
      goDestino: 'oferta', palavraDireto: 'QUERO', palavrasDireto: ['QUERO', 'LINK'],
      ctaPalavra: 'QUERO', diretoAtivo: true, diretoComentariosAtivo: true,
      respostaPublicaComentario: false, ...over.publicacao,
    },
    whatsapp: { meuGrupoLink: 'https://chat.whatsapp.com/convite' },
    instagram: {
      appSecret: SEGREDO, verifyToken: 'verifica-123', userId: '1784',
      token: 'token', graphVersion: 'v21.0',
    },
  };
}

function pedir(porta, { method = 'GET', caminho = '/', corpo = '', headers = {} } = {}) {
  return new Promise((resolve, rejeitar) => {
    const req = http.request(
      { host: '127.0.0.1', port: porta, method, path: caminho, headers },
      (res) => {
        const partes = [];
        res.on('data', (p) => partes.push(p));
        res.on('end', () =>
          resolve({ status: res.statusCode, corpo: Buffer.concat(partes).toString('utf8') }),
        );
      },
    );
    req.on('error', rejeitar);
    if (corpo) req.write(corpo);
    req.end();
  });
}

async function comServidor(executar, { ofertas = {}, configOverride = {} } = {}) {
  const privados = [];
  const directs = [];
  const publicos = [];
  const status = {};
  const reservadas = new Set();

  const servidor = criarServidor({
    config: configDeTeste(configOverride),
    destinos: {},
    cliques: {},
    respondidos: {},
    enviarDirect: async (m) => directs.push(m),
    enviarPrivateReply: async (m) => privados.push(m),
    responderPublico: async (m) => publicos.push(m),
    buscarMediaOferta: (mediaId) => ofertas[mediaId] || null,
    reservarInteracao: (chave) => {
      if (reservadas.has(chave)) return false;
      reservadas.add(chave);
      return true;
    },
    marcarStatus: (chave, s) => { status[chave] = s; },
    obterChaveAtual: () => 'meli-MLB1',
  });

  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const porta = servidor.address().port;
  try {
    await executar({ porta, privados, directs, publicos, status });
  } finally {
    await new Promise((r) => servidor.close(r));
  }
}

const payloadComentario = ({ commentId = 'c-1', texto = 'QUERO', mediaId = 'm-1', autorId = 'IGSID-1' } = {}) =>
  JSON.stringify({
    object: 'instagram',
    entry: [{ id: '1784', time: Date.now(), changes: [{ field: 'comments', value: { id: commentId, text: texto, from: { id: autorId }, media: { id: mediaId } } }] }],
  });

const payloadStoryReply = ({ mid = 'mid-1', texto = 'QUERO', storyId = 'm-story' } = {}) =>
  JSON.stringify({
    object: 'instagram',
    entry: [{ id: '1784', time: Date.now(), messaging: [{ sender: { id: 'IGSID-1' }, timestamp: Date.now(), message: { mid, text: texto, reply_to: { story: { id: storyId } } } }] }],
  });

const postar = (porta, corpo) =>
  pedir(porta, { method: 'POST', caminho: '/webhooks/instagram', corpo, headers: { 'x-hub-signature-256': assinar(corpo), 'content-type': 'application/json' } });

/* ---------------- CA-5: comentario -> private reply ---------------- */

test('CA-5 (FEAT-029): comentario com a palavra-chave gera private reply com o link do produto', async () => {
  await comServidor(
    async ({ porta, privados, directs }) => {
      const r = await postar(porta, payloadComentario({ commentId: 'c-100' }));
      assert.equal(r.status, 200);
      await new Promise((res) => setTimeout(res, 40));

      assert.equal(privados.length, 1, 'uma private reply');
      assert.equal(privados[0].commentId, 'c-100');
      assert.match(privados[0].texto, /mercadolivre\.com\.br\/MLB-1/);
      assert.equal(directs.length, 0, 'comentario nao usa recipient por IGSID');
    },
    { ofertas: { 'm-1': OFERTA_IMAGE } },
  );
});

/* ---------------- CA-6: reply-to-story -> DM ---------------- */

test('CA-6 (FEAT-029): reply-to-story com a palavra-chave envia DM com o link do story', async () => {
  await comServidor(
    async ({ porta, directs, privados }) => {
      const r = await postar(porta, payloadStoryReply({ mid: 'mid-100' }));
      assert.equal(r.status, 200);
      await new Promise((res) => setTimeout(res, 40));

      assert.equal(directs.length, 1, 'uma DM');
      assert.equal(directs[0].igsid, 'IGSID-1');
      assert.match(directs[0].texto, /mercadolivre\.com\.br\/MLB-2/);
      assert.equal(privados.length, 0);
    },
    { ofertas: { 'm-story': OFERTA_STORY } },
  );
});

/* ---------------- CA-7: filtros e idempotencia ---------------- */

test('CA-7 (FEAT-029): sem a palavra-chave nao responde', async () => {
  await comServidor(
    async ({ porta, privados, directs }) => {
      await postar(porta, payloadComentario({ commentId: 'c-sem', texto: 'que lindo!' }));
      await postar(porta, payloadStoryReply({ mid: 'mid-sem', texto: 'oi tudo bem?' }));
      await new Promise((res) => setTimeout(res, 40));
      assert.equal(privados.length, 0);
      assert.equal(directs.length, 0);
    },
    { ofertas: { 'm-1': OFERTA_IMAGE, 'm-story': OFERTA_STORY } },
  );
});

test('CA-7 (FEAT-029): comentario do proprio perfil e ignorado (auto-loop)', async () => {
  await comServidor(
    async ({ porta, privados }) => {
      await postar(porta, payloadComentario({ commentId: 'c-loop', autorId: '1784' }));
      await new Promise((res) => setTimeout(res, 40));
      assert.equal(privados.length, 0);
    },
    { ofertas: { 'm-1': OFERTA_IMAGE } },
  );
});

test('CA-7 (FEAT-029): reenvio do mesmo comentario nao duplica a DM (idempotencia)', async () => {
  await comServidor(
    async ({ porta, privados }) => {
      const corpo = payloadComentario({ commentId: 'c-dup' });
      await postar(porta, corpo);
      await new Promise((res) => setTimeout(res, 40));
      await postar(porta, corpo);
      await new Promise((res) => setTimeout(res, 40));
      assert.equal(privados.length, 1, 'so uma entrega por comment_id');
    },
    { ofertas: { 'm-1': OFERTA_IMAGE } },
  );
});

test('CA-7 (FEAT-029): is_echo nao dispara DM', async () => {
  const corpo = JSON.stringify({
    object: 'instagram',
    entry: [{ id: '1784', time: Date.now(), messaging: [{ sender: { id: 'IGSID-1' }, timestamp: Date.now(), message: { mid: 'mid-echo', text: 'QUERO', is_echo: true } }] }],
  });
  await comServidor(
    async ({ porta, directs }) => {
      await postar(porta, corpo);
      await new Promise((res) => setTimeout(res, 40));
      assert.equal(directs.length, 0);
    },
    { ofertas: { 'm-story': OFERTA_STORY } },
  );
});

test('CA-8 (FEAT-029): media desconhecido cai no fallback (/go da oferta do momento)', async () => {
  await comServidor(
    async ({ porta, privados }) => {
      await postar(porta, payloadComentario({ commentId: 'c-fb', mediaId: 'm-nao-existe' }));
      await new Promise((res) => setTimeout(res, 40));
      assert.equal(privados.length, 1);
      assert.match(privados[0].texto, /\/go\/|chat\.whatsapp/, 'fallback nunca fica sem link');
    },
    { ofertas: {} },
  );
});

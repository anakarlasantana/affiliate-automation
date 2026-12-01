/**
 * ciclo-revalidacao.test.js — o CICLO decide revalidar? (FEAT-026)
 *
 * Os testes de revalidar/janelas provam as funcoes puras. Este prova a LIGACAO:
 * o ciclo do publicador automatico consultando a loja, recompondo e descartando.
 * Sem rede e sem ffmpeg — tudo injetado por `deps`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { criarPublicadorAutomatico } from '../src/publicacao/automatica.js';

/** Config minima para um ciclo de story. */
function cfgBase(extra = {}) {
  return {
    instagram: { publicarStories: true },
    publicacao: {
      baseUrl: 'https://exemplo.test',
      midiaDir: '/tmp/midia-teste',
      maxStoriesDia: 100,
      maxPostsDia: 6,
      maxReelsDia: 1,
      maxStoriesMadrugada: 5,
      storiesPorPost: 4,
      feedAtivo: false,
      intervaloStorySeg: 600,
      revalidarPreco: true,
      toleranciaRecomporPct: 2,
      toleranciaDescartarPct: 30,
      ofertaTtlHoras: 12,
      goDestino: 'oferta',
      ...extra,
    },
    antiban: { horasSilencio: [{ inicio: 0, fim: 7 }] },
  };
}

/** Acervo com um story pendente que TEM foto original. */
function acervoPendente(preco = 196) {
  return {
    'meli-MLB1': {
      arquivo: 'x.jpg',
      fotoOriginal: 'orig-x.jpg',
      link: 'https://produto.mercadoLivre.com.br/MLB-1-_JM',
      preco,
      titulo: 'Produto de teste',
      formato: 'story',
      criado: new Date().toISOString(),
    },
  };
}

/** Dependencias que nunca tocam rede/disco. */
function depsFake({ precoAtual = null, acervo = acervoPendente() } = {}) {
  const chamadas = { preco: 0, recompor: 0, publicar: 0, descartes: 0 };
  const logs = [];
  return {
    chamadas,
    logs,
    deps: {
      midiaDir: '/tmp/midia-teste',
      carregar: () => acervo,
      contar: () => 0,
      preflight: async () => ({ ok: true, tipo: 'image/jpeg', bytes: 100_000 }),
      publicar: async () => {
        chamadas.publicar += 1;
        return { mediaId: 'm1' };
      },
      precoDaLoja: async () => {
        chamadas.preco += 1;
        return precoAtual;
      },
      recompor: async ({ preco }) => {
        chamadas.recompor += 1;
        return { ok: true, arquivo: 'x.jpg', motivo: null, preco };
      },
      lojaDe: () => 'MercadoLivre',
      agora: () => Date.now(),
      intervaloSeg: 0,
    },
  };
}

/* ===== CA-1: o ciclo CONSULTA a loja antes de publicar ===== */

test('CA-1: o ciclo consulta o preco na loja antes de publicar', async () => {
  const { deps, chamadas } = depsFake({ precoAtual: 196 });
  const pub = criarPublicadorAutomatico({ cfg: cfgBase(), avisar: () => {}, deps });

  const r = await pub.ciclo();

  assert.equal(chamadas.preco, 1, 'precisa consultar a loja uma vez');
  assert.equal(chamadas.publicar, 1, 'publicou');
  assert.equal(chamadas.recompor, 0, 'preco igual nao recompoe');
  assert.equal(r.publicado, 'meli-MLB1');
});

/* ===== CA-4: variacao media -> o ciclo RECOMPOE antes de publicar ===== */

test('CA-4: variacao de 10% faz o ciclo recompor antes de publicar', async () => {
  const { deps, chamadas } = depsFake({ precoAtual: 215 });
  const pub = criarPublicadorAutomatico({ cfg: cfgBase(), avisar: () => {}, deps });

  const r = await pub.ciclo();

  assert.equal(chamadas.recompor, 1, 'precisava recompor (196 -> 215 = ~10%)');
  assert.equal(chamadas.publicar, 1, 'publica depois de recompor');
  assert.equal(r.publicado, 'meli-MLB1');
});

/* ===== CA-5: variacao grande -> o ciclo DESCARTA e nao publica ===== */

test('CA-5: variacao acima de 30% faz o ciclo descartar sem publicar', async () => {
  const { deps, chamadas } = depsFake({ precoAtual: 300 });
  const pub = criarPublicadorAutomatico({ cfg: cfgBase(), avisar: () => {}, deps });

  const r = await pub.ciclo();

  assert.equal(r.motivo, 'preco-subiu-demais');
  assert.equal(chamadas.publicar, 0, 'NAO pode publicar oferta vencida');
  assert.equal(chamadas.recompor, 0);
});

/* ===== fail-open: loja fora do ar nao trava a publicacao ===== */

test('loja nao responde: publica com o preco da arte (fail-open)', async () => {
  const { deps, chamadas } = depsFake({ precoAtual: null });
  const pub = criarPublicadorAutomatico({ cfg: cfgBase(), avisar: () => {}, deps });

  const r = await pub.ciclo();

  assert.equal(chamadas.publicar, 1, 'fail-open: publica mesmo sem preco novo');
  assert.equal(chamadas.recompor, 0);
  assert.equal(r.publicado, 'meli-MLB1');
});

/* ===== sem fotoOriginal: nao revalida, mas publica ===== */

test('oferta sem fotoOriginal publica sem revalidar (legado)', async () => {
  const semOrigem = acervoPendente();
  delete semOrigem['meli-MLB1'].fotoOriginal;
  const { deps, chamadas } = depsFake({ precoAtual: 300, acervo: semOrigem });
  const pub = criarPublicadorAutomatico({ cfg: cfgBase(), avisar: () => {}, deps });

  const r = await pub.ciclo();

  assert.equal(chamadas.preco, 0, 'sem original nao ha o que revalidar');
  assert.equal(chamadas.publicar, 1, 'publica mesmo assim');
  assert.equal(r.publicado, 'meli-MLB1');
});

/* ===== kill switch do REVALIDAR_PRECO ===== */

test('REVALIDAR_PRECO=0 desliga a consulta de preco', async () => {
  const { deps, chamadas } = depsFake({ precoAtual: 300 });
  const pub = criarPublicadorAutomatico({
    cfg: cfgBase({ revalidarPreco: false }),
    avisar: () => {},
    deps,
  });

  const r = await pub.ciclo();

  assert.equal(chamadas.preco, 0, 'desligado nao consulta');
  assert.equal(chamadas.publicar, 1);
  assert.equal(r.publicado, 'meli-MLB1');
});

/* ===== CA-7: teto da madrugada aplicado pelo CICLO ===== */

test('CA-7: o ciclo respeita o teto da madrugada (5) e nao publica o 6o', async () => {
  const { deps, chamadas } = depsFake({ precoAtual: 196 });
  // `contar` devolve 5 ja publicados: com teto 5 na madrugada, nao ha vaga.
  deps.contar = () => 5;
  deps.hora = () => 3; // madrugada: teto cai para 5
  const pub = criarPublicadorAutomatico({ cfg: cfgBase(), avisar: () => {}, deps });

  const r = await pub.ciclo();

  assert.equal(chamadas.publicar, 0, 'teto da madrugada/dia atingido: nao publica');
  assert.ok(r.motivo === 'vazio' || r.motivo === 'intervalo', `motivo inesperado: ${r.motivo}`);
});

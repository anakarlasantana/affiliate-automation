/**
 * publicacao.test.js — guardas e orquestração da publicação (FEAT-007).
 *
 * Nada de rede e nada de token: o canal e a quota são injetados, então o teste
 * prova a REGRA (flag, credencial, URL pública, preço, acervo) sem publicar.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { MOTIVOS, decidirPublicacao } from '../src/canais/base.js';
import {
  MOTIVOS_PUBLICACAO,
  conferirPublicacao,
  legendaDoStory,
  publicarDoAcervo,
} from '../src/canais/publicacao.js';
import { buscarNoAcervo, contarPublicacoesDoDia, marcarPublicado, registrarNoAcervo } from '../src/midia/acervo.js';

const REGISTRO = {
  arquivo: 'abc123.jpg',
  link: 'https://produto.mercadolivre.com.br/MLB-1-_JM?matt_tool=20619494',
  preco: 149.9,
};

async function comAcervo(executar) {
  const midiaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acervo-'));
  try {
    return await executar(midiaDir);
  } finally {
    fs.rmSync(midiaDir, { recursive: true, force: true });
  }
}

/* ---------------- CA-3: acervo ---------------- */

test('o acervo persiste chave → arquivo, link e preço', async () => {
  await comAcervo(async (midiaDir) => {
    assert.equal(buscarNoAcervo(midiaDir, 'meli-MLB1'), null, 'acervo começa vazio');

    registrarNoAcervo(midiaDir, 'meli-MLB1', REGISTRO);
    const item = buscarNoAcervo(midiaDir, 'meli-MLB1');

    assert.equal(item.arquivo, 'abc123.jpg');
    assert.equal(item.link, REGISTRO.link);
    assert.equal(item.preco, 149.9);
    assert.ok(item.criado, 'guarda a data de criação');
  });
});

/* ---------------- CA-4 e CA-5: flag x credencial ---------------- */

test('kill switch desligado recusa com motivo desligado (CA-4)', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'k', REGISTRO);

    const r = await publicarDoAcervo({
      chave: 'k',
      deps: { midiaDir, killSwitch: false, credencialOk: true, baseUrl: 'https://go.exemplo.com' },
    });

    assert.equal(r.pronto, false);
    assert.equal(r.motivo, MOTIVOS_PUBLICACAO.DESLIGADO);
  });
});

test('sem credencial o motivo é sem-credencial, distinto do desligado (CA-5)', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'k', REGISTRO);

    const r = await publicarDoAcervo({
      chave: 'k',
      deps: { midiaDir, killSwitch: true, credencialOk: false, baseUrl: 'https://go.exemplo.com' },
    });

    assert.equal(r.motivo, MOTIVOS_PUBLICACAO.SEM_CREDENCIAL);
    assert.notEqual(r.motivo, MOTIVOS_PUBLICACAO.DESLIGADO, 'não confunde os dois cenários');

    const decisao = decidirPublicacao({
      killSwitch: true,
      temCredencial: false,
      preco: { atual: 10 },
    });
    assert.equal(decisao.motivo, MOTIVOS.SEM_CREDENCIAL);
  });
});

/* ---------------- CA-6, CA-7 e sem-preço ---------------- */

test('sem PUBLIC_BASE_URL recusa: a Meta não baixaria a mídia (CA-6)', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'k', REGISTRO);

    const r = await publicarDoAcervo({
      chave: 'k',
      deps: { midiaDir, killSwitch: true, credencialOk: true, baseUrl: '' },
    });

    assert.equal(r.motivo, MOTIVOS_PUBLICACAO.SEM_BASE_URL);
  });
});

test('chave fora do acervo recusa e lista as disponíveis (CA-7)', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'existe', REGISTRO);

    const r = await publicarDoAcervo({
      chave: 'nao-existe',
      deps: { midiaDir, killSwitch: true, credencialOk: true, baseUrl: 'https://go.exemplo.com' },
    });

    assert.equal(r.motivo, MOTIVOS_PUBLICACAO.SEM_ACERVO);
    assert.deepEqual(r.disponiveis, ['existe']);
  });
});

test('sem preço no acervo recusa (story sem valor não sai)', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'k', { arquivo: 'a.jpg', link: 'https://x.com', preco: null });

    const r = await publicarDoAcervo({
      chave: 'k',
      deps: { midiaDir, killSwitch: true, credencialOk: true, baseUrl: 'https://go.exemplo.com' },
    });

    assert.equal(r.motivo, MOTIVOS_PUBLICACAO.SEM_PRECO);
  });
});

/* ---------------- CA-8: publica ---------------- */

test('com tudo pronto publica um story e devolve o mediaId (CA-8)', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'k', { ...REGISTRO, titulo: 'Fritadeira 5L' });

    let recebido = null;
    const canal = {
      async publicar(dados) {
        recebido = dados;
        return { publicado: true, motivo: null, mediaId: 'media-1' };
      },
    };

    const r = await publicarDoAcervo({
      chave: 'k',
      deps: {
        midiaDir,
        killSwitch: true,
        credencialOk: true,
        baseUrl: 'https://go.exemplo.com/',
        quota: async () => ({ usada: 3, total: 50 }),
        canal,
      },
    });

    assert.equal(r.publicado, true);
    assert.equal(r.mediaId, 'media-1');
    assert.equal(r.imagemUrl, 'https://go.exemplo.com/midia/abc123.jpg', 'barra final não duplica');
    assert.match(r.legenda, /Fritadeira 5L/);
    assert.match(r.legenda, /R\$ 149,90/);
    assert.equal(recebido.quotaUsada, 3);
    assert.equal(r.quota.total, 50);
  });
});

test('quota indisponível aborta antes de publicar', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'k', REGISTRO);
    let publicou = false;

    const r = await publicarDoAcervo({
      chave: 'k',
      deps: {
        midiaDir,
        killSwitch: true,
        credencialOk: true,
        baseUrl: 'https://go.exemplo.com',
        quota: async () => {
          throw new Error('401 token inválido');
        },
        canal: {
          async publicar() {
            publicou = true;
            return { publicado: true };
          },
        },
      },
    });

    assert.equal(r.motivo, MOTIVOS_PUBLICACAO.QUOTA_INDISPONIVEL);
    assert.equal(publicou, false, 'não publica quando não sabe a quota');
  });
});

test('guardas puras devolvem o primeiro impeditivo', () => {
  assert.deepEqual(conferirPublicacao({}), { pronto: false, motivo: MOTIVOS_PUBLICACAO.SEM_ACERVO });

  assert.equal(
    conferirPublicacao({ registro: REGISTRO, killSwitch: false }).motivo,
    MOTIVOS_PUBLICACAO.DESLIGADO,
  );
  assert.equal(
    conferirPublicacao({ registro: REGISTRO, killSwitch: true, credencialOk: true }).motivo,
    MOTIVOS_PUBLICACAO.SEM_BASE_URL,
  );
  assert.equal(
    conferirPublicacao({
      registro: REGISTRO,
      killSwitch: true,
      credencialOk: true,
      baseUrl: 'https://x.com',
      preco: 0,
    }).motivo,
    MOTIVOS_PUBLICACAO.SEM_PRECO,
  );
  assert.equal(
    conferirPublicacao({
      registro: REGISTRO,
      killSwitch: true,
      credencialOk: true,
      baseUrl: 'https://x.com',
      preco: 10,
    }).pronto,
    true,
  );
});

test('legenda do story combina título, preço e CTA', () => {
  const legenda = legendaDoStory({ titulo: 'Tênis', preco: 199 });
  assert.match(legenda, /Tênis — R\$ 199/);
  assert.match(legenda, /link na bio/);

  assert.match(legendaDoStory({ preco: 89.9 }), /R\$ 89,90/);
  assert.match(legendaDoStory({}), /Oferta/, 'sem título, ainda tem cabeça');
});

/* ---------------- CA-4, CA-5 e CA-6: dedup, limite e marcação ---------------- */

const DEPS_OK = (midiaDir, extra = {}) => ({
  midiaDir,
  killSwitch: true,
  credencialOk: true,
  baseUrl: 'https://go.exemplo.com',
  quota: async () => ({ usada: 0, total: 50 }),
  // FEAT-031: no-op por padrão — os testes não podem gravar no banco real.
  registrarMedia: { registrarMediaOferta: () => {} },
  ...extra,
});

test('chave já publicada é recusada com ja-publicado (CA-4)', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'k', REGISTRO);
    marcarPublicado(midiaDir, 'k', { mediaId: 'media-antiga' });

    const r = await publicarDoAcervo({ chave: 'k', deps: DEPS_OK(midiaDir) });

    assert.equal(r.pronto, false);
    assert.equal(r.motivo, MOTIVOS_PUBLICACAO.JA_PUBLICADO);
  });
});

test('limite diário do acervo recusa novas publicações (CA-5)', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'k', REGISTRO);

    // `limiteDia` e injetado de proposito: sem isso o teste dependia do
    // MAX_STORIES_DIA do ambiente e quebrava onde o teto estava desligado (0),
    // seguindo para a publicacao real e tomando HTTP 400 do Instagram.
    const r = await publicarDoAcervo({
      chave: 'k',
      deps: DEPS_OK(midiaDir, { publicadosHoje: 9999, limiteDia: 12 }),
    });

    assert.equal(r.motivo, MOTIVOS_PUBLICACAO.LIMITE);
  });
});

test('publicar marca publicadoEm e mediaId no acervo (CA-6)', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'k', REGISTRO);

    const canal = {
      async publicar() {
        return { publicado: true, motivo: null, mediaId: 'media-9' };
      },
    };

    const r = await publicarDoAcervo({ chave: 'k', deps: DEPS_OK(midiaDir, { canal }) });
    assert.equal(r.publicado, true);

    const item = buscarNoAcervo(midiaDir, 'k');
    assert.ok(item.publicadoEm, 'marcou a data da publicação');
    assert.equal(item.mediaId, 'media-9');
    assert.equal(contarPublicacoesDoDia(midiaDir, Date.now() - 60_000), 1, 'conta no dia');

    // Segunda tentativa: agora é recusada pelo dedup.
    const segunda = await publicarDoAcervo({ chave: 'k', deps: DEPS_OK(midiaDir, { canal }) });
    assert.equal(segunda.motivo, MOTIVOS_PUBLICACAO.JA_PUBLICADO);
  });
});

test('contarPublicacoesDoDia ignora o que é anterior à janela', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'velho', REGISTRO);
    marcarPublicado(midiaDir, 'velho', { quando: '2020-01-01T00:00:00.000Z' });

    assert.equal(contarPublicacoesDoDia(midiaDir, Date.now() - 86_400_000), 0);
    assert.equal(contarPublicacoesDoDia(midiaDir, '2020-01-01 00:00:00'), 1, 'formato SQLite também');
  });
});



/* ===== CA-9 (bug de 28/11): o story contava POST no proprio teto ===== */

test('CA-9: posts publicados NAO consomem o teto do story', async () => {
  // Cenario real de 28/11: 6 stories + 6 posts no dia, teto do story = 12.
  // Antes da correcao `contarPublicacoesDoDia(midiaDir, desde)` somava os dois
  // formatos (12 >= 12) e o canal do story travava com 6 vagas livres.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acervo-ca8-'));
  try {
    const agora = new Date().toISOString();
    for (let i = 0; i < 6; i += 1) {
      await registrarNoAcervo(dir, `meli-STORY${i}`, {
        arquivo: `s${i}.jpg`,
        link: 'https://x/1',
        preco: 10,
        formato: 'story',
      });
      marcarPublicado(dir, `meli-STORY${i}`, { mediaId: `s${i}` });
      await registrarNoAcervo(dir, `meli-POST${i}:post`, {
        arquivo: `p${i}.jpg`,
        link: 'https://x/2',
        preco: 10,
        formato: 'post',
      });
      marcarPublicado(dir, `meli-POST${i}:post`, { mediaId: `p${i}` });
    }

    const desde = Date.parse(agora) - 60_000;
    assert.equal(contarPublicacoesDoDia(dir, desde), 12, 'sem formato soma os dois');
    assert.equal(contarPublicacoesDoDia(dir, desde, 'story'), 6, 'so stories');
    assert.equal(contarPublicacoesDoDia(dir, desde, 'post'), 6, 'so posts');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CA-9: o chamador do story passa o formato (bug de 28/11)', () => {
  // A funcao de contagem ja estava certa; o defeito era o CHAMADOR que omitia
  // o 3o argumento e somava story+post no teto do story.
  const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const fonte = fs.readFileSync(path.join(raiz, 'src', 'canais', 'publicacao.js'), 'utf8');

  const chamadas = fonte.match(/contarPublicacoesDoDia\([^)]*\)/g) || [];
  assert.ok(chamadas.length >= 3, `esperadas 3 chamadas, achou ${chamadas.length}`);

  for (const c of chamadas) {
    assert.match(
      c,
      /'(story|post|reel)'/,
      `chamada sem formato (soma story+post e estoura o teto): ${c}`,
    );
  }
});

/* ================= FEAT-029: persistencia do media_id ================= */

test('CA-3 (FEAT-029): publicar story registra media_id -> oferta (best-effort)', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'meli-MLB1', REGISTRO);
    const chamadas = [];

    const r = await publicarDoAcervo({
      chave: 'meli-MLB1',
      deps: {
        midiaDir,
        killSwitch: true,
        credencialOk: true,
        baseUrl: 'https://go.exemplo.com',
        quota: async () => ({ usada: 0, total: 100 }),
        canal: {
          async publicar() {
            return { publicado: true, mediaId: 'media-story-1' };
          },
        },
        registrarMedia: { registrarMediaOferta: (d) => chamadas.push(d) },
      },
    });

    assert.equal(r.publicado, true);
    assert.equal(chamadas.length, 1, 'registrou o vinculo media->oferta');
    assert.equal(chamadas[0].mediaId, 'media-story-1');
    assert.equal(chamadas[0].postType, 'STORY');
    assert.equal(chamadas[0].chave, 'meli-MLB1');
    assert.equal(chamadas[0].affiliateUrl, REGISTRO.link, 'guarda o nosso link de afiliado');
    assert.ok(chamadas[0].expiraEm, 'STORY tem expiracao (TTL)');
  });
});

test('CA-3 (FEAT-029): falha ao registrar o indice nao desfaz a publicacao', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'meli-MLB2', REGISTRO);

    const r = await publicarDoAcervo({
      chave: 'meli-MLB2',
      deps: {
        midiaDir,
        killSwitch: true,
        credencialOk: true,
        baseUrl: 'https://go.exemplo.com',
        quota: async () => ({ usada: 0, total: 100 }),
        canal: {
          async publicar() {
            return { publicado: true, mediaId: 'media-story-2' };
          },
        },
        registrarMedia: {
          registrarMediaOferta: () => {
            throw new Error('sqlite trancado');
          },
        },
      },
    });

    assert.equal(r.publicado, true, 'a publicacao segue mesmo com falha no indice');
  });
});

/* ================= FEAT-031: vinculo gravado sem depender de deps.canal ================= */

test('CA-3 (FEAT-031): publicar SEM canal (caminho de producao) grava o vinculo media->oferta', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'meli-MLB7', REGISTRO);
    const chamadas = [];

    const r = await publicarDoAcervo({
      chave: 'meli-MLB7',
      deps: {
        midiaDir,
        killSwitch: true,
        credencialOk: true,
        baseUrl: 'https://go.exemplo.com',
        quota: async () => ({ usada: 0, total: 100 }),
        canal: { async publicar() { return { publicado: true, mediaId: 'media-sem-canal' }; } },
        // sem `canal`? o caso real e automatica.js: sem deps. Aqui provamos que o
        // vinculo e gravado MESMO sem depender da antiga guarda (!gravar && !canal).
        registrarMedia: (dados) => chamadas.push(dados),
      },
    });

    assert.equal(r.publicado, true);
    assert.equal(chamadas.length, 1, 'gravou o vinculo');
    assert.equal(chamadas[0].mediaId, 'media-sem-canal');
    assert.equal(chamadas[0].postType, 'STORY');
  });
});

test('CA-4 (FEAT-031): falha ao gravar o vinculo nao desfaz a publicacao', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'meli-MLB8', REGISTRO);
    const r = await publicarDoAcervo({
      chave: 'meli-MLB8',
      deps: {
        midiaDir,
        killSwitch: true,
        credencialOk: true,
        baseUrl: 'https://go.exemplo.com',
        quota: async () => ({ usada: 0, total: 100 }),
        canal: { async publicar() { return { publicado: true, mediaId: 'media-falha' }; } },
        registrarMedia: () => { throw new Error('sqlite trancado'); },
      },
    });
    assert.equal(r.publicado, true, 'publicacao segue mesmo com erro no indice');
  });
});

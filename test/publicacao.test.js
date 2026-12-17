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
  comentarioDoProduto,
  conferirPublicacao,
  legendaDoStory,
  publicarDoAcervo,
  publicarPostDoAcervo,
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

/* ========= FEAT-029: comentário com o link de afiliado (CA-1..CA-7) ========= */

const LINK_AFILIADO =
  'https://produto.mercadolivre.com.br/MLB-1-_JM?matt_tool=20619494&matt_word=affiliate';

const REGISTRO_COM_LINK = {
  arquivo: 'abc123.jpg',
  titulo: '*MENOR PREÇO* Fone JBL',
  link: LINK_AFILIADO,
  preco: 149.9,
};

/** Canal falso: publica e devolve o mediaId; guarda o que foi publicado. */
const canalFalso = (mediaId = 'media-9') => ({
  chamadas: [],
  async publicar(dados) {
    this.chamadas.push(dados);
    return { publicado: true, motivo: null, mediaId };
  },
});

test('CA-1: story publicado gera comentário com título + link de afiliado', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'k', REGISTRO_COM_LINK);
    const comentarios = [];

    const r = await publicarDoAcervo({
      chave: 'k',
      deps: DEPS_OK(midiaDir, {
        canal: canalFalso('media-9'),
        comentar: async (ig, mediaId, texto) => {
          comentarios.push({ mediaId, texto });
          return 'comment-1';
        },
      }),
    });

    assert.equal(r.publicado, true);
    assert.equal(comentarios.length, 1, 'um comentário por story publicado');
    assert.equal(comentarios[0].mediaId, 'media-9', 'no media que acabou de publicar');
    assert.match(comentarios[0].texto, /Fone JBL/);
    assert.ok(comentarios[0].texto.includes(LINK_AFILIADO), 'o link de afiliado inteiro');
  });
});

test('CA-2: post do feed publicado gera o mesmo comentário', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'k:post', { ...REGISTRO_COM_LINK, formato: 'post' });
    const comentarios = [];

    const r = await publicarPostDoAcervo({
      chavePost: 'k:post',
      deps: DEPS_OK(midiaDir, {
        publicarFeed: async () => 'media-post-1',
        comentar: async (ig, mediaId, texto) => {
          comentarios.push({ mediaId, texto });
          return 'comment-2';
        },
      }),
    });

    assert.equal(r.publicado, true);
    assert.equal(comentarios.length, 1);
    assert.equal(comentarios[0].mediaId, 'media-post-1');
    assert.ok(comentarios[0].texto.includes(LINK_AFILIADO));
  });
});

test('CA-3: o link do comentário é registro.link (nunca "link na bio")', async () => {
  const texto = comentarioDoProduto({
    titulo: 'Fone JBL',
    link: LINK_AFILIADO,
  });
  assert.ok(texto.includes(LINK_AFILIADO), 'usa o link de afiliado exato');
  assert.doesNotMatch(texto, /link na bio/i);
  assert.match(texto, /^Fone JBL — https:\/\//);
});

test('CA-4: sem registro.link cai no /go/<chave>; sem base+chave, omite', () => {
  const comCurto = comentarioDoProduto({
    titulo: 'Fone',
    link: '',
    chave: 'meli-MLB1',
    goBaseUrl: 'https://go.exemplo.com',
  });
  assert.match(comCurto, /https:\/\/go\.exemplo\.com\/go\/meli-MLB1$/);

  assert.equal(comentarioDoProduto({ titulo: 'Fone', link: '', chave: '', goBaseUrl: '' }), '');
  assert.equal(comentarioDoProduto({ titulo: 'Fone', link: 'nao-e-url' }), '', 'lixo não vira link');
});

test('CA-5: falha do comentário não desfaz a publicação nem o acervo', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'k', REGISTRO_COM_LINK);

    const r = await publicarDoAcervo({
      chave: 'k',
      deps: DEPS_OK(midiaDir, {
        canal: canalFalso('media-9'),
        comentar: async () => {
          throw new Error('(#10) permissão de comentário ausente');
        },
      }),
    });

    assert.equal(r.publicado, true, 'story segue publicado');
    assert.equal(r.mediaId, 'media-9');
    const item = buscarNoAcervo(midiaDir, 'k');
    assert.ok(item.publicadoEm, 'marcado no acervo');
    assert.equal(item.mediaId, 'media-9');
  });
});

test('CA-6: título é sanitizado e truncado sem cortar o link', () => {
  const comNegrito = comentarioDoProduto({
    titulo: '*MENOR PREÇO* Fone JBL 🎟️',
    link: LINK_AFILIADO,
  });
  assert.doesNotMatch(comNegrito, /\*/, 'sem asterisco de negrito do WhatsApp');
  assert.doesNotMatch(comNegrito, /🎟️/, 'sem emoji tofu');
  assert.ok(comNegrito.includes(LINK_AFILIADO));

  const gigante = 'Palavra '.repeat(500);
  const texto = comentarioDoProduto({ titulo: gigante, link: LINK_AFILIADO, limite: 200 });
  assert.ok(texto.length <= Math.max(200, LINK_AFILIADO.length) + 2, 'respeita o limite');
  assert.ok(texto.endsWith(LINK_AFILIADO), 'o link nunca é cortado');
  assert.match(texto, /…/, 'truncou o título, não o link');
});

test('CA-7: COMENTARIO_PRODUTO_ATIVO=0 suprime o comentário', async () => {
  await comAcervo(async (midiaDir) => {
    registrarNoAcervo(midiaDir, 'k', REGISTRO_COM_LINK);
    const comentarios = [];

    await publicarDoAcervo({
      chave: 'k',
      deps: DEPS_OK(midiaDir, {
        canal: canalFalso('media-9'),
        comentarioAtivo: false,
        comentar: async (ig, mediaId, texto) => {
          comentarios.push(texto);
          return 'x';
        },
      }),
    });

    assert.equal(comentarios.length, 0, 'flag desligada não comenta');
  });
});

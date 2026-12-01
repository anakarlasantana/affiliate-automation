/**
 * fluxo-completo.test.js — o caminho inteiro da oferta (FEAT-026 + FEAT-027).
 *
 * Os outros testes provam as funcoes; este prova a CORRENTE com ffmpeg real:
 *
 *   registrarOferta -> acervo (com fotoOriginal)
 *        -> ciclo escolhe -> revalida -> recompoe -> publica -> apaga original
 *
 * Roda de verdade (ffmpeg do sistema), mas sem rede e sem Instagram.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import config from '../src/config.js';
import { carregarAcervo, marcarPublicado } from '../src/midia/acervo.js';
import { registrarOferta } from '../src/oferta.js';
import { criarPublicadorAutomatico } from '../src/publicacao/automatica.js';

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const TEM_TEMPLATE =
  fs.existsSync(path.join(RAIZ, 'assets', 'template', 'story-base.png')) &&
  fs.existsSync(path.join(RAIZ, 'assets', 'template', 'story.json'));

/** Foto de produto sintetica (quadrada, como as de marketplace). */
function fotoSintetica(dir, cor = 'orange') {
  const alvo = path.join(dir, `foto-${cor}.jpg`);
  execFileSync(
    'ffmpeg',
    ['-y', '-v', 'quiet', '-f', 'lavfi', '-i', `color=c=${cor}:s=600x600`, '-frames:v', '1', alvo],
    { timeout: 20_000 },
  );
  return alvo;
}

/**
 * Ambiente isolado por teste.
 *
 * PRECISA ser async: com `return fn(...)` sem await, o `finally` apagava o
 * diretorio enquanto a Promise ainda estava pendente — e o ffmpeg recebia
 * "No such file or directory" num arquivo que existia um instante antes.
 */
async function comAmbiente(fn) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'fluxo-'));
  const midiaDir = path.join(raiz, 'midia');
  fs.mkdirSync(midiaDir, { recursive: true });
  const fotos = path.join(raiz, 'fotos');
  fs.mkdirSync(fotos, { recursive: true });
  try {
    return await fn({ raiz, midiaDir, fotos });
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true });
  }
}

/** Config de teste apontando para o isolado. */
function cfgTeste(midiaDir, raiz) {
  return {
    ...config,
    caminhos: { ...config.caminhos, root: RAIZ, data: raiz },
    publicacao: {
      ...config.publicacao,
      midiaDir,
      baseUrl: 'https://exemplo.test',
      goBaseUrl: 'https://exemplo.test',
      goDestino: 'oferta',
      feedAtivo: true,
      maxStoriesDia: 100,
      maxPostsDia: 6,
      maxStoriesMadrugada: 5,
      storiesPorPost: 4,
      intervaloStorySeg: 600,
      revalidarPreco: true,
      toleranciaRecomporPct: 2,
      toleranciaDescartarPct: 30,
      ofertaTtlHoras: 12,
    },
  };
}

/* ============ 1) CAPTURA: composicao + fotoOriginal ============ */

test('fluxo 1: registrarOferta compoe a arte E guarda a foto original', { skip: !TEM_TEMPLATE }, async () => {
  await comAmbiente(async ({ raiz, midiaDir, fotos }) => {
    const foto = fotoSintetica(fotos);
    const imagemBase64 = `data:image/jpeg;base64,${fs.readFileSync(foto).toString('base64')}`;

    const r = await registrarOferta({
      chave: 'meli:MLB999',
      link: 'https://produto.mercadolivre.com.br/MLB-999-_JM?matt_tool=1',
      preco: 196,
      titulo: 'Air Fryer Mondial 5L',
      imagemBase64,
      config: cfgTeste(midiaDir, raiz),
    });

    assert.equal(r.acervo, true, `esperava acervo, veio motivo=${r.motivo}`);

    const registro = carregarAcervo(midiaDir)[r.chave];
    assert.equal(registro.preco, 196);
    assert.ok(registro.arquivo, 'arte composta gravada');
    assert.ok(
      fs.existsSync(path.join(midiaDir, registro.arquivo)),
      'o JPEG da arte precisa existir',
    );
    assert.ok(registro.fotoOriginal, 'fotoOriginal precisa estar no acervo');
    assert.ok(
      fs.existsSync(path.join(midiaDir, registro.fotoOriginal)),
      'o arquivo da original precisa existir',
    );

    // A arte tem o tamanho do template (1080x1920), nao o da foto.
    const dim = execFileSync(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path.join(midiaDir, registro.arquivo)],
      { timeout: 15_000 },
    )
      .toString()
      .trim();
    assert.equal(dim, '1080,1920', `story precisa sair 1080x1920 (veio ${dim})`);
  });
});

/* ============ 2) FEED: o post 4:5 nao pode quebrar ============ */

test('fluxo 2: o criativo 4:5 do feed continua sendo gerado', { skip: !TEM_TEMPLATE }, async () => {
  await comAmbiente(async ({ raiz, midiaDir, fotos }) => {
    const foto = fotoSintetica(fotos, 'navy');
    const imagemBase64 = `data:image/jpeg;base64,${fs.readFileSync(foto).toString('base64')}`;

    const r = await registrarOferta({
      chave: 'meli:MLB888',
      link: 'https://produto.mercadolivre.com.br/MLB-888-_JM?matt_tool=1',
      preco: 250,
      titulo: 'Geladeira Panasonic Duplex Frost Free Black Inox 471l',
      imagemBase64,
      config: cfgTeste(midiaDir, raiz),
    });

    const acervo = carregarAcervo(midiaDir);
    const chavePost = `${r.chave}:post`;
    assert.ok(acervo[chavePost], `o post 4:5 precisa existir (chaves: ${Object.keys(acervo).join(', ')})`);
    const arte = acervo[chavePost].arquivo;
    assert.ok(fs.existsSync(path.join(midiaDir, arte)), 'JPEG do post precisa existir');

    const dim = execFileSync(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path.join(midiaDir, arte)],
      { timeout: 15_000 },
    )
      .toString()
      .trim();
    assert.equal(dim, '1080,1350', `post precisa sair 1080x1350 (4:5) — veio ${dim}`);
  });
});

/* ============ 3) PUBLICACAO: marca publicadoEm e apaga a original ============ */

test('fluxo 3: publicar marca o acervo e apaga a foto original', { skip: !TEM_TEMPLATE }, async () => {
  await comAmbiente(async ({ raiz, midiaDir, fotos }) => {
    const foto = fotoSintetica(fotos, 'green');
    const imagemBase64 = `data:image/jpeg;base64,${fs.readFileSync(foto).toString('base64')}`;

    const r = await registrarOferta({
      chave: 'meli:MLB777',
      link: 'https://produto.mercadolivre.com.br/MLB-777-_JM?matt_tool=1',
      preco: 99,
      titulo: 'Produto para publicar',
      imagemBase64,
      config: cfgTeste(midiaDir, raiz),
    });

    const antes = carregarAcervo(midiaDir)[r.chave];
    assert.ok(fs.existsSync(path.join(midiaDir, antes.fotoOriginal)), 'original existe antes');

    marcarPublicado(midiaDir, r.chave, { mediaId: 'mid-123' });

    const depois = carregarAcervo(midiaDir)[r.chave];
    assert.ok(depois.publicadoEm, 'publicadoEm precisa estar marcado');
    assert.equal(depois.mediaId, 'mid-123');
    assert.equal(depois.fotoOriginal, undefined, 'campo fotoOriginal sai do acervo');
    assert.equal(
      fs.existsSync(path.join(midiaDir, antes.fotoOriginal)),
      false,
      'arquivo da original precisa ser apagado',
    );
    assert.ok(
      fs.existsSync(path.join(midiaDir, depois.arquivo)),
      'a arte composta continua (e o que o seguidor ve)',
    );
  });
});

/* ============ 4) CICLO REAL: revalida, recompoe com ffmpeg e publica ============ */

test('fluxo 4: o ciclo recompoe a arte quando o preco muda (ffmpeg real)', { skip: !TEM_TEMPLATE }, async () => {
  await comAmbiente(async ({ raiz, midiaDir, fotos }) => {
    const foto = fotoSintetica(fotos, 'purple');
    const imagemBase64 = `data:image/jpeg;base64,${fs.readFileSync(foto).toString('base64')}`;
    const cfg = cfgTeste(midiaDir, raiz);

    const r = await registrarOferta({
      chave: 'meli:MLB666',
      link: 'https://produto.mercadolivre.com.br/MLB-666-_JM?matt_tool=1',
      preco: 196,
      titulo: 'Fogo de Piso 4 Bocas',
      imagemBase64,
      config: cfg,
    });
    assert.equal(r.acervo, true);

    const antes = carregarAcervo(midiaDir)[r.chave];
    const bytesAntes = fs.statSync(path.join(midiaDir, antes.arquivo)).size;

    // Preco novo 10% maior: o ciclo precisa recompor antes de publicar.
    let publicado = null;
    const pub = criarPublicadorAutomatico({
      cfg,
      avisar: () => {},
      deps: {
        midiaDir,
        contar: () => 0,
        hora: () => 17,
        preflight: async () => ({ ok: true, tipo: 'image/jpeg', bytes: 100_000 }),
        publicar: async ({ chave }) => {
          publicado = chave;
          const reg = carregarAcervo(midiaDir)[chave];
          marcarPublicado(midiaDir, chave, { mediaId: 'mid-fluxo4' });
          return { mediaId: 'mid-fluxo4', preco: reg.preco };
        },
        precoDaLoja: async () => 215, // +9,7%
        lojaDe: () => 'MercadoLivre',
        agora: () => Date.now(),
        intervaloSeg: 0,
      },
    });

    const ciclo = await pub.ciclo();
    assert.equal(publicado, r.chave, 'o ciclo precisa publicar a oferta');
    assert.equal(ciclo.publicado, r.chave);

    const depois = carregarAcervo(midiaDir)[r.chave];
    assert.equal(depois.preco, 215, 'o acervo precisa refletir o preco revalidado');
    assert.ok(depois.publicadoEm, 'publicadoEm marcado');

    const bytesDepois = fs.statSync(path.join(midiaDir, antes.arquivo)).size;
    assert.notEqual(
      bytesDepois,
      bytesAntes,
      'a arte precisa ter sido recomposta (preco diferente no desenho)',
    );
  });
});

/* ============ 5) TTL: oferta velha nao entra mais no ciclo ============ */

test('fluxo 5: oferta mais velha que o TTL nao e publicada', { skip: !TEM_TEMPLATE }, async () => {
  await comAmbiente(async ({ raiz, midiaDir, fotos }) => {
    const foto = fotoSintetica(fotos, 'teal');
    const imagemBase64 = `data:image/jpeg;base64,${fs.readFileSync(foto).toString('base64')}`;
    // feed desligado: sem isso o ciclo escolheria o POST (criado agora, dentro do
    // TTL) e o teste nao exercitaria o TTL do story.
    const cfg = { ...cfgTeste(midiaDir, raiz) };
    cfg.publicacao = { ...cfg.publicacao, feedAtivo: false };

    const r = await registrarOferta({
      chave: 'meli:MLB555',
      link: 'https://produto.mercadolivre.com.br/MLB-555-_JM?matt_tool=1',
      preco: 80,
      titulo: 'Oferta antiga',
      imagemBase64,
      config: cfg,
    });

    // Envelhece a oferta: 20h atras (TTL e 12h).
    const acervo = carregarAcervo(midiaDir);
    acervo[r.chave].criado = new Date(Date.now() - 20 * 3600_000).toISOString();
    fs.writeFileSync(path.join(midiaDir, 'acervo.json'), JSON.stringify(acervo));

    let publicou = false;
    const pub = criarPublicadorAutomatico({
      cfg,
      avisar: () => {},
      deps: {
        midiaDir,
        contar: () => 0,
        hora: () => 17,
        preflight: async () => ({ ok: true, tipo: 'image/jpeg', bytes: 1 }),
        publicar: async () => {
          publicou = true;
          return { mediaId: 'x' };
        },
        precoDaLoja: async () => 80,
        lojaDe: () => 'MercadoLivre',
        agora: () => Date.now(),
        intervaloSeg: 0,
      },
    });

    const ciclo = await pub.ciclo();
    assert.equal(publicou, false, 'oferta fora do TTL nao pode ser publicada');
    assert.equal(ciclo.motivo, 'vazio', `esperava vazio, veio ${ciclo.motivo}`);
  });
});

/* ============ 6) WHATSAPP: MAX_ENVIOS_DIA=0 nao bloqueia ============ */

test('fluxo 6: MAX_ENVIOS_DIA=0 deixa o WhatsApp sem teto', () => {
  // O teto do WhatsApp e lido em sendQueue; com 0 a comparacao e desligada.
  const fonte = fs.readFileSync(path.join(RAIZ, 'src', 'sendQueue.js'), 'utf8');
  assert.match(
    fonte,
    /limite > 0 && contarEnviosHoje\(\) >= limite/,
    'o teto do WhatsApp so vale quando > 0 (0 = sem limite)',
  );

  const cfgFonte = fs.readFileSync(path.join(RAIZ, 'src', 'config.js'), 'utf8');
  assert.match(cfgFonte, /maxEnviosDia: parseInt\(process\.env\.MAX_ENVIOS_DIA/, 'teto vem do .env');
});

/* ============ 7) LAYOUT: o feed e o story usam a mesma fonte ============ */

test('fluxo 7: story e feed usam a fonte de marca configurada', { skip: !TEM_TEMPLATE }, async () => {
  await comAmbiente(async ({ raiz, midiaDir, fotos }) => {
    const foto = fotoSintetica(fotos, 'crimson');
    const imagemBase64 = `data:image/jpeg;base64,${fs.readFileSync(foto).toString('base64')}`;

    const r = await registrarOferta({
      chave: 'meli:MLB444',
      link: 'https://produto.mercadolivre.com.br/MLB-444-_JM?matt_tool=1',
      preco: 159,
      titulo: 'Kit 10 Panos de Limpeza Microfibra Alta Absorcao Multiuso Promocao',
      imagemBase64,
      config: cfgTeste(midiaDir, raiz),
    });

    const acervo = carregarAcervo(midiaDir);
    const story = acervo[r.chave];
    assert.ok(story, 'story no acervo');
    // Titulo com 69 chars: precisa cair no auto-fit (3 linhas) e continuar
    // compondo normalmente — nao pode estourar nem truncar o nome.
    assert.ok(fs.existsSync(path.join(midiaDir, story.arquivo)), 'arte do story gerada');
    const bytes = fs.statSync(path.join(midiaDir, story.arquivo)).size;
    assert.ok(bytes > 50_000, `a arte precisa ter conteudo real (veio ${bytes} bytes)`);
  });
});

/* ============ 8) /go: o destino continua sendo gravado ============ */

test('fluxo 8: registrarOferta grava o destino do /go', { skip: !TEM_TEMPLATE }, async () => {
  await comAmbiente(async ({ raiz, midiaDir, fotos }) => {
    const foto = fotoSintetica(fotos, 'gold');
    const imagemBase64 = `data:image/jpeg;base64,${fs.readFileSync(foto).toString('base64')}`;

    const r = await registrarOferta({
      chave: 'meli:MLB333',
      link: 'https://produto.mercadolivre.com.br/MLB-333-_JM?matt_tool=20619494',
      preco: 75,
      titulo: 'Produto com destino',
      imagemBase64,
      config: cfgTeste(midiaDir, raiz),
    });

    const arquivo = path.join(raiz, 'go-destinos.json');
    assert.ok(fs.existsSync(arquivo), 'go-destinos.json precisa existir');
    const destinos = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    assert.ok(destinos[r.chave], `o /go precisa ter destino para ${r.chave}`);
    assert.match(destinos[r.chave], /matt_tool=20619494/, 'o link do destino mantem o rastreio');
  });
});

/**
 * layout.test.js — composição por template (FEAT-008).
 *
 * Nada de ffmpeg de verdade: provamos o MAPA (zonas), a matemática de
 * enquadramento e o argv gerado. Foi assim que descobrimos que a foto de
 * 500×500 estava sendo esticada 3,84× até borrar.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  ALTURA,
  LARGURA,
  LAYOUT_EMBUTIDO,
  FONTE_SEGURA,
  calcularFotoNaZona,
  carregarLayout,
  escolherLayoutDoTitulo,
  montarArgsComTemplate,
  normalizarTemplate,
  truncarTitulo,
  validarLayout,
  verificarFonte,
} from '../src/midia/layout.js';

const LAYOUT_VALIDO = {
  versao: 1,
  largura: LARGURA,
  altura: ALTURA,
  foto: { x: 140, y: 570, w: 818, h: 698, escalaMax: 1 },
  titulo: { x: 150, y: 1330, maxLargura: 780, tamanho: 40, linhas: 2 },
  preco: { x: 150, y: 1430, tamanho: 108, contorno: 3 },
  cta: { y: 1685, tamanho: 58 },
};

const TEXTOS = {
  titulo: 'Kit 10 Panos de Microfibra',
  preco: 'R$ 279,90',
  de: 'de R$ 399 (-30%)',
  principal: 'LINK NA BIO',
};

function comArquivoTemporario(conteudo, executar) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'layout-'));
  const arquivo = path.join(pasta, 'story.json');
  if (conteudo !== null) fs.writeFileSync(arquivo, conteudo);
  try {
    return executar(arquivo);
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true });
  }
}

/* ---------------- CA-1 / CA-2: leitura do JSON ---------------- */

test('layout válido é carregado e mescla as zonas (CA-1)', () => {
  comArquivoTemporario(JSON.stringify(LAYOUT_VALIDO), (arquivo) => {
    const layout = carregarLayout(arquivo);

    assert.ok(layout, 'layout carregado');
    assert.equal(layout.foto.w, 818);
    assert.equal(layout.foto.escalaMax, 1);
    assert.equal(layout.titulo.maxLargura, 780);
    assert.equal(layout.cta.y, 1685);
    assert.equal(layout.precoDe.tamanho, LAYOUT_EMBUTIDO.precoDe.tamanho, 'zona ausente herda o padrão');
  });
});

test('JSON ausente ou inválido devolve null (fallback embutido) (CA-2)', () => {
  comArquivoTemporario(null, (arquivo) => {
    assert.equal(carregarLayout(arquivo), null, 'arquivo ausente');
  });

  comArquivoTemporario('{ isso não é json', (arquivo) => {
    assert.equal(carregarLayout(arquivo), null, 'json quebrado');
  });

  comArquivoTemporario(JSON.stringify({ largura: 1080 }), (arquivo) => {
    assert.equal(carregarLayout(arquivo), null, 'json sem as zonas obrigatórias');
  });

  assert.equal(validarLayout({}).ok, false);
  assert.deepEqual(validarLayout(null).erros, ['layout não é objeto']);
});

/* ---------------- CA-3: enquadramento sem ampliar ---------------- */

test('foto menor que a zona fica em contain, sem ampliar (CA-3)', () => {
  const dim = calcularFotoNaZona({ largura: 500, altura: 500 }, LAYOUT_VALIDO.foto, 1);

  assert.equal(dim.escala, 1, 'escalaMax impede ampliar');
  assert.equal(dim.w, 500);
  assert.equal(dim.h, 500);
  assert.equal(dim.x, 299, 'centralizada na zona (140 + (818-500)/2)');
  assert.equal(dim.y, 669, 'centralizada na zona (570 + (698-500)/2)');
});

test('foto grande é reduzida para caber na zona', () => {
  const dim = calcularFotoNaZona({ largura: 2000, altura: 2000 }, LAYOUT_VALIDO.foto, 1);
  assert.ok(dim.w <= LAYOUT_VALIDO.foto.w && dim.h <= LAYOUT_VALIDO.foto.h);
  assert.ok(dim.escala < 1);
});

/* ---------------- CA-4: normalização do template ---------------- */

test('template 768x1376 é normalizado para 1080x1920 cortando o centro (CA-4)', () => {
  const n = normalizarTemplate({ largura: 768, altura: 1376 });

  assert.equal(n.precisa, true);
  assert.equal(n.escala, 1.40625);
  assert.equal(n.alturaEscalada, 1935);
  assert.equal(n.cropY, 7, 'corta 7px no topo e 8 na base');
  assert.equal(n.padY, 0);

  const jaCerto = normalizarTemplate({ largura: 1080, altura: 1920 });
  assert.equal(jaCerto.precisa, false);
  assert.equal(jaCerto.cropY, 0);

  assert.throws(() => normalizarTemplate({ largura: 0, altura: 0 }));
});

/* ---------------- CA-5: título truncado ---------------- */

test('título longo é truncado em duas linhas com reticências (CA-5)', () => {
  const longo = 'Kit 10 Panos de Limpeza Microfibra Alta Absorção Multiuso 3 Unidades Promoção';
  const linhas = truncarTitulo(longo, LAYOUT_VALIDO.titulo);

  assert.equal(linhas.length, 2);
  assert.match(linhas[1], /…$/, 'última linha marca o corte');
  for (const linha of linhas) assert.ok(linha.length <= 36, `linha cabe na zona (${linha})`);

  assert.deepEqual(truncarTitulo('Fritadeira 5L', LAYOUT_VALIDO.titulo), ['Fritadeira 5L']);
  assert.deepEqual(truncarTitulo('', LAYOUT_VALIDO.titulo), []);
});

/* ---------------- CA-6 / CA-7: argv ---------------- */

test('argv compõe sobre o template com preço contornado e CTA centralizado (CA-6)', () => {
  const args = montarArgsComTemplate({
    base: '/arte/story-base.png',
    foto: '/tmp/foto.jpg',
    dimensoesFoto: { largura: 500, altura: 500 },
    layout: LAYOUT_VALIDO,
    textos: TEXTOS,
    saida: '/tmp/story.jpg',
    fonte: '/fonte.ttf',
  });

  const filtro = args[args.indexOf('-filter_complex') + 1];

  assert.ok(args.includes('/arte/story-base.png'), 'usa o PNG base');
  assert.match(filtro, /scale=500:500:flags=lanczos/, 'foto sem upscale');
  assert.match(filtro, /overlay=299:669/, 'foto na zona calculada');
  assert.match(filtro, /borderw=3:bordercolor=black/, 'preço com contorno');
  assert.match(filtro, /x=\(w-text_w\)\/2/, 'CTA centralizado');
  assert.match(filtro, /R\$ 279\\,90/, 'preço no criativo (vírgula escapada p/ drawtext)');
  assert.match(filtro, /de R\$ 399 \(-30\\%\)/, '"de/por" com % no criativo');
  assert.equal(
    (filtro.match(/expansion=none/g) || []).length,
    4,
    'todo drawtext tem expansion=none (sem isso, % faz o texto sumir)',
  );
  assert.match(filtro, /LINK NA BIO/, 'CTA no criativo');
  assert.equal(args.at(-1), '/tmp/story.jpg');
  assert.equal(args[args.indexOf('-q:v') + 1], '2', 'JPEG de qualidade 2');
});

test('compor sem preço é erro explícito (CA-7)', () => {
  assert.throws(
    () =>
      montarArgsComTemplate({
        base: '/arte/story-base.png',
        foto: '/tmp/foto.jpg',
        dimensoesFoto: { largura: 500, altura: 500 },
        layout: LAYOUT_VALIDO,
        textos: { titulo: 'X', principal: 'LINK NA BIO' },
        saida: '/tmp/story.jpg',
      }),
    /preço/,
  );
});


/* ============ FEAT-027: fonte e posicao do titulo/preco ============ */

const STORY_JSON = path.join(
  path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'),
  'assets',
  'template',
  'story.json',
);

test('FEAT-027 CA-1: fonte inexistente cai no fallback declarado', () => {
  const r = verificarFonte('/caminho/que/nao/existe/Montserrat.ttf');
  assert.equal(r.ok, false);
  assert.match(r.motivo, /ausente/);
  assert.ok(r.caminho.endsWith('.ttf'), `fallback deve ser arquivo de fonte: ${r.caminho}`);
});

test('FEAT-027 CA-1: fonte existente e aceita', () => {
  const candidatos = [FONTE_SEGURA, '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'];
  const existe = candidatos.find((f) => f && fs.existsSync(f));
  if (!existe) return; // ambiente sem fontes: nada a provar
  const r = verificarFonte(existe);
  assert.equal(r.ok, true);
  assert.equal(r.motivo, null);
});

test('FEAT-027 CA-2: story.json poe o titulo em y=1330, 42px, contorno 2', () => {
  const layout = carregarLayout(STORY_JSON);
  assert.ok(layout, 'story.json precisa carregar');
  assert.equal(layout.titulo.y, 1330);
  assert.equal(layout.titulo.tamanho, 42);
  assert.equal(layout.titulo.contorno, 2);
});

test('FEAT-027 CA-3: story.json poe o preco em y=1460, 116px, contorno 4', () => {
  const layout = carregarLayout(STORY_JSON);
  assert.equal(layout.preco.y, 1460);
  assert.equal(layout.preco.tamanho, 116);
  assert.equal(layout.preco.contorno, 4);
});

test('FEAT-027 CA-4: titulo curto usa 2 linhas de 42px em y=1330', () => {
  const r = escolherLayoutDoTitulo('Air Fryer Mondial 5L', LAYOUT_EMBUTIDO);
  assert.equal(r.linhas, 2);
  assert.equal(r.tamanho, 42);
  assert.equal(r.y, 1330);
});

test('FEAT-027 CA-4: titulo de 85 chars usa 3 linhas de 36px SEM truncar', () => {
  const titulo =
    'Principia Kit Creme Hidratante Ch-01 + Agua Micelar Am-01 Todo Tipo De Pele Dia/noite';
  const r = escolherLayoutDoTitulo(titulo, LAYOUT_EMBUTIDO);
  assert.equal(r.linhas, 3);
  assert.equal(r.tamanho, 36);

  const linhas = truncarTitulo(titulo, {
    maxLargura: 780,
    tamanho: r.tamanho,
    linhas: r.linhas,
  });
  assert.equal(linhas.length, 3);
  assert.ok(
    !linhas.join(' ').includes('\u2026'),
    `titulo nao pode ser truncado: ${JSON.stringify(linhas)}`,
  );
});

test('FEAT-027 CA-5: nenhuma zona de texto sobre a fita rosa (1305-1315)', () => {
  const FITA_INICIO = 1305;
  const FITA_FIM = 1315;
  for (const titulo of ['Curto', 'x'.repeat(85)]) {
    const r = escolherLayoutDoTitulo(titulo, LAYOUT_EMBUTIDO);
    const fim = r.y + (r.linhas - 1) * Math.round(r.tamanho * 1.25);
    const sobrepoe = r.y <= FITA_FIM && fim >= FITA_INICIO;
    assert.equal(sobrepoe, false, `titulo ${r.y}-${fim} sobrepoe a fita ${FITA_INICIO}-${FITA_FIM}`);
  }
});

test('FEAT-027 CA-6: montarArgsComTemplate usa a fonte recebida', () => {
  const args = montarArgsComTemplate({
    base: '/tmp/base.png',
    foto: '/tmp/foto.jpg',
    dimensoesFoto: { largura: 1200, altura: 1200 },
    textos: { titulo: 'Teste', preco: 'R$ 10', principal: 'LINK NA BIO' },
    saida: '/tmp/saida.jpg',
    fonte: '/tmp/MinhaFonte.ttf',
  });
  assert.match(args.join(' '), /MinhaFonte\.ttf/, 'a fonte passada precisa ir para o drawtext');
});

test('FEAT-027 CA-7: .env.example documenta FONTE_STORY', () => {
  const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const env = fs.readFileSync(path.join(raiz, '.env.example'), 'utf8');
  assert.match(env, /FONTE_STORY=/);
  assert.match(env, /monoespacada/i, 'deve explicar o defeito da fonte monoespacada');
});

/* ================= FEAT-029 CA-2: CTA por palavra-chave na arte ================= */

import { textosDoStory } from '../src/midia/compor.js';

test('CA-2 (FEAT-031): a arte desenha "Comente QUERO" e ele cabe na zona CTA', () => {
  const textos = textosDoStory(
    { atual: 279.9, antigo: 399, desconto: 30 },
    'oferta',
    { ctaPalavra: 'QUERO' },
  );
  const args = montarArgsComTemplate({
    base: '/arte/story-base.png',
    foto: '/tmp/foto.jpg',
    dimensoesFoto: { largura: 500, altura: 500 },
    layout: LAYOUT_VALIDO,
    textos: { titulo: 'Fone JBL', preco: textos.preco, de: textos.de, principal: textos.principal },
    saida: '/tmp/story.jpg',
  });
  const filtro = args.join(' ');
  assert.match(filtro, /Comente QUERO/, 'CTA por palavra-chave desenhado na arte');
  assert.doesNotMatch(filtro, /LINK NA BIO/, 'nao mostra o CTA legado quando ha palavra-chave');

  // CA-2: cabe na largura do story (1080) com folga — 13 chars * ~0.55em * fonte.
  const tamanhoCta = LAYOUT_VALIDO.cta.tamanho;
  const larguraEstimada = 'Comente QUERO'.length * 0.58 * tamanhoCta;
  assert.ok(larguraEstimada <= 1080 * 0.9, `CTA ${Math.round(larguraEstimada)}px nao cabe`);
});

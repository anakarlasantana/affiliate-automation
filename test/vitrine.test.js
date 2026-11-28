/**
 * vitrine.test.js — vitrine sem ancora nao vira produto aleatorio (FEAT-022 · CA-1..CA-3, CA-5).
 *
 * O caso real: cupom do Promobit gerou link para um case Starlink escolhido ao
 * acaso (primeiro MLB do HTML da vitrine). Em 6h, 31 ofertas de vitrine e
 * NENHUMA com token ref.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { linkDaVitrinePropria } from '../src/affiliates/mercadolivre.js';
import { textoCitaProduto } from '../src/midia/bloqueio-oferta.js';

const SOCIAL = 'jn202602020924';
const AFF = '20619494';

/* ============ CA-1 / CA-5: link da vitrine propria ============ */

test('CA-1: gera link da vitrine propria com tracking', () => {
  const link = linkDaVitrinePropria({ affiliateId: AFF, socialId: SOCIAL });

  assert.ok(link, 'precisa devolver URL');
  assert.match(link, new RegExp(`/social/${SOCIAL}`), 'usa a vitrine configurada');
  assert.match(link, new RegExp(`matt_tool=${AFF}`), 'carrega o tracking (CA-5)');
});

/* ============ CA-3: sem vitrine configurada ============ */

test('CA-3: sem MELI_SOCIAL_ID devolve null (nao publica link fake)', () => {
  assert.equal(linkDaVitrinePropria({ affiliateId: AFF, socialId: '' }), null);
  assert.equal(linkDaVitrinePropria({ affiliateId: '', socialId: SOCIAL }), null);
});

/* ============ CA-2: quando o produto do link casa com o texto ============ */

test('CA-2: produto do link casando com o texto dispensa a vitrine', () => {
  const casa = textoCitaProduto(
    'Case Starlink Mini com desconto — R$ 189,90',
    'Case Starlink Mini Super IMS 88mm',
  );
  assert.equal(casa, true, 'com match, o link do produto e usado');
});

test('CA-1: o cupom real do Promobit NAO casa com o produto do link', () => {
  // caso de 28/11: texto de cupom, produto extraido aleatorio da vitrine
  const casa = textoCitaProduto(
    'CUPOM NA MÃO pra garantir aquele alívio no carrinho',
    'Case Starlink Mini Super IMS 88mm Slim Ultra Fixação',
  );
  assert.equal(casa, false, 'sem match -> vitrine propria');
});

/* ============ CA-5: a origem do link e auditavel ============ */

test('CA-5: a funcao e pura e nao depende de rede', () => {
  // Duas chamadas seguidas devolvem o mesmo link (sem I/O, sem efeito)
  const a = linkDaVitrinePropria({ affiliateId: AFF, socialId: SOCIAL });
  const b = linkDaVitrinePropria({ affiliateId: AFF, socialId: SOCIAL });
  assert.equal(a, b);
});

/* ===== FEAT-025: cupom sem produto aponta para a vitrine ===== */

test('CA-3: cupom sem produto usa a vitrine propria, nunca o produto extraido', () => {
  const doCupom = { socialId: 'jn20260202092403', affiliateId: '20619494', aplicar: (u) => u };
  const link = linkDaVitrinePropria(doCupom);

  assert.ok(link, 'com as duas credenciais a vitrine e montada');
  assert.match(link, /mercadolivre\.com\.br\/social\/jn20260202092403/);
  // Nao pode ser URL de produto: o defeito era publicar um MLB aleatorio.
  assert.doesNotMatch(link, /MLB-?\d+/);
  assert.doesNotMatch(link, /\/p\/MLB/);
});

test('CA-4: sem MELI_SOCIAL_ID o cupom e descartado (sem link sem rastreio)', () => {
  assert.equal(linkDaVitrinePropria({ socialId: '', affiliateId: '20619494' }), null);
  assert.equal(linkDaVitrinePropria({ socialId: 'jn1', affiliateId: '' }), null);
});

test('CA-6: o .env.example documenta MELI_SOCIAL_ID como destino do cupom', () => {
  const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const env = fs.readFileSync(path.join(raiz, '.env.example'), 'utf8');
  assert.match(env, /MELI_SOCIAL_ID/);
  assert.match(env, /cupom/i, 'o comentario deve explicar o papel no cupom sem produto');
});

test('CA-7: o /go do cupom grava a vitrine, nao o produto aleatorio', async () => {
  // Fluxo real: app.js chama registrarOferta({ link: linkFinal || meuLink }).
  // No cupom sem produto `linkFinal` e a vitrine; sem esta troca o link curto
  // levava ao produto que o mergulhador achou -- o "post fake" de 28/11.
  const { registrarOferta } = await import('../src/oferta.js');
  const { carregarDestinos } = await import('../src/redirecionador.js');
  const os = await import('node:os');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'go-cupom-'));
  try {
    const vitrine = 'https://www.mercadolivre.com.br/social/jn20260202092403?matt_tool=20619494';
    const produto = 'https://produto.mercadolivre.com.br/MLB-4032179193-_JM?matt_tool=20619494';

    await registrarOferta({
      chave: 'meli-MLB4032179193',
      link: vitrine, // <- o que o app passa para cupom (linkFinal)
      preco: 79,
      titulo: 'Novo cupom no Meli',
      imagemBase64: null,
      deps: { midiaDir: path.join(dir, 'midia'), dataDir: dir },
    });

    const destinos = carregarDestinos(path.join(dir, 'go-destinos.json'));
    assert.equal(destinos['meli-MLB4032179193'], vitrine, 'o /go deve apontar para a vitrine');
    assert.notEqual(destinos['meli-MLB4032179193'], produto, 'nunca para o produto aleatorio');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CA-7: o app.js passa linkFinal (e nao meuLink) para o registrarOferta', () => {
  // O teste anterior prova o redirecionador; este prova a LIGACAO no app.
  // Sem ela, o /go do cupom continuava caindo no produto aleatorio.
  const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const fonte = fs.readFileSync(path.join(raiz, 'src', 'app.js'), 'utf8');

  const bloco = fonte.match(/const registro = await registrarOferta\(\{[\s\S]*?\}\);/);
  assert.ok(bloco, 'chamada de registrarOferta nao encontrada em app.js');
  assert.match(
    bloco[0],
    /link:\s*linkFinal\s*\|\|\s*meuLink/,
    'registrarOferta deve receber linkFinal (vitrine no cupom), nao apenas meuLink',
  );
});

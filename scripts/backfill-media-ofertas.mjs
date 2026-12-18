#!/usr/bin/env node
/**
 * backfill-media-ofertas.mjs — reconstrói `media_ofertas` a partir do acervo (FEAT-031).
 *
 * POR QUE existe: o vínculo `media_id -> oferta` (FEAT-029) não era gravado em
 * produção por causa da guarda de teste em `publicacao.js`. As publicações que
 * já estão no ar têm `mediaId` no acervo (`data/midia/acervo.json`), então dá
 * para reconstruir o índice e o comentário 'QUERO' passa a achar o produto.
 *
 * Uso:
 *   node scripts/backfill-media-ofertas.mjs            # só relatório (seco)
 *   node scripts/backfill-media-ofertas.mjs --apply    # grava no banco
 */
import fs from 'node:fs';
import config from '../src/config.js';

const aplicar = process.argv.includes('--apply');
const arquivo = `${config.publicacao.midiaDir.replace(/\/+$/, '')}/acervo.json`;

let acervo = {};
try {
  acervo = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
} catch {
  console.log(`SKIP · sem acervo em ${arquivo}`);
  process.exit(0);
}

let gravadas = 0;
let ignoradas = 0;
let publicadas = 0;

for (const [chave, registro] of Object.entries(acervo)) {
  if (!registro?.publicadoEm || !registro?.mediaId) continue;
  publicadas += 1;
  if (aplicar) {
    const mod = await import('../src/database.js');
    const dados = mod.derivarMediaOfertaDoAcervo(chave, registro, {
      storyTtlHoras: config.publicacao.storyTtlHoras,
    });
    if (dados && mod.registrarMediaOferta(dados)) gravadas += 1;
    else ignoradas += 1;
  }
}

console.log(
  `acervo: ${Object.keys(acervo).length} entradas · ${publicadas} publicadas com mediaId` +
    (aplicar ? ` · ${gravadas} gravadas · ${ignoradas} ignoradas` : ' · (seco; use --apply para gravar)'),
);

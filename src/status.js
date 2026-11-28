/**
 * status.js — Mostra a fila de envio atual e as lojas sem credencial.
 * Uso: npm run status
 */
import fs from 'node:fs';
import path from 'node:path';
import config, { DATA_DIR, inicioDoDiaOperacional } from './config.js';
import { resumoLojas } from './affiliates/index.js';
import { contarEnviosHoje, contarOrigemDasFotos } from './database.js';
import { carregarAcervo } from './midia/acervo.js';
import { quota as quotaInstagram } from './canais/instagram.js';
import { secaoInstagram } from './status-ig.js';

/** Lê o último bloqueio persistido pelo ciclo automático (se houver). */
function lerBloqueioIg() {
  try {
    return JSON.parse(
      fs.readFileSync(
        path.join(config.publicacao.midiaDir, 'ig-bloqueio.json'),
        'utf8',
      ),
    );
  } catch {
    return null;
  }
}

/** Monta as linhas do Instagram com os dados reais (quota é read-only). */
async function linhasDoInstagram() {
  let quotaAtual = null;
  try {
    quotaAtual = await quotaInstagram(config.instagram);
  } catch {
    quotaAtual = null;
  }
  return secaoInstagram({
    acervo: carregarAcervo(config.publicacao.midiaDir),
    quota: quotaAtual,
    limiteDia: config.publicacao.maxStoriesDia,
    bloqueio: lerBloqueioIg(),
    desde: inicioDoDiaOperacional(),
  });
}

/** Caminho absoluto (config): funciona mesmo rodando de outro diretorio. */
const caminho = path.join(DATA_DIR, 'fila-status.json');

/**
 * O .env foi carregado?
 *
 * POR QUE: o `dotenv` resolve o caminho pelo CWD. Rodando `npm run status`
 * fora de /opt/affiliate-automation (ex.: via `sudo -u affiliate npm run status`
 * sem `cd`), nada e carregado -- e o relatorio passa a mostrar "Lojas ATIVAS:
 * nenhuma", todas as credenciais faltando e quota indisponivel, como se a
 * configuracao estivesse quebrada.
 *
 * @returns {boolean}
 */
function envCarregado() {
  // Qualquer credencial de loja no config indica que o .env foi lido.
  return Boolean(
    config?.afiliados?.mercadolivre?.affiliateId ||
      config?.afiliados?.shopee?.appId ||
      config?.instagram?.token,
  );
}

function mostrarLojasSemCredencial() {
  if (!envCarregado()) {
    console.log('   AVISO: .env NAO carregado - rode de dentro do projeto (cd /opt/affiliate-automation); os numeros de loja/quota acima podem estar errados.');
  }
  const lojas = resumoLojas();
  const ativas = lojas.filter((l) => l.ativa);
  const inativas = lojas.filter((l) => !l.ativa);
  console.log(`   Lojas ATIVAS: ${ativas.length ? ativas.map((l) => l.loja).join(', ') : 'nenhuma'}`);
  if (inativas.length) {
    console.log('   ⏳ FALTAM CREDENCIAIS (ofertas dessas lojas são ignoradas):');
    for (const { loja, faltantes } of inativas) {
      console.log(`        • ${loja} → ${faltantes.join(', ')}`);
    }
  }
}

if (!fs.existsSync(caminho)) {
  console.log('Sem dados de status ainda (o app precisa rodar ao menos uma vez).');
  console.log((await linhasDoInstagram()).join('\n'));
  mostrarLojasSemCredencial();
  process.exit(0);
}

const s = JSON.parse(fs.readFileSync(caminho, 'utf8'));
// Contagem lida DIRETO do banco: o JSON pode estar defasado e, antes, somava
// 2 registros por oferta (URL + chave do produto).
const enviadasHoje = contarEnviosHoje();
console.log(`\n📦 FILA DE ENVIO — atualizado em ${s.atualizadoEm}`);
console.log(`   Enviadas hoje: ${enviadasHoje}`);
if (s.pausada) console.log(`   ⛔ Pausada: ${s.pausada}`);
if (s.proximoEnvioSegundos) console.log(`   Proximo envio em ~${s.proximoEnvioSegundos}s`);

if (!s.pendentes || s.pendentes.length === 0) {
  console.log('   Fila vazia. Nada aguardando envio.');
} else {
  console.log(`   ${s.pendentes.length} oferta(s) aguardando:`);
  for (const p of s.pendentes) {
    console.log(`     ${p.posicao}. [${p.loja}] ${p.titulo}`);
  }
}

// Saúde da cascata de imagem: de onde veio a foto de cada oferta enfileirada.
// `placeholder` alto = oferta saiu sem foto real (investigue loja/URL).
const origens = contarOrigemDasFotos();
if (origens.length) {
  const total = origens.reduce((s, o) => s + o.total, 0);
  const comFotoReal = origens.filter((o) => o.origem !== 'placeholder').length;
  console.log(`\n🖼️  FOTO DAS OFERTAS NA FILA (${total} enfileiradas)`);
  for (const { origem, total: n } of origens) {
    const pct = Math.round((n / total) * 100);
    console.log(`     ${String(pct).padStart(3)}%  ${origem} (${n})`);
  }
  console.log(
    comFotoReal === origens.length
      ? '   ✅ Todas com foto real (nenhum placeholder).'
      : `   ⚠️  ${origens.length - comFotoReal} origem(ns) degradada(s) — oferta sem foto do produto.`
  );
}

console.log((await linhasDoInstagram()).join('\n'));
mostrarLojasSemCredencial();
console.log('');

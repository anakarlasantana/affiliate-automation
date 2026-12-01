#!/usr/bin/env node
/**
 * ensaiar-story.mjs — ensaio local ponta a ponta, SEM publicar nada.
 *
 * Faz o caminho real do app (expandir → mergulhar → converter), baixa a foto do
 * produto, compõe o story 9:16 e grava em `data/midia`. No fim imprime o link
 * curto e a URL pública que a Meta usaria — nada sai para o Instagram.
 *
 * Uso:
 *   npm run ensaiar -- <url> --preco 199 [--destino grupo|oferta]
 */
import fs from 'node:fs';
import path from 'node:path';

import config from '../src/config.js';
import {
  desembrulharAfiliadoRedirecionador,
  desembrulharVerificacaoMeli,
  expandirLink,
  extrairImagemDaLoja,
  extrairImagemProduto,
  sanitizarUrl,
} from '../src/linkResolver.js';
import {
  chaveProduto,
  converterParaAfiliado,
  paramsRemoverPara,
  resolverMergulhador,
} from '../src/affiliates/index.js';
import { comporStory, textosDoStory } from '../src/midia/compor.js';
import { nomeDaMidia } from '../src/midia/quadro.js';
import {
  carregarLayout,
  comporComTemplate,
  escolherLayoutDoTitulo,
  resolveFonte,
} from '../src/midia/layout.js';
import { dimensoesImagem } from '../src/imagem.js';
import { registrarDestino } from '../src/redirecionador.js';
import { registrarNoAcervo } from '../src/midia/acervo.js';

const args = process.argv.slice(2);
const url = args.find((a) => /^https?:\/\//.test(a));
const opcao = (nome, padrao) => {
  const i = args.indexOf(`--${nome}`);
  return i >= 0 ? args[i + 1] : padrao;
};

const precoNum = Number(opcao('preco', NaN));
const destino = opcao('destino', config.publicacao.goDestino || 'grupo');

if (!url) {
  console.error('uso: npm run ensaiar -- <url> --preco 199 [--destino grupo|oferta]');
  process.exit(1);
}
if (!Number.isFinite(precoNum) || precoNum <= 0) {
  console.error('informe --preco: sem preço o story NÃO é publicado (regra do projeto)');
  process.exit(1);
}

console.log(`\n=== ENSAIO · nada é publicado ===\nurl: ${url}\n`);

const expandida = desembrulharAfiliadoRedirecionador(
  desembrulharVerificacaoMeli(await expandirLink(url)),
);
let alvo = sanitizarUrl(expandida, paramsRemoverPara(expandida));

const mergulhador = resolverMergulhador(alvo);
if (mergulhador) {
  const produto = await mergulhador.extrair(expandida);
  if (produto) {
    alvo = produto === expandida ? alvo : sanitizarUrl(produto, paramsRemoverPara(produto));
  }
}

const chave = chaveProduto(alvo);
const conv = await converterParaAfiliado(alvo, expandida);
const chaveUrl = String(chave || '').replace(/[^A-Za-z0-9_-]/g, '-');

console.log(`produto    : ${alvo}`);
console.log(`chave      : ${chave || '(sem identidade)'}`);
console.log(`loja       : ${conv.loja}`);
console.log(`nosso link : ${conv.meuLink || `DESCARTADA (${conv.motivo})`}`);

if (!conv.meuLink) {
  console.error('\nSem link de afiliado não há story — é a regra nº 1 do projeto.');
  process.exit(2);
}

const imagem = (await extrairImagemProduto(alvo)) || (await extrairImagemDaLoja(alvo));
if (!imagem) {
  console.error('\nSem foto do produto: publicaria placeholder. Ensaio abortado.');
  process.exit(3);
}

const textos = textosDoStory({ atual: precoNum, antigo: null, desconto: null }, destino);
if (!textos) {
  console.error('\nPreço inválido para o criativo.');
  process.exit(4);
}

const pasta = config.publicacao.midiaDir;
fs.mkdirSync(pasta, { recursive: true });

const buffer = Buffer.from(String(imagem.base64).split(',')[1] || '', 'base64');
const origem = path.join(pasta, `.origem-${process.pid}.jpg`);
fs.writeFileSync(origem, buffer);

const nomeSaida = nomeDaMidia(buffer);
const saida = path.join(pasta, nomeSaida);

// Com o template da marca presente, compõe por cima da arte; senão, layout embutido.
const layout = carregarLayout(path.join(config.caminhos.root, 'assets/template/story.json'));
const baseTemplate = path.join(config.caminhos.root, 'assets/template/story-base.png');
const dimensoes = dimensoesImagem(buffer);

// FEAT-027: o ensaio precisa mostrar o TITULO (antes ia vazio) — e medir a
// fonte e as posicoes, que e o gate local antes de qualquer deploy.
// `--titulo` permite ensaiar com um nome longo real; sem ele, usa a chave.
const argTitulo = process.argv.find((a, i) => process.argv[i - 1] === '--titulo');
const tituloEnsaio = String(argTitulo || chave || 'Produto').slice(0, 120);

let layoutUsado = 'embutido';
if (layout && fs.existsSync(baseTemplate) && dimensoes) {
  const auto = escolherLayoutDoTitulo(tituloEnsaio, carregarLayout(baseTemplate.replace('story-base.png', 'story.json')) || layout);
  await comporComTemplate({
    base: baseTemplate,
    foto: origem,
    dimensoesFoto: dimensoes,
    layout,
    textos: {
      titulo: tituloEnsaio,
      preco: textos.preco,
      de: textos.de,
      principal: textos.principal,
    },
    saida,
  });
  layoutUsado = 'template';

  const fonte = resolveFonte();
  console.log(`\n--- MEDICOES DO CRIATIVO (gate local) ---`);
  console.log(`fonte      : ${fonte}${fs.existsSync(fonte) ? ' (existe)' : ' (FALTANDO!)'}`);
  console.log(`tamanho    : ${dimensoes.largura}x${dimensoes.altura} (foto de origem)`);
  console.log(`titulo     : ${auto.linhas} linha(s) de ${auto.tamanho}px em y=${auto.y}`);
  console.log(`preco      : ${layout.preco.tamanho}px em y=${auto.precoY}`);
  console.log(`De R$      : ${layout.precoDe.tamanho}px em y=${auto.deY}`);
  console.log(`CTA        : ${layout.cta.tamanho}px em y=${layout.cta.y}`);
} else {
  await comporStory({ entrada: origem, saida, textos });
}
// FEAT-026: destino da foto original, resolvido antes do rmSync abaixo.
let fotoOriginal = `orig-${nomeSaida}`;

// Copia a original ANTES de apagar a temporaria (FEAT-026).
try {
  fs.copyFileSync(origem, path.join(pasta, fotoOriginal));
} catch {
  fotoOriginal = null;
}
fs.rmSync(origem, { force: true });

const base = config.publicacao.baseUrl || `http://127.0.0.1:${config.publicacao.porta}`;
const curto = `${(config.publicacao.goBaseUrl || base).replace(/\/+$/, '')}/go/${chaveUrl}`;

// Guarda o destino para o servidor conseguir redirecionar /go/<chave>.
const arquivoDestinos = path.join(config.caminhos.data, 'go-destinos.json');
registrarDestino(arquivoDestinos, chaveUrl, conv.meuLink);

// Guarda a mídia no acervo: o nome do arquivo é hash, então o CLI de publicação
// não teria como saber de qual oferta ele é.
// FEAT-026: guarda a foto ORIGINAL igual ao pipeline real. Sem ela o ensaio nao
// reproduz o caminho de revalidacao de preco (o `registrarOferta` faz o mesmo).
const acervo = registrarNoAcervo(pasta, chaveUrl, {
  arquivo: nomeSaida,
  link: conv.meuLink,
  preco: precoNum,
  titulo: tituloEnsaio,
  ...(fotoOriginal ? { fotoOriginal } : {}),
});

console.log(`imagem     : ${imagem.origem} (${Math.round(buffer.length / 1024)} KB)`);
console.log(`layout     : ${layoutUsado}`);
console.log(`story gerado: ${saida}`);
console.log(`URL p/ Meta : ${base}/midia/${nomeSaida}`);
console.log(`link curto  : ${curto}`);
console.log(`destino     : registrado em ${arquivoDestinos}`);
console.log(`acervo      : ${Object.keys(acervo).length} chave(s) em ${pasta}/acervo.json`);
console.log(`textos      : ${textos.preco}${textos.de ? ` · ${textos.de}` : ''} · ${textos.principal} · ${textos.apoio}`);
console.log('\nConfira a imagem e, se estiver boa, o story está pronto para o deploy.\n');

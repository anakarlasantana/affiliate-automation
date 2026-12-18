/**
 * recompor.js — refaz a arte com o preco do momento (FEAT-026).
 *
 * POR QUE existe: o preco fica queimado na imagem no instante da captura. Se a
 * revalidacao descobre que ele mudou (2-30%), publicar a arte antiga seria
 * entregar numero errado. Aqui a mesma foto original volta ao compositor com o
 * preco novo.
 *
 * O nome do arquivo e o hash da FOTO, entao recompor sobrescreve a composta —
 * nao sobra arquivo orfao no disco.
 */
import fs from 'node:fs';
import path from 'node:path';

import config from '../config.js';
import { registrarNoAcervo } from '../midia/acervo.js';
import { textosDoStory } from '../midia/compor.js';
import { carregarLayout, comporComTemplate } from '../midia/layout.js';
import { dimensoesImagem } from '../imagem.js';

/**
 * Refaz o criativo de uma chave com um preco novo.
 *
 * @param {{
 *   midiaDir: string,
 *   chave: string,
 *   registro: {arquivo?:string, fotoOriginal?:string, titulo?:string, link?:string},
 *   preco: number,
 *   deps?: {compor?:Function, layout?:object, base?:string},
 * }} opcoes
 * @returns {Promise<{ok:boolean, arquivo:string|null, motivo:string|null}>}
 */
export async function recomporStory({ midiaDir, chave, registro = {}, preco, deps = {} }) {
  const fotoOriginal = registro.fotoOriginal ? path.join(midiaDir, registro.fotoOriginal) : null;
  if (!fotoOriginal || !fs.existsSync(fotoOriginal)) {
    return { ok: false, arquivo: null, motivo: 'sem-original' };
  }

  const base = deps.base || path.join(config.caminhos.root, 'assets/template/story-base.png');
  if (!fs.existsSync(base)) {
    return { ok: false, arquivo: null, motivo: 'sem-template' };
  }

  const layout =
    deps.layout || carregarLayout(path.join(config.caminhos.root, 'assets/template/story.json'));
  if (!layout) {
    return { ok: false, arquivo: null, motivo: 'sem-layout' };
  }

  const foto = fs.readFileSync(fotoOriginal);
  const dimensoes = dimensoesImagem(foto);
  if (!dimensoes) {
    return { ok: false, arquivo: null, motivo: 'foto-invalida' };
  }

  const textos = textosDoStory(
    { atual: Number(preco), antigo: null, desconto: null },
    config.publicacao.goDestino || 'grupo',
    { ctaPalavra: config.publicacao.ctaPalavra },
  );
  if (!textos) return { ok: false, arquivo: null, motivo: 'sem-preco' };

  const compor = deps.compor || comporComTemplate;
  const saida = path.join(midiaDir, registro.arquivo);

  try {
    await compor({
      base,
      foto: fotoOriginal,
      dimensoesFoto: dimensoes,
      layout,
      textos: {
        titulo: registro.titulo || '',
        preco: textos.preco,
        de: textos.de,
        principal: textos.principal,
      },
      saida,
    });
  } catch (erro) {
    return { ok: false, arquivo: null, motivo: `erro-composicao: ${erro.message}` };
  }

  // O preco do acervo precisa refletir a arte nova (dedup e legenda leem daqui).
  registrarNoAcervo(midiaDir, chave, {
    arquivo: registro.arquivo,
    link: registro.link,
    preco: Number(preco),
    titulo: registro.titulo,
    fotoOriginal: registro.fotoOriginal,
  });

  return { ok: true, arquivo: registro.arquivo, motivo: null };
}

/**
 * publicacao.js — publica o story de uma chave do acervo, com guardas.
 *
 * POR QUE separado do canal: `InstagramStory` sabe **como** publicar; aqui ficam
 * as regras de **poder** publicar (flag, credencial, URL pública, preço, acervo)
 * e a consulta de quota. Tudo com dependências injetáveis — o teste roda sem
 * rede e sem token.
 */
import config, { inicioDoDiaOperacional } from '../config.js';
import { carregarAcervo, contarPublicacoesDoDia, marcarPublicado } from '../midia/acervo.js';
import { precoCurto } from '../midia/compor.js';
import { publicarFeed, quota, comentar } from './instagram.js';
import { LIMITE_LEGENDA, legendaDoFeed, limparTextoDoGrupo, lojaDoLink } from '../midia/legenda.js';
import { semEmoji } from '../midia/feed.js';
import { InstagramStory } from './index.js';

export const MOTIVOS_PUBLICACAO = {
  SEM_ACERVO: 'sem-acervo',
  DESLIGADO: 'desligado',
  SEM_CREDENCIAL: 'sem-credencial',
  SEM_BASE_URL: 'sem-base-url',
  SEM_PRECO: 'sem-preco',
  JA_PUBLICADO: 'ja-publicado',
  LIMITE: 'limite-diario',
  QUOTA_INDISPONIVEL: 'quota-indisponivel',
};

/** Guardas puras: decidem se pode publicar, sem rede e sem token. */
export function conferirPublicacao({
  registro,
  killSwitch,
  credencialOk,
  baseUrl,
  preco,
  jaPublicado,
  publicadosHoje,
  limiteDia,
} = {}) {
  if (!registro) return { pronto: false, motivo: MOTIVOS_PUBLICACAO.SEM_ACERVO };
  if (!killSwitch) return { pronto: false, motivo: MOTIVOS_PUBLICACAO.DESLIGADO };
  if (!credencialOk) return { pronto: false, motivo: MOTIVOS_PUBLICACAO.SEM_CREDENCIAL };
  if (!baseUrl) return { pronto: false, motivo: MOTIVOS_PUBLICACAO.SEM_BASE_URL };

  const valor = Number(preco);
  if (!Number.isFinite(valor) || valor <= 0) {
    return { pronto: false, motivo: MOTIVOS_PUBLICACAO.SEM_PRECO };
  }

  if (jaPublicado) return { pronto: false, motivo: MOTIVOS_PUBLICACAO.JA_PUBLICADO };

  if (Number.isFinite(Number(limiteDia)) && Number(limiteDia) > 0 && Number(publicadosHoje) >= Number(limiteDia)) {
    return { pronto: false, motivo: MOTIVOS_PUBLICACAO.LIMITE };
  }

  return { pronto: true, motivo: null };
}

/**
 * Legenda do story. O link não é clicável no story (limitação da API), então o
 * texto aponta para a bio — é o CTA que combina com o destino configurado.
 */
export function legendaDoStory({ titulo = '', preco } = {}) {
  const valor = Number(preco);
  const preçoTxt = Number.isFinite(valor) ? precoCurto(valor) : null;
  const cabeca = [String(titulo || '').trim(), preçoTxt].filter(Boolean).join(' — ');
  return `${cabeca || 'Oferta'}\n🔗 link na bio`;
}

/** Limite de um comentário do Instagram (mesma ordem de grandeza da legenda). */
export const LIMITE_COMENTARIO = LIMITE_LEGENDA;

/**
 * Comentário do story/post (FEAT-029): título do produto + link de afiliado.
 *
 * POR QUE existe: a API do Instagram não aceita link clicável no story e o
 * criativo só promete "link na bio". A mesma oferta já foi ao grupo do WhatsApp
 * com o link de afiliado (guardado em `registro.link`), então o comentário leva
 * ESSE link — não a URL da loja sem rastreio nem um convite.
 *
 * Tudo por regra (sem IA): o texto é determinístico e testável.
 *
 * @param {{titulo?:string, link?:string, chave?:string, goBaseUrl?:string,
 *   limite?:number}} [dados]
 * @returns {string} comentário pronto, ou '' quando não há link válido (omite)
 */
export function comentarioDoProduto({
  titulo = '',
  link = '',
  chave = '',
  goBaseUrl = '',
  limite = LIMITE_COMENTARIO,
} = {}) {
  // O link é o de afiliado (registro.link); sem ele, o curto /go/<chave> se
  // houver base + chave; sem nenhum dos dois, omite — link quebrado nunca.
  const afiliado = String(link || '').trim();
  const base = String(goBaseUrl || '').replace(/\/+$/, '');
  const curto = base && chave ? `${base}/go/${chave}` : '';
  const alvo = /^https?:\/\//i.test(afiliado) ? afiliado : curto;
  if (!alvo) return '';

  // Título sem negrito do WhatsApp e sem emoji que vira "tofu" no Instagram.
  const nome = semEmoji(limparTextoDoGrupo(titulo)).replace(/\s+/g, ' ').trim();
  if (!nome) return alvo;

  const texto = `${nome} — ${alvo}`;
  if (texto.length <= limite) return texto;

  // Trunca o TÍTULO (nunca o link): preserva ` — <link>` inteiro.
  const sufixo = ` — ${alvo}`;
  const espacoParaTitulo = Math.max(0, limite - sufixo.length - 1);
  if (espacoParaTitulo <= 0) return alvo;
  const corte = nome.slice(0, espacoParaTitulo);
  const ultimoEspaco = corte.lastIndexOf(' ');
  const nomeCortado = (ultimoEspaco > 20 ? corte.slice(0, ultimoEspaco) : corte).trimEnd();
  return `${nomeCortado}…${sufixo}`.slice(0, Math.max(limite, alvo.length));
}

/**
 * Fluxo do CLI: acervo → guardas → quota → canal.
 *
 * @returns {{pronto:boolean, motivo:string|null, mediaId?:string, disponiveis?:string[], imagemUrl?:string}}
 */
export async function publicarDoAcervo({ chave, preco, deps = {} } = {}) {
  const midiaDir = deps.midiaDir || config.publicacao.midiaDir;
  const acervo = carregarAcervo(midiaDir);
  const registro = acervo[chave] || null;

  const valor = Number(preco ?? registro?.preco);
  const killSwitch = deps.killSwitch ?? config.instagram.publicarStories;
  const credencialOk = deps.credencialOk ?? InstagramStory.estaConfigurado();
  const baseUrl = deps.baseUrl ?? config.publicacao.baseUrl;

  // Dedup e limite vêm do ACERVO (a quota da API ficou em 0 após publicar e não
  // serve de contador). Dia operacional respeita TZ_OPERACAO.
  const jaPublicado = Boolean(registro?.publicadoEm);
  const desde = deps.desde ?? inicioDoDiaOperacional();
  // So conta STORIES: sem o formato, `contarPublicacoesDoDia` devolve
  // story+post somados. Em 28/11 isso travou o canal — com 6 stories e 6 posts
  // publicados a conta dava 12 e o teto de story (12) era atingido sem ter sido.
  // O post (l. 172) e o reel (l. 227) ja filtravam; so o story ficou de fora.
  const publicadosHoje =
    deps.publicadosHoje ?? contarPublicacoesDoDia(midiaDir, desde, 'story');
  const limiteDia = deps.limiteDia ?? config.publicacao.maxStoriesDia;

  const conferido = conferirPublicacao({
    registro,
    killSwitch,
    credencialOk,
    baseUrl,
    preco: valor,
    jaPublicado,
    publicadosHoje,
    limiteDia,
  });

  if (!conferido.pronto) {
    return { ...conferido, disponiveis: Object.keys(acervo) };
  }

  const base = String(baseUrl).replace(/\/+$/, '');
  const imagemUrl = `${base}/midia/${registro.arquivo}`;
  const legenda = legendaDoStory({ titulo: registro.titulo, preco: valor });

  // Quota ANTES de publicar. Sem consulta confiável, não publica.
  let quotaAtual = { usada: 0, total: 0 };
  const buscarQuota = deps.quota || (deps.canal ? null : () => quota(config.instagram));
  if (buscarQuota) {
    try {
      quotaAtual = await buscarQuota();
    } catch (erro) {
      return {
        pronto: false,
        motivo: MOTIVOS_PUBLICACAO.QUOTA_INDISPONIVEL,
        erro: erro?.message || String(erro),
      };
    }
  }

  const canal = deps.canal || new InstagramStory();
  const resultado = await canal.publicar(
    {
      imagemUrl,
      legenda,
      preco: { atual: valor },
      quotaUsada: quotaAtual.usada,
      quotaTotal: quotaAtual.total,
      jaPublicado,
      publicadosHoje,
    },
    deps.http ? { http: deps.http } : {},
  );

  // Publicou: marca no acervo (é o que alimenta dedup e limite diário).
  if (resultado.publicado) {
    marcarPublicado(midiaDir, chave, { mediaId: resultado.mediaId });
    // FEAT-029: comentário com título + link de afiliado. Best-effort: o story
    // já está no ar; falha aqui não desfaz nem desmarca a publicação (CA-5).
    await comentarDoProdutoSemiSeparado({
      mediaId: resultado.mediaId,
      registro,
      chave,
      deps,
    });
  }

  return { ...resultado, imagemUrl, legenda, quota: quotaAtual };
}

/**
 * FEAT-029: comentário best-effort no media já publicado.
 *
 * POR QUE separado: os dois fluxos (story e post) precisam da mesma regra —
 * título + link de afiliado (`registro.link`), fallback `/go/<chave>`, omite sem
 * link, flag `COMENTARIO_PRODUTO_ATIVO`. Erro nunca propaga (CA-5).
 *
 * @returns {Promise<string|null>} id do comentário ou null
 */
async function comentarDoProdutoSemiSeparado({ mediaId, registro, chave, deps = {} } = {}) {
  if (!mediaId) return null;
  const ativo = deps.comentarioAtivo ?? config.publicacao.comentarioProdutoAtivo;
  if (!ativo) return null;

  const texto = deps.comentario ?? comentarioDoProduto({
    titulo: registro?.titulo,
    link: registro?.link,
    chave,
    goBaseUrl: config.publicacao.goBaseUrl,
  });
  if (!texto) return null;

  // Mesma regra da quota: com `canal` injetado (teste/duplo) a rede não é
  // chamada sem um `comentar` explícito — teste nunca sai para a Meta.
  if (!deps.comentar && deps.canal) return null;
  if (!deps.comentar && deps.publicarFeed) return null;

  const postar = deps.comentar || comentar;
  try {
    return await postar(config.instagram, mediaId, texto, deps.http ? { http: deps.http } : {});
  } catch (erro) {
    console.warn(`⚠️  Comentário do produto falhou (story/post segue publicado): ${erro.message}`);
    return null;
  }
}

/**
 * Publica o POST do feed de uma chave POR FORMATO (`<chave>:post`).
 *
 * Espelha o `publicarDoAcervo`, com três diferenças que importam:
 *  - teto PRÓPRIO (`MAX_POSTS_DIA`) e contagem por formato — post não rouba vaga
 *    de story;
 *  - legenda longa do feed (FEAT-014) em vez do texto curto de story;
 *  - container `IMAGE` via `publicarFeed`.
 *
 * @param {{chavePost:string, deps?:object}} opcoes
 * @returns {Promise<{publicado:boolean, mediaId?:string, motivo?:string, erro?:string}>}
 */
export async function publicarPostDoAcervo({ chavePost, deps = {} } = {}) {
  const midiaDir = deps.midiaDir || config.publicacao.midiaDir;
  const acervo = carregarAcervo(midiaDir);
  const registro = acervo[chavePost] || null;
  const baseUrl = deps.baseUrl ?? config.publicacao.baseUrl;
  const killSwitch = deps.killSwitch ?? config.instagram.publicarStories;

  if (!registro) return { publicado: false, motivo: 'sem-acervo' };
  if (!killSwitch) return { publicado: false, motivo: 'desligado' };
  if (!baseUrl) return { publicado: false, motivo: 'sem-base-url' };
  if (registro.publicadoEm) return { publicado: false, motivo: 'ja-publicado' };

  const desde = deps.desde ?? inicioDoDiaOperacional();
  const publicadosHoje =
    deps.publicadosHoje ?? contarPublicacoesDoDia(midiaDir, desde, 'post');
  const limite = deps.limiteDia ?? config.publicacao.maxPostsDia;
  if (Number(limite) > 0 && publicadosHoje >= Number(limite)) {
    return { publicado: false, motivo: 'limite-post', publicadosHoje, limite };
  }

  const legenda =
    deps.legenda ??
    legendaDoFeed({
      titulo: registro.titulo,
      preco: { atual: Number(registro.preco) },
      loja: lojaDoLink(registro.link),
      goDestino: config.publicacao.goDestino,
      convite: config.whatsapp.meuGrupoLink,
      incluirConvite: config.whatsapp.feedConviteNaLegenda,
    });

  const imagemUrl = `${baseUrl}/midia/${registro.arquivo}`;
  const publicar = deps.publicarFeed || publicarFeed;

  try {
    const mediaId = await publicar(
      config.instagram,
      { formato: 'post', imagens: [imagemUrl], legenda },
      deps.instagram || { tentativas: 10, esperaMs: 6_000 },
    );
    marcarPublicado(midiaDir, chavePost, { mediaId });
    // FEAT-029: mesmo comentário título + link de afiliado; best-effort (CA-5).
    await comentarDoProdutoSemiSeparado({
      mediaId,
      registro,
      chave: String(chavePost).replace(/:post$/, ''),
      deps,
    });
    return { publicado: true, mediaId, legenda, imagemUrl, publicadosHoje, limite };
  } catch (erro) {
    return { publicado: false, motivo: 'erro', erro: erro.message };
  }
}

/**
 * Publica o REEL de uma chave por formato (`<chave>:reel`).
 *
 * Reels é o formato mais caro: a Meta processa o vídeo e só publica depois de
 * `FINISHED`, por isso a espera é longa (minutos). Teto próprio (`MAX_REELS_DIA`).
 *
 * @param {{chaveReel:string, deps?:object}} opcoes
 */
export async function publicarReelDoAcervo({ chaveReel, deps = {} } = {}) {
  const midiaDir = deps.midiaDir || config.publicacao.midiaDir;
  const acervo = carregarAcervo(midiaDir);
  const registro = acervo[chaveReel] || null;
  const baseUrl = deps.baseUrl ?? config.publicacao.baseUrl;
  const killSwitch = deps.killSwitch ?? config.instagram.publicarStories;

  if (!registro) return { publicado: false, motivo: 'sem-acervo' };
  if (!killSwitch) return { publicado: false, motivo: 'desligado' };
  if (!baseUrl) return { publicado: false, motivo: 'sem-base-url' };
  if (registro.publicadoEm) return { publicado: false, motivo: 'ja-publicado' };

  const desde = deps.desde ?? inicioDoDiaOperacional();
  const publicadosHoje =
    deps.publicadosHoje ?? contarPublicacoesDoDia(midiaDir, desde, 'reel');
  const limite = deps.limiteDia ?? config.publicacao.maxReelsDia;
  if (Number(limite) > 0 && publicadosHoje >= Number(limite)) {
    return { publicado: false, motivo: 'limite-reel', publicadosHoje, limite };
  }

  const legenda =
    deps.legenda ??
    legendaDoFeed({
      titulo: registro.titulo,
      preco: { atual: Number(registro.preco) },
      loja: lojaDoLink(registro.link),
      goDestino: config.publicacao.goDestino,
      convite: config.whatsapp.meuGrupoLink,
      incluirConvite: config.whatsapp.feedConviteNaLegenda,
    });

  const videoUrl = `${baseUrl}/midia/${registro.arquivo}`;
  const publicar = deps.publicarFeed || publicarFeed;

  try {
    const mediaId = await publicar(
      config.instagram,
      { formato: 'reels', videoUrl, legenda },
      // Vídeo leva minutos para ficar FINISHED: 40 x 15s = ate 10 min.
      deps.instagram || { tentativas: 40, esperaMs: 15_000 },
    );
    marcarPublicado(midiaDir, chaveReel, { mediaId });
    return { publicado: true, mediaId, legenda, videoUrl, publicadosHoje, limite };
  } catch (erro) {
    return { publicado: false, motivo: 'erro', erro: erro.message };
  }
}

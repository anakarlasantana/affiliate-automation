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
import { publicarFeed, quota } from './instagram.js';
import { legendaDoFeed, lojaDoLink } from '../midia/legenda.js';
import { InstagramStory } from './index.js';

/** FEAT-029: chave segura (mesma do oferta.js) para o fallback /go/<chave>. */
function chaveSegura(chave) {
  return String(chave || '').replace(/[^A-Za-z0-9_-]/g, '-');
}

/**
 * FEAT-029 / FEAT-031: persiste `media_id -> oferta` para o disparo por webhook.
 *
 * Best-effort: o post/story já está no ar ao chamar aqui; falha de gravação
 * nunca desfaz a publicação (só loga). `deps.registrarMedia` é injetável para
 * o teste rodar sem SQLite nativo.
 *
 * FEAT-031: antes havia `if (!gravar && !deps.canal) return` — e a produção
 * (`automatica.js`) chama `publicar({ chave })` SEM deps, então o vínculo nunca
 * era gravado em produção (comentário 'QUERO' caía no fallback). Agora o padrão
 * grava via `database.js`; quem não quer banco (teste) injeta um no-op.
 */
function registrarVinculoMedia({ mediaId, postType, registro, chave, deps = {} } = {}) {
  if (!mediaId) return;
  try {
    const agora = deps.agora ? deps.agora() : Date.now();
    const ttlHoras = Number(config?.publicacao?.storyTtlHoras || 0);
    const expiraEm =
      postType === 'STORY' && ttlHoras > 0
        ? new Date(agora + ttlHoras * 3600_000).toISOString().slice(0, 19).replace('T', ' ')
        : null;
    const dados = {
      mediaId,
      postType,
      chave,
      titulo: registro?.titulo || '',
      affiliateUrl: registro?.link || null,
      chaveUrl: chaveSegura(String(chave || '').replace(/:post$|:reel$/, '')),
      expiraEm,
    };
    const gravar = deps.registrarMedia;
    if (gravar && typeof gravar.registrarMediaOferta === 'function') {
      gravar.registrarMediaOferta(dados);
    } else if (typeof gravar === 'function') {
      gravar(dados);
    } else {
      // Produção (sem injeção): import dinâmico do banco, best-effort.
      import('../database.js')
        .then((m) => m.registrarMediaOferta(dados))
        .catch((erro) => {
          console.warn(`⚠️  Índice media->oferta falhou (publicação segue): ${erro.message}`);
        });
    }
  } catch (erro) {
    console.warn(`⚠️  Índice media->oferta falhou (publicação segue): ${erro.message}`);
  }
}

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
 *
 * FEAT-029: com `ctaPalavra` (ex.: QUERO), o convite vira "comente QUERO" —
 * o seguidor responde ao story e recebe o link no Direct.
 */
export function legendaDoStory({ titulo = '', preco, ctaPalavra = '' } = {}) {
  const valor = Number(preco);
  const preçoTxt = Number.isFinite(valor) ? precoCurto(valor) : null;
  const cabeca = [String(titulo || '').trim(), preçoTxt].filter(Boolean).join(' — ');
  const palavra = String(ctaPalavra || '').trim();
  return `${cabeca || 'Oferta'}\n${palavra ? `💬 responda ${palavra} e receba o link` : '🔗 link na bio'}`;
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
  const legenda = legendaDoStory({
    titulo: registro.titulo,
    preco: valor,
    ctaPalavra: config.publicacao.ctaPalavra,
  });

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
    registrarVinculoMedia({
      mediaId: resultado.mediaId,
      postType: 'STORY',
      registro,
      chave,
      deps,
    });
  }

  return { ...resultado, imagemUrl, legenda, quota: quotaAtual };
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
      ctaPalavra: config.publicacao.ctaPalavra,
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
    registrarVinculoMedia({ mediaId, postType: 'IMAGE', registro, chave: chavePost, deps });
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
      ctaPalavra: config.publicacao.ctaPalavra,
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
    registrarVinculoMedia({ mediaId, postType: 'REEL', registro, chave: chaveReel, deps });
    return { publicado: true, mediaId, legenda, videoUrl, publicadosHoje, limite };
  } catch (erro) {
    return { publicado: false, motivo: 'erro', erro: erro.message };
  }
}

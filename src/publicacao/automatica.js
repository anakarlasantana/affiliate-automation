/**
 * automatica.js — publica os stories do acervo sozinho (FEAT-012).
 *
 * POR QUÊ: o Instagram só operava por comando manual (`npm run publicar`). O
 * pedido é que ele comece a operar junto com o WhatsApp, ao subir o app.
 *
 * Duas defesas nasceram de falha real (27/11): a publicação foi recusada com
 * 9004/2207052 porque a Meta recebeu HTML no lugar do JPEG (servidor de mídia
 * parado). Por isso o PREFLIGHT confere `/health` e a própria mídia ANTES de
 * gastar chamada, e a recusa por mídia pausa o ciclo em vez de insistir.
 *
 * As guardas de kill switch, dedup, quota e limite diário continuam em
 * `publicarDoAcervo` (fonte única) — aqui é só o ritmo e a observabilidade.
 */
import config, { horaOperacional, inicioDoDiaOperacional } from '../config.js';
import { precoPelaApiDaLoja } from '../lojaApi.js';
import { perfilDeUrl } from '../affiliates/index.js';
import { tetoEfetivoDeStories } from './janelas.js';
import { decidirRevalidacao } from './revalidar.js';
import { recomporStory } from './recompor.js';
import { carregarAcervo, contarPublicacoesDoDia } from '../midia/acervo.js';
import { escolherDoCiclo } from './escolha.js';
import {
  publicarDoAcervo,
  publicarPostDoAcervo,
  publicarReelDoAcervo,
} from '../canais/publicacao.js';

/** Intervalo padrão entre stories (10 min): menos robótico que publicar em lote. */
export const INTERVALO_PADRAO_SEG = 600;

/** Prefixo de todo log do Instagram — filtra com `grep '\[ig\]'`. */
export const PREFIXO = '[ig]';

/**
 * Próximo story a publicar: pendente mais ANTIGO (ordem de criação).
 * Publicar em ordem evita que oferta nova fure a fila de oferta antiga.
 * @param {Record<string, {arquivo?:string, criado?:string, publicadoEm?:string}>} acervo
 * @returns {{chave:string, arquivo:string, preco:number, titulo:string}|null}
 */
export function proximoPendente(acervo = {}, formato = 'story', { ttlHoras = 0, agora = Date.now() } = {}) {
  // FEAT-026: TTL. Com a revalidacao ativa o TTL nao protege mais contra preco
  // velho — ele evita publicar produto que saiu do ar. 0 desliga.
  const limite = Number(ttlHoras) > 0 ? Number(agora) - Number(ttlHoras) * 3600_000 : null;

  const pendentes = Object.entries(acervo)
    .filter(
      ([, r]) =>
        r &&
        !r.publicadoEm &&
        r.arquivo &&
        (r.formato || 'story') === formato &&
        // Sem `criado` valido nao da para aferir idade: mantem (legado).
        (limite === null || !r.criado || Date.parse(r.criado) >= limite),
    )
    .map(([chave, r]) => ({
      chave,
      arquivo: r.arquivo,
      preco: r.preco,
      titulo: r.titulo || '',
      criado: r.criado || '',
    }))
    .sort((a, b) => Date.parse(a.criado || 0) - Date.parse(b.criado || 0));

  return pendentes[0] || null;
}

/** Busca HTTP mínima (isolada para o teste injetar uma falsa). */
async function buscarHttp(url) {
  const r = await fetch(url, { redirect: 'follow' });
  return {
    status: r.status,
    tipo: r.headers.get('content-type') || '',
    bytes: Number(r.headers.get('content-length') || 0),
  };
}

/**
 * Preflight: a Meta precisa BAIXAR a mídia, então a URL tem de responder
 * `200` com o tipo certo (JPEG para imagem, MP4 para reels). É o que faltou em
 * 27/11 — sem isso a chamada é gasta e volta 9004.
 * @param {{baseUrl?:string, arquivo?:string, esperado?:string, buscar?:Function}} [opcoes]
 * @returns {Promise<{ok:boolean, motivo:string|null, detalhe?:string, bytes?:number, tipo?:string}>}
 */
export async function preflight({
  baseUrl,
  arquivo,
  esperado = 'image/jpe?g',
  buscar = buscarHttp,
} = {}) {
  if (!baseUrl) return { ok: false, motivo: 'sem-base-url' };
  if (!arquivo) return { ok: false, motivo: 'sem-midia' };

  const saude = await buscar(`${baseUrl}/health`).catch(() => null);
  if (saude?.status !== 200) {
    return {
      ok: false,
      motivo: 'midia-inacessivel',
      detalhe: `health ${saude?.status ?? 'sem resposta'}`,
    };
  }

  const midia = await buscar(`${baseUrl}/midia/${arquivo}`).catch(() => null);
  if (midia?.status !== 200) {
    return {
      ok: false,
      motivo: 'midia-inacessivel',
      detalhe: `midia ${midia?.status ?? 'sem resposta'}`,
    };
  }

  const tipo = String(midia.tipo || '');
  if (!new RegExp(`^${esperado}`, 'i').test(tipo)) {
    // Página de aviso de túnel gratuito cai aqui: HTML onde deveria haver mídia.
    return {
      ok: false,
      motivo: 'midia-inacessivel',
      detalhe: `tipo ${tipo || 'desconhecido'}`,
    };
  }

  return { ok: true, motivo: null, bytes: midia.bytes, tipo };
}

/**
 * Cria o publicador automático (injeção de tudo: acervo, preflight, publicação).
 *
 * @param {{cfg?:object, avisar?:(msg:string)=>void, deps?:object}} [opcoes]
 * @returns {{ciclo:Function, iniciar:Function, ultimaPublicacao:number|null}}
 */
export function criarPublicadorAutomatico({ cfg = config, avisar = () => {}, deps = {} } = {}) {
  const midiaDir = deps.midiaDir || cfg.publicacao.midiaDir;
  const carregar = deps.carregar || carregarAcervo;
  const confere = deps.preflight || preflight;
  const contar = deps.contar || contarPublicacoesDoDia;
  const publicar = deps.publicar || publicarDoAcervo;
  const publicarPost = deps.publicarPost || publicarPostDoAcervo;
  const publicarReel = deps.publicarReel || publicarReelDoAcervo;
  const agora = deps.agora || (() => Date.now());
  // FEAT-026: injetaveis para o teste do ciclo rodar sem rede nem ffmpeg.
  const precoDaLoja = deps.precoDaLoja || precoPelaApiDaLoja;
  const recompor = deps.recompor || recomporStory;
  const lojaDe = deps.lojaDe || ((url) => perfilDeUrl(url)?.loja || null);
  const horaAgora = deps.hora || (() => horaOperacional());
  const intervaloMs =
    Math.max(
      120,
      Number(deps.intervaloSeg || cfg.publicacao.intervaloStorySeg || INTERVALO_PADRAO_SEG),
    ) * 1000;

  let ultimaPublicacao = deps.ultimaPublicacao ?? null;
  let avisouDesligado = false;

  /** Um ciclo: escolhe 1 story, confere e publica. Devolve o que aconteceu. */
  async function ciclo() {
    // CA-3: kill switch é terminal — avisa UMA vez e não insiste.
    if (cfg.instagram?.publicarStories === false) {
      if (!avisouDesligado) {
        avisar(`🛑 ${PREFIXO} Ciclo parado: PUBLICAR_STORIES=0`);
        avisouDesligado = true;
      }
      return { motivo: 'desligado' };
    }

    const acervo = carregar(midiaDir);
    const desde = inicioDoDiaOperacional();
    const doDia = {
      story: contar(midiaDir, desde, 'story'),
      post: contar(midiaDir, desde, 'post'),
      reel: contar(midiaDir, desde, 'reel'),
    };
    const feedAtivo = Boolean(cfg.publicacao.feedAtivo);
    const opcoesTtl = { ttlHoras: cfg.publicacao.ofertaTtlHoras };
    const pendentes = {
      story: proximoPendente(acervo, 'story', opcoesTtl),
      post: feedAtivo ? proximoPendente(acervo, 'post', opcoesTtl) : null,
      reel: feedAtivo ? proximoPendente(acervo, 'reel', opcoesTtl) : null,
    };
    avisar(
      `📸 ${PREFIXO} Acervo: story ${doDia.story}/${cfg.publicacao.maxStoriesDia} · ` +
        `post ${doDia.post}/${cfg.publicacao.maxPostsDia} · ` +
        `reel ${doDia.reel}/${cfg.publicacao.maxReelsDia} hoje`,
    );


    // FEAT-026: o teto depende da janela. Na madrugada o volume cai; o canal
    // NAO pausa — quem compra de madrugada continua sendo atendido.
    const janela = tetoEfetivoDeStories({
      hora: horaAgora(),
      maxStoriesDia: cfg.publicacao.maxStoriesDia,
      maxStoriesMadrugada: cfg.publicacao.maxStoriesMadrugada,
      horasSilencio: cfg.antiban?.horasSilencio,
    });
    if (janela.janela === 'madrugada') avisar(`🌙 ${PREFIXO} ${janela.motivo} (teto ${janela.teto})`);

    const escolhido = escolherDoCiclo({
      pendentes,
      doDia,
      cfg: {
        maxStoriesDia: janela.teto,
        maxPostsDia: cfg.publicacao.maxPostsDia,
        maxReelsDia: cfg.publicacao.maxReelsDia,
        storiesPorPost: cfg.publicacao.storiesPorPost,
      },
    });
    if (escolhido?.motivo) {
      avisar(`Escolha do ciclo: ${escolhido.formato} (${escolhido.motivo})`);
    }

    if (!escolhido) {
      avisar(`📊 ${PREFIXO} Ciclo: nada a publicar (teto atingido ou fila vazia)`);
      return { motivo: 'vazio' };
    }
    const alvo = escolhido.alvo;
    const prontos = Boolean(pendentes.story) + Boolean(pendentes.post) + Boolean(pendentes.reel);

    // CA-2: intervalo entre stories (o limite diário e a quota ficam no
    // `publicarDoAcervo`, que é a fonte única dessas guardas).
    if (ultimaPublicacao && agora() - ultimaPublicacao < intervaloMs) {
      const faltam = Math.ceil((intervaloMs - (agora() - ultimaPublicacao)) / 60000);
      avisar(`⏳ ${PREFIXO} Próximo em ~${faltam}min · ${prontos} pendentes`);
      return { motivo: 'intervalo', faltamMin: faltam };
    }

    // CA-4: sem mídia acessível não se gasta chamada na Meta.
    const checagem = await confere({
      baseUrl: cfg.publicacao.baseUrl,
      arquivo: alvo.arquivo,
      esperado: escolhido.formato === 'reel' ? 'video/mp4' : 'image/jpe?g',
    });
    if (!checagem.ok) {
      avisar(
        `⛔ ${PREFIXO} Adiado: ${checagem.motivo} (${checagem.detalhe || 'sem detalhe'}) · story segue pendente`,
      );
      return { motivo: checagem.motivo, detalhe: checagem.detalhe };
    }
    const kb = Math.round((checagem.bytes || 0) / 1024);
    avisar(`🔎 ${PREFIXO} Preflight ok · health 200 · mídia 200 ${checagem.tipo} ${kb}KB`);

    // FEAT-026: revalida o preco ANTES de gastar a chamada da Meta.
    // A espera mediana medida foi de 16,3h — publicar o preco da captura seria
    // entregar informacao errada a quem esta no grupo.
    if (escolhido.formato === 'story' && cfg.publicacao.revalidarPreco) {
      const registro = acervo[alvo.chave] || {};
      const lojaDoLink = lojaDe(registro.link || '');

      if (!registro.fotoOriginal) {
        avisar(`↷ ${PREFIXO} sem-original: preco nao pode ser revalidado (oferta antiga)`);
      } else {
        let precoAtual = null;
        try {
          // Timeout curto: a fila nao pode ficar presa na API da loja.
          precoAtual = await Promise.race([
            precoDaLoja(lojaDoLink, alvo.chave),
            new Promise((r) => setTimeout(() => r(null), 5000)),
          ]);
        } catch {
          precoAtual = null;
        }

        const decisao = decidirRevalidacao({
          precoAcervo: registro.preco,
          precoAtual,
          limiteRecompor: cfg.publicacao.toleranciaRecomporPct,
          limiteDescartar: cfg.publicacao.toleranciaDescartarPct,
        });

        if (decisao.acao === 'descartar') {
          avisar(
            `⛔ ${PREFIXO} Descartado: ${decisao.motivo} ` +
              `(${registro.preco} -> ${precoAtual}, ${Math.round(decisao.variacaoPct)}%)`,
          );
          return { motivo: decisao.motivo, variacaoPct: decisao.variacaoPct };
        }

        if (decisao.acao === 'recompor') {
          avisar(
            `♻️  ${PREFIXO} Preco mudou ${Math.round(decisao.variacaoPct)}% ` +
              `(${registro.preco} -> ${precoAtual}): recompondo a arte`,
          );
          const rec = await recompor({
            midiaDir,
            chave: alvo.chave,
            registro,
            preco: precoAtual,
          });
          if (rec.ok) {
            alvo.preco = Number(precoAtual);
          } else {
            avisar(`⚠️  ${PREFIXO} Recomposicao falhou (${rec.motivo}) — publicando a arte atual`);
          }
        }
      }
    }

    const preco = Number.isFinite(alvo.preco) ? ` · R$ ${alvo.preco}` : '';
    avisar(`🆔 ${PREFIXO} Publicando [${escolhido.formato}] ${alvo.chave}${preco}`);

    const resultado =
      escolhido.formato === 'post'
        ? await publicarPost({ chavePost: alvo.chave })
        : escolhido.formato === 'reel'
          ? await publicarReel({ chaveReel: alvo.chave })
          : await publicar({ chave: alvo.chave });

    if (resultado?.mediaId) {
      ultimaPublicacao = agora();
      const conta = (f) =>
        doDia[f] + (escolhido.formato === f || (f === 'reel' && escolhido.formato === 'reel') ? 1 : 0);
      avisar(
        `✅ ${PREFIXO} Publicado [${escolhido.formato}] · mediaId ${resultado.mediaId} · ` +
          `story ${conta('story')}/${cfg.publicacao.maxStoriesDia} · ` +
          `post ${conta('post')}/${cfg.publicacao.maxPostsDia} · ` +
          `reel ${conta('reel')}/${cfg.publicacao.maxReelsDia}`,
      );
      return {
        motivo: null,
        formato: escolhido.formato,
        publicado: alvo.chave,
        mediaId: resultado.mediaId,
      };
    }

    const motivo = resultado?.motivo || 'desconhecido';
    const erro = resultado?.erro || '';
    avisar(
      `⛔ ${PREFIXO} Recusado: ${motivo}${erro ? ` (${erro})` : ''} · story segue pendente`,
    );

    // CA-5: mídia recusada pela Meta não melhora insistindo no mesmo ciclo.
    const pausar = /9004|2207052|midia/i.test(`${motivo} ${erro}`);
    if (pausar) avisar(`📊 ${PREFIXO} Ciclo pausado: mídia recusada pela Meta`);
    return { motivo, detalhe: erro, pausar };
  }

  /** Agenda os ciclos; devolve a função que para tudo. */
  function iniciar({ intervalo = intervaloMs, agendar = setTimeout } = {}) {
    let vivo = true;
    const passo = async () => {
      if (!vivo) return;
      try {
        await ciclo();
      } catch (erro) {
        avisar(`⚠️  ${PREFIXO} falha no ciclo: ${erro.message}`);
      }
      if (vivo) agendar(passo, intervalo);
    };
    passo();
    return () => {
      vivo = false;
    };
  }

  return {
    ciclo,
    iniciar,
    get ultimaPublicacao() {
      return ultimaPublicacao;
    },
  };
}

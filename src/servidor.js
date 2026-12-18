/**
 * servidor.js — as três portas públicas do projeto:
 *
 *   GET  /go/<chave>          → 302 para o link de afiliado + conta o clique
 *   GET  /midia/<arquivo>     → serve o JPEG/MP4 que a META baixa
 *   POST /webhooks/instagram  → assinado, responde 200 na hora e manda o Direct
 *
 * POR QUE existe: a Meta baixa a mídia por URL pública (não aceita base64) e o
 * webhook do Direct exige HTTPS público. Sem framework: `node:http` resolve, e
 * o projeto não ganha dependência nova.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import config from './config.js';
import { chavePublicadaRecente } from './midia/acervo.js';

import {
  carregarDestinos,
  chaveDoCaminho,
  destinoPadrao,
  montarDestino,
  registrarClique,
} from './redirecionador.js';
import {
  dentroDaJanela,
  deveResponder,
  deveResponderAlguma,
  jaRespondido,
  lerEvento,
  lerEventos,
  marcarRespondido,
  montarResposta,
  validarAssinatura,
} from './canais/direct.js';
import { decidirDisparo, resolverLink } from './canais/disparo.js';

const TIPOS = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
};

/** Link curto do produto (o que vai na bio e no Direct). */
export function linkCurto(config, chave) {
  const base = String(config?.publicacao?.goBaseUrl || '').replace(/\/+$/, '');
  if (!base || !chave) return null;
  return `${base}/go/${chave}`;
}

/** Nome de arquivo seguro: só o basename, sem `..` nem barra. */
export function nomeSeguro(caminho) {
  const base = path.basename(String(caminho || ''));
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(base) || base.startsWith('.')) return null;
  return base;
}

function responderJson(res, status, corpo) {
  const texto = JSON.stringify(corpo);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(texto),
  });
  res.end(texto);
}

/**
 * Cria o servidor. Dependências injetadas para o teste não precisar de rede.
 */
export function criarServidor({
  config,
  destinos = {},
  cliques = {},
  respondidos = {},
  enviarDirect = async () => {},
  obterChaveAtual = () => null,
  aoMarcar = () => {},
  avisar = () => {},
  // FEAT-029: motor de entrega por palavra-chave (tudo injetável para o teste).
  buscarMediaOferta = () => null,
  reservarInteracao = () => true,
  marcarStatus = () => {},
  enviarPrivateReply = async () => {},
  responderPublico = async () => {},
} = {}) {
  const publicacao = config?.publicacao || {};
  const instagram = config?.instagram || {};

  /** Lista de palavras-chave que disparam o Direct (FEAT-029). */
  function palavrasDoDisparo() {
    const lista = Array.isArray(publicacao.palavrasDireto) ? publicacao.palavrasDireto : [];
    return lista.length ? lista : [publicacao.palavraDireto || 'LINK'];
  }

  /** Fallback quando o media nao tem oferta: link curto da oferta do momento, ou grupo. */
  function fallbackDoDisparo() {
    return linkCurto(config, obterChaveAtual()) || config?.whatsapp?.meuGrupoLink || null;
  }

  /**
   * FEAT-029: trata UM evento (comentario ou dm) pelo motor de palavra-chave.
   * Idempotente por chave do evento; devolve nada (efeito: DM via API injetada).
   */
  function dispararEvento(evento, { comentariosAtivo } = {}) {
    const ehComentario = evento.tipo === 'comment';
    if (ehComentario && !comentariosAtivo) return;
    if (!ehComentario && !publicacao.diretoAtivo) return;

    // Palavra-chave (aceita lista; acento/caixa normalizados no deveResponder).
    if (!deveResponderAlguma(evento.texto, palavrasDoDisparo())) return;

    // Chave do evento: comment:<id> ou dm:<mid>. Reserva atômica = idempotencia.
    const chaveEvento = ehComentario ? `comment:${evento.commentId}` : `dm:${evento.mid}`;
    if (!chaveEvento || chaveEvento.endsWith(':null') || chaveEvento.endsWith(':undefined')) return;

    const mediaId = ehComentario ? evento.mediaId : evento.storyId || evento.mediaId || null;
    const oferta = mediaId ? buscarMediaOferta(mediaId) : null;

    // Janela de 24h so se aplica ao DM (o comentario tem a propria janela da Meta).
    const janelaOk = ehComentario ? true : dentroDaJanela(evento.quando);

    // Decide ANTES de reservar (auto-loop/echo/duplicado nao sujam a tabela).
    const decisao = decidirDisparo({
      evento,
      palavras: palavrasDoDisparo(),
      igUserId: instagram.userId || null,
      jaReservada: false,
      oferta,
      fallback: fallbackDoDisparo(),
      linkCurto: (ch) => linkCurto(config, ch),
      dentroDaJanela: janelaOk,
    });

    if (!decisao.enviar) {
      avisar(`Direto: descartado (${decisao.motivo})`);
      return;
    }

    // Reserva atomica: se ja existia, outra entrega venceu — nao duplica.
    if (!reservarInteracao(chaveEvento, {
      tipo: ehComentario ? 'COMMENT' : 'DM',
      igsid: evento.igsid || evento.autorId || null,
      mediaId,
    })) {
      return;
    }

    const texto = montarResposta(decisao.link);
    const envio = ehComentario
      ? enviarPrivateReply({ commentId: evento.commentId, texto })
      : enviarDirect({ igsid: evento.igsid, texto });

    Promise.resolve(envio)
      .then(() => {
        marcarStatus(chaveEvento, 'enviado');
        // Resposta publica no comentario: SEMPRE depois e sem esperar (nao atrasa a DM).
        if (ehComentario && publicacao.respostaPublicaComentario) {
          Promise.resolve(
            responderPublico({ commentId: evento.commentId, texto: 'Te respondi no direct 🚀' }),
          ).catch((erro) => avisar(`Direto: resposta publica falhou (${erro.message})`));
        }
      })
      .catch((erro) => {
        marcarStatus(chaveEvento, 'erro');
        avisar(`Direto: falha ao enviar (${erro.message})`);
      });
  }

  /**
   * FEAT-029: processa o payload novo (comments + messages) quando ha motor.
   * Mantem o caminho legado do Direct intacto para o caso sem config FEAT-029.
   */
  function processarEventos(payload) {
    const comentariosAtivo = Boolean(publicacao.diretoComentariosAtivo);
    for (const evento of lerEventos(payload)) {
      try {
        dispararEvento(evento, { comentariosAtivo });
      } catch (erro) {
        avisar(`Direto: evento ignorado (${erro.message})`);
      }
    }
  }

  /** Destino padrão (bio sem chave): grupo ou oferta do momento. */
  function destinoConfigurado() {
    return destinoPadrao(publicacao.goDestino, {
      grupo: config?.whatsapp?.meuGrupoLink || '',
      oferta: montarDestino(obterChaveAtual(), destinos),
    });
  }

  function servirMidia(res, caminho) {
    const nome = nomeSeguro(caminho);
    if (!nome) return responderJson(res, 400, { erro: 'nome inválido' });

    const arquivo = path.join(publicacao.midiaDir || '', nome);
    const tipo = TIPOS[path.extname(nome).toLowerCase()];
    if (!tipo) return responderJson(res, 415, { erro: 'tipo não suportado' });

    let dados;
    try {
      dados = fs.readFileSync(arquivo);
    } catch {
      return responderJson(res, 404, { erro: 'mídia não encontrada' });
    }

    res.writeHead(200, {
      'Content-Type': tipo,
      'Content-Length': dados.length,
      'Cache-Control': 'public, max-age=86400, immutable',
    });
    res.end(dados);
  }

  /**
   * Processa um evento de webhook: palavra-chave → idempotência → janela → DM.
   * Devolve o registro de respondidos (sem mutar o recebido).
   */
  function processarDirect(payload, respondidosAtuais) {
    // Flag manda mais que assinatura: com o Direct desligado, nada é enviado
    // (mas a rota continua respondendo 200 para a Meta não reenviar em loop).
    if (!publicacao.diretoAtivo) return respondidosAtuais;

    const evento = lerEvento(payload);
    if (!evento) return respondidosAtuais;

    if (!deveResponder(evento.texto, publicacao.palavraDireto || 'LINK')) return respondidosAtuais;
    if (jaRespondido(respondidosAtuais, evento.mid)) return respondidosAtuais;
    if (!dentroDaJanela(evento.quando)) {
      avisar(`Direct: janela de 24h expirada para ${evento.igsid}`);
      return respondidosAtuais;
    }

    const link = linkCurto(config, obterChaveAtual()) || config?.whatsapp?.meuGrupoLink || null;
    if (!link) {
      avisar('Direct: sem link para responder (nem oferta do momento, nem grupo)');
      return respondidosAtuais;
    }

    const proximo = marcarRespondido(respondidosAtuais, evento.mid, evento.igsid);
    aoMarcar(evento.mid, evento.igsid);
    enviarDirect({ igsid: evento.igsid, texto: montarResposta(link) }).catch((erro) =>
      avisar(`Direct: falha ao enviar (${erro.message})`),
    );
    return proximo;
  }

  function tratarWebhook(req, res, url) {
    // Handshake de verificação do webhook da Meta: o token TEM de conferir,
    // senão qualquer um "assina" o webhook em nosso nome.
    if (req.method === 'GET') {
      const modo = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const desafio = url.searchParams.get('hub.challenge');
      const esperado = config?.instagram?.verifyToken;

      if (modo !== 'subscribe' || !desafio) {
        return responderJson(res, 400, { erro: 'verificação inválida' });
      }
      if (!esperado || token !== esperado) {
        return responderJson(res, 403, { erro: 'verify_token inválido' });
      }

      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(desafio);
    }

    if (req.method !== 'POST') return responderJson(res, 405, { erro: 'método' });

    const pedacos = [];
    req.on('data', (parte) => pedacos.push(parte));
    req.on('end', () => {
      const corpoCru = Buffer.concat(pedacos).toString('utf8');
      const assinatura = req.headers['x-hub-signature-256'];

      if (!validarAssinatura(corpoCru, assinatura, config?.instagram?.appSecret)) {
        return responderJson(res, 401, { erro: 'assinatura inválida' });
      }

      // 200 imediato: a Meta reenvia se demorarmos, e reenvio = DM duplicada.
      responderJson(res, 200, { recebido: true });

      setImmediate(() => {
        try {
          const payload = JSON.parse(corpoCru);
          // FEAT-029: motor novo (comments + messages por palavra-chave).
          // Roda quando ha config de palavra-chave ou comentario ligado; o
          // caminho legado do Direct continua abaixo para o fluxo antigo.
          const motorNovoAtivo =
            Boolean(publicacao.diretoComentariosAtivo) ||
            Boolean(publicacao.ctaPalavra) ||
            (Array.isArray(publicacao.palavrasDireto) && publicacao.palavrasDireto.length > 0);
          if (motorNovoAtivo) {
            processarEventos(payload);
          } else {
            const atualizados = processarDirect(payload, respondidos);
            for (const chave of Object.keys(atualizados)) respondidos[chave] = atualizados[chave];
          }
        } catch (erro) {
          avisar(`Direct: payload inválido (${erro.message})`);
        }
      });
    });
  }

  function tratar(req, res) {
    const url = new URL(req.url || '/', 'http://localhost');
    const caminho = url.pathname;

    if (caminho === '/' || caminho === '/health') {
      return responderJson(res, 200, { ok: true, servico: 'affiliate-automation' });
    }

    if (caminho === '/go' || caminho === '/go/') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return responderJson(res, 405, { erro: 'método' });
      }
      const destino = destinoConfigurado();
      if (!destino) return responderJson(res, 404, { erro: 'sem destino padrão configurado' });

      res.writeHead(302, { Location: destino, 'Cache-Control': 'no-store' });
      return res.end();
    }

    if (caminho.startsWith('/go/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return responderJson(res, 405, { erro: 'método' });
      }

      const chave = chaveDoCaminho(caminho);
      // Chave desconhecida = 404 (CA-8): o link curto nunca "cai" no grupo por engano.
      const destino = chave ? montarDestino(chave, destinos) : null;
      if (!destino) return responderJson(res, 404, { erro: 'chave não encontrada' });

      const { cliques: atualizados, total } = registrarClique(cliques, chave);
      for (const k of Object.keys(atualizados)) cliques[k] = atualizados[k];
      avisar(`clique ${chave} → ${total}`);

      res.writeHead(302, { Location: destino, 'Cache-Control': 'no-store' });
      return res.end();
    }

    if (caminho.startsWith('/midia/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return responderJson(res, 405, { erro: 'método' });
      }
      return servirMidia(res, decodeURIComponent(caminho.slice('/midia/'.length)));
    }

    if (caminho.startsWith('/webhooks/instagram')) return tratarWebhook(req, res, url);

    return responderJson(res, 404, { erro: 'rota inexistente' });
  }

  return http.createServer(tratar);
}

// Executado direto (`npm run servidor`): sobe as três rotas públicas.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  (async () => {
    // Import dinâmico (SQLite nativo). Se o binding não estiver compilado — caso
    // de um clone com `npm ci --ignore-scripts` — o servidor sobe mesmo assim,
    // com idempotência só em memória, em vez de morrer no boot.
    let listarDirectRespondidos = () => [];
    let marcarDirectRespondido = () => false;
    let buscarMediaOferta = () => null;
    let reservarInteracao = () => true;
    let marcarInteracaoStatus = () => false;
    try {
      const banco = await import('./database.js');
      listarDirectRespondidos = banco.listarDirectRespondidos;
      marcarDirectRespondido = banco.marcarDirectRespondido;
      buscarMediaOferta = banco.buscarMediaOferta;
      reservarInteracao = banco.reservarInteracao;
      marcarInteracaoStatus = banco.marcarInteracaoStatus;
    } catch (erro) {
      console.log(`   ⚠️  SQLite indisponível (${erro.message.split('\n')[0]})`);
      console.log('      idempotência do Direct fica só em memória nesta execução');
    }

    const { enviarMensagem, enviarPrivateReply, responderComentario } = await import(
      './canais/instagram.js'
    );

    // Idempotência sobrevive ao restart: a Meta reenvia webhook.
    const respondidos = {};
    for (const { mid, igsid } of listarDirectRespondidos(24)) {
      respondidos[mid] = { igsid, quando: Date.now() };
    }

    const tokenOk = Boolean(config.instagram.userId && config.instagram.token);
    const enviarDirect = tokenOk
      ? ({ igsid, texto }) => enviarMensagem(config.instagram, { igsid, texto })
      : async ({ igsid, texto }) => {
          // Sem token: ensaio local — mostra exatamente o que seria enviado.
          console.log(`   🧪 (ensaio) Direct para ${igsid}:`);
          console.log(`      ${texto.replace(/\n/g, '\n      ')}`);
        };
    // FEAT-029: private reply (comentario) e resposta publica — ensaio sem token.
    const enviarPrivateReplyFn = tokenOk
      ? ({ commentId, texto }) => enviarPrivateReply(config.instagram, { commentId, texto })
      : async ({ commentId, texto }) => {
          console.log(`   🧪 (ensaio) Private reply ao comentario ${commentId}:`);
          console.log(`      ${texto.replace(/\n/g, '\n      ')}`);
        };
    const responderPublicoFn = tokenOk
      ? ({ commentId, texto }) => responderComentario(config.instagram, { commentId, texto })
      : async ({ commentId, texto }) => {
          console.log(`   🧪 (ensaio) Resposta publica ao comentario ${commentId}: ${texto}`);
        };

    const porta = config.publicacao.porta;
    const arquivoDestinos = path.join(config.caminhos.data, 'go-destinos.json');
    const destinos = carregarDestinos(arquivoDestinos);

    criarServidor({
      config,
      destinos,
      respondidos,
      enviarDirect,
      enviarPrivateReply: enviarPrivateReplyFn,
      responderPublico: responderPublicoFn,
      buscarMediaOferta,
      reservarInteracao,
      marcarStatus: marcarInteracaoStatus,
      // Link da bio (`GET /go` sem chave) → story publicado mais recentemente.
      // Lê o acervo a CADA request: o story pode ser publicado depois do boot.
      obterChaveAtual: () => chavePublicadaRecente(config.publicacao.midiaDir),
      aoMarcar: (mid, igsid) => marcarDirectRespondido(mid, igsid),
      avisar: (msg) => console.log(`   ${msg}`),
    }).listen(porta, () => {
      console.log(`🌐 servidor em http://127.0.0.1:${porta}`);
      console.log('   GET  /go/<chave>  ·  GET /midia/<arquivo>  ·  POST /webhooks/instagram');
      console.log(`   Destinos: ${Object.keys(destinos).length} chave(s) em ${arquivoDestinos}`);
      console.log(`   Direct: ${tokenOk ? 'token presente' : 'ENSAIO (sem token)'} · ${Object.keys(respondidos).length} já respondida(s)`);
      if (config.publicacao.diretoComentariosAtivo || config.publicacao.ctaPalavra) {
        console.log(
          `   FEAT-029: palavra-chave "${config.publicacao.ctaPalavra || '—'}" · ` +
            `comentar=${config.publicacao.diretoComentariosAtivo ? 'on' : 'off'} · ` +
            `resposta publica=${config.publicacao.respostaPublicaComentario ? 'on' : 'off'}`,
        );
      }
      if (!config.publicacao.baseUrl) {
        console.log('   ⚠️  PUBLIC_BASE_URL vazio — a Meta não conseguirá baixar a mídia');
      }
    });
  })().catch((erro) => {
    console.error(`💥 servidor não subiu: ${erro.message}`);
    process.exit(1);
  });
}



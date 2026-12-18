/**
 * disparo.js — regra PURA de decisão do disparo por palavra-chave (FEAT-029).
 *
 * POR QUE separado: o `servidor.js` faz I/O (socket, SQLite, HTTP). A regra de
 * "quem recebe qual link e quando descartar" fica aqui, sem rede e sem banco,
 * para ser provada em `node --test`.
 *
 * Regra inviolável nº 1: NUNCA sai link sem o nosso rastreio. Sem `affiliate_url`
 * (link de afiliado), sem `chave_url` (/go/<chave>) e sem fallback configurado
 * -> descarta silenciosamente com o motivo.
 */

/** Motivos de descarte (strings estáveis, usadas em log e teste). */
export const MOTIVOS_DISPARO = {
  SEM_PALAVRA: 'sem-palavra',
  DUPLICADO: 'duplicado',
  AUTO_LOOP: 'auto-loop',
  ECHO: 'echo',
  SEM_MEDIA: 'sem-media',
  EXPIRADO: 'expirado',
  SEM_LINK: 'sem-link',
  FORA_DA_JANELA: 'fora-da-janela',
};

/**
 * Monta o link da oferta na ordem de preferência:
 *   1. `affiliate_url` (nosso link com rastreio, gravado no acervo);
 *   2. `/go/<chaveUrl>` (link curto nosso, que carrega o rastreio do destino);
 *   3. `fallback` (ex.: vitrine `/go` do momento) — só se configurado;
 *   4. null -> descarte.
 *
 * @param {{oferta?:object|null, mediaId?:string|null, fallback?:string|null,
 *   linkCurto?:(chave:string)=>string}} dados
 * @returns {{link:string|null, motivo:string|null, expirado:boolean}}
 */
export function resolverLink({ oferta, mediaId, fallback = null, linkCurto = null } = {}) {
  if (!oferta) {
    // media desconhecido -> cai no fallback (vitrine) se houver; senão descarta.
    return fallback
      ? { link: fallback, motivo: MOTIVOS_DISPARO.SEM_MEDIA, expirado: false }
      : { link: null, motivo: MOTIVOS_DISPARO.SEM_MEDIA, expirado: false };
  }

  if (oferta.expirado) {
    return fallback
      ? { link: fallback, motivo: MOTIVOS_DISPARO.EXPIRADO, expirado: true }
      : { link: null, motivo: MOTIVOS_DISPARO.EXPIRADO, expirado: true };
  }

  if (oferta.affiliate_url) {
    return { link: oferta.affiliate_url, motivo: null, expirado: false };
  }

  if (oferta.chave_url && typeof linkCurto === 'function') {
    const curto = linkCurto(oferta.chave_url);
    if (curto) return { link: curto, motivo: null, expirado: false };
  }

  return fallback
    ? { link: fallback, motivo: MOTIVOS_DISPARO.SEM_LINK, expirado: false }
    : { link: null, motivo: MOTIVOS_DISPARO.SEM_LINK, expirado: false };
}

/**
 * Decide o disparo para um evento já lido (`lerEventos`).
 *
 * PURA: recebe o estado (já reservou a interação? autor é o próprio perfil?
 * tem link?) e devolve o veredito. Não envia nada.
 *
 * @param {{evento:object, palavras?:string|string[], igUserId?:string|null,
 *   jaReservada?:boolean, oferta?:object|null, fallback?:string|null,
 *   linkCurto?:(chave:string)=>string|null, agora?:number, dentroDaJanela?:boolean}} dados
 * @returns {{enviar:boolean, motivo:string|null, link:string|null, expirado:boolean}}
 */
export function decidirDisparo({
  evento,
  palavras = 'LINK',
  igUserId = null,
  jaReservada = false,
  oferta = null,
  fallback = null,
  linkCurto = null,
  dentroDaJanela: janelaOk = true,
} = {}) {
  const recusar = (motivo) => ({ enviar: false, motivo, link: null, expirado: false });

  if (!evento) return recusar(MOTIVOS_DISPARO.SEM_MEDIA);

  if (evento.tipo === 'comment') {
    // Comentario do proprio perfil (ou do autor do post) = loop.
    if (igUserId && evento.autorId && String(evento.autorId) === String(igUserId)) {
      return recusar(MOTIVOS_DISPARO.AUTO_LOOP);
    }
  } else if (evento.tipo === 'dm') {
    if (evento.isEcho) return recusar(MOTIVOS_DISPARO.ECHO);
  } else {
    return recusar(MOTIVOS_DISPARO.SEM_MEDIA);
  }

  if (jaReservada) return recusar(MOTIVOS_DISPARO.DUPLICADO);

  // Janela de 24h (Messaging API) — so faz sentido no DM.
  if (evento.tipo === 'dm' && janelaOk === false) {
    return recusar(MOTIVOS_DISPARO.FORA_DA_JANELA);
  }

  const { link, motivo, expirado } = resolverLink({
    oferta,
    mediaId: evento.mediaId || evento.storyId || null,
    fallback,
    linkCurto,
  });

  if (!link) return recusar(motivo || MOTIVOS_DISPARO.SEM_LINK);

  return { enviar: true, motivo, link, expirado };
}

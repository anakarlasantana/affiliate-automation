/**
 * revalidar.js — o preco do story ainda vale? (FEAT-026)
 *
 * POR QUE existe: medido no acervo, a espera mediana entre captura e publicacao
 * era de 16,3h. O preco fica congelado na foto do momento da captura — e o
 * story do Instagram ainda vive 24h depois disso. Publicar oferta com preco de
 * um dia atras nao e "oferta atrasada": e informacao errada, e queima a
 * confianca de quem esta no grupo.
 *
 * Funcao PURA: os dois precos entram por parametro. Quem consulta a loja e quem
 * recompoe a arte ficam no chamador (`automatica.js`).
 */

/** Faixas em pontos percentuais. */
export const TOLERANCIA_RECOMPOR_PCT = 2;
export const TOLERANCIA_DESCARTAR_PCT = 30;

/**
 * Decide o que fazer com a oferta a partir da variacao de preco.
 *
 * @param {{
 *   precoAcervo?: number|null,
 *   precoAtual?: number|null,
 *   limiteRecompor?: number,
 *   limiteDescartar?: number,
 * }} [dados]
 * @returns {{
 *   acao: 'publicar'|'recompor'|'descartar',
 *   motivo: string|null,
 *   variacaoPct: number|null,
 * }}
 */
export function decidirRevalidacao({
  precoAcervo = null,
  precoAtual = null,
  limiteRecompor = TOLERANCIA_RECOMPOR_PCT,
  limiteDescartar = TOLERANCIA_DESCARTAR_PCT,
} = {}) {
  const antigo = Number(precoAcervo);
  const novo = Number(precoAtual);

  // Sem preco novo confiavel nao da para comparar: publica como esta e registra.
  // Travar a publicacao porque a loja nao respondeu e pior que sair com o preco
  // que ja estava na arte.
  if (!Number.isFinite(novo) || novo <= 0) {
    return { acao: 'publicar', motivo: 'preco-nao-verificado', variacaoPct: null };
  }

  if (!Number.isFinite(antigo) || antigo <= 0) {
    // Nunca houve preco no acervo: adota o atual sem recompor (nada a comparar).
    return { acao: 'publicar', motivo: 'sem-preco-anterior', variacaoPct: null };
  }

  const variacaoPct = Math.abs((novo - antigo) / antigo) * 100;

  const tetoRecompor = Number.isFinite(Number(limiteRecompor))
    ? Math.max(0, Number(limiteRecompor))
    : TOLERANCIA_RECOMPOR_PCT;
  const tetoDescartar = Number.isFinite(Number(limiteDescartar))
    ? Math.max(tetoRecompor, Number(limiteDescartar))
    : TOLERANCIA_DESCARTAR_PCT;

  if (variacaoPct <= tetoRecompor) {
    // Ruido de centavo/arredondamento: recompor gastaria ffmpeg por nada.
    return { acao: 'publicar', motivo: null, variacaoPct };
  }

  if (variacaoPct > tetoDescartar) {
    // O desconto evaporou: publicar seria propaganda enganosa.
    return { acao: 'descartar', motivo: 'preco-subiu-demais', variacaoPct };
  }

  return { acao: 'recompor', motivo: null, variacaoPct };
}

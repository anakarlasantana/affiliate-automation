/**
 * janelas.js — quanto se publica em cada faixa do dia (FEAT-026).
 *
 * POR QUE existe: o teto do Instagram era um numero unico para as 24 horas. Na
 * madrugada isso significava o mesmo volume de 16h as 20h, quando ha muito mais
gente acordada comprando. Aqui o teto passa a depender da janela.
 *
 * Funcao PURA: a hora entra por parametro. O relogio fica no chamador, entao o
 * teste nao depende do fuso nem do momento em que roda.
 */

/**
 * Teto de stories valido agora.
 *
 * @param {{
 *   hora?: number,
 *   maxStoriesDia?: number,
 *   maxStoriesMadrugada?: number,
 *   horasSilencio?: Array<{inicio:number, fim:number}>,
 * }} [opcoes]
 * @returns {{teto: number, janela: 'madrugada'|'dia', motivo: string|null}}
 */
export function tetoEfetivoDeStories({
  hora = 12,
  maxStoriesDia = 100,
  maxStoriesMadrugada = 5,
  horasSilencio = [{ inicio: 0, fim: 7 }],
} = {}) {
  const noDia = Number(maxStoriesDia);
  const tetoDia = Number.isFinite(noDia) && noDia >= 0 ? noDia : 100;

  const h = Number(hora);
  const horaValida = Number.isFinite(h) ? ((Math.floor(h) % 24) + 24) % 24 : 12;

  const naMadrugada = (horasSilencio || []).some(
    (j) => j && horaValida >= Number(j.inicio) && horaValida < Number(j.fim),
  );

  // 0 desliga a restricao da madrugada (mesmo teto do dia).
  const daMadrugada = Number(maxStoriesMadrugada);
  const tetoMadrugada =
    Number.isFinite(daMadrugada) && daMadrugada > 0 ? daMadrugada : tetoDia;

  if (naMadrugada) {
    return {
      teto: Math.min(tetoDia, tetoMadrugada),
      janela: 'madrugada',
      motivo: 'madrugada: volume reduzido, sem pausar',
    };
  }

  return { teto: tetoDia, janela: 'dia', motivo: null };
}

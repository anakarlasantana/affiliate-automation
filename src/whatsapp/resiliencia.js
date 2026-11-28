/**
 * resiliencia.js — destravar o WhatsApp Web SEM reiniciar o processo (FEAT-023).
 *
 * Caso real (28/11): o `create()` ficou 420 s no estado `isLogged` enquanto o
 * `Auto close` decrementava — a pagina estava VIVA, so o handshake do WhatsApp
 * Web nao completava. A saida antiga (limpar cache + exit) derrubava a sessao
 * e exigia QR novo. O Plano B recarrega a pagina primeiro: o processo segue
 * vivo, os tokens ficam intactos e a conexao volta em segundos.
 *
 * Ordem das tentativas (CA-3):
 *   reload-pagina -> limpar-cache -> reconectar -> precisa-qr
 *
 * Nada aqui abre navegador nem toca em disco sozinho: `limparCacheDoPerfil` so
 * apaga os caches SEGUROS (GPUCache, Code Cache, ShaderCache, Cache do disco).
 * `Cookies`, `Local Storage` e `IndexedDB` guardam a sessao e sao preservados.
 */
import fs from 'node:fs';
import path from 'node:path';

/** Limite padrao de travamento, em segundos (documentado no .env.example). */
export const LIMITE_SEG_PADRAO = 90;

/** Subdiretorios do perfil do Chrome que guardam a sessao — NUNCA apagar. */
export const PRESERVAR = ['Cookies', 'Local Storage', 'IndexedDB', 'Session Storage'];

/** Subdiretorios de cache puro — seguros de apagar (o Chrome recria). */
export const CACHE_SEGURO = [
  'Default/GPUCache',
  'Default/Code Cache',
  'Default/ShaderCache',
  'Default/Cache',
  'Default/DawnGraphiteCache',
  'Default/DawnWebGPUCache',
  'GrShaderCache',
  'GraphiteDawnCache',
  'ShaderCache',
];

/**
 * Detecta se o cliente ficou parado no mesmo estado por tempo demais.
 *
 * @param {object} opts
 * @param {string} [opts.estado] estado atual reportado pelo wppconnect
 * @param {number|null} [opts.desde] marco (Date.now) em que o estado comecou; 0 e' valido
 * @param {number} [opts.agora] relogio de referencia (default: Date.now())
 * @param {number} [opts.limiteSeg] limite em segundos (default: LIMITE_SEG_PADRAO)
 * @returns {{travado: boolean, segundos: number, estado: string|null, limiteSeg: number}}
 */
export function detectarTravamento({
  estado = null,
  desde = null,
  agora = Date.now(),
  limiteSeg = LIMITE_SEG_PADRAO,
} = {}) {
  const limite = Number(limiteSeg) > 0 ? Number(limiteSeg) : LIMITE_SEG_PADRAO;
  const marcoValido = typeof desde === 'number' && Number.isFinite(desde);

  if (!estado || !marcoValido) {
    return { travado: false, segundos: 0, estado: estado || null, limiteSeg: limite };
  }

  const segundos = Math.max(0, Math.round((agora - desde) / 1000));
  return { travado: segundos >= limite, segundos, estado, limiteSeg: limite };
}

/**
 * Escolhe a acao da tentativa N (1-based). A ordem e' fixa (CA-3):
 * recarregar a pagina e' sempre a primeira, porque preserva o processo e a sessao.
 *
 * @param {object} opts
 * @param {number} opts.tentativa numero da tentativa (1 = primeira)
 * @param {number} [opts.limite] quantas tentativas antes de trocar de estrategia (default: 3)
 * @returns {{acao: string, tentativa: number, motivo: string|null}}
 */
export function planejarRecuperacao({ tentativa = 1, limite = 3 } = {}) {
  const n = Number.isFinite(Number(tentativa)) && Number(tentativa) > 0 ? Math.floor(Number(tentativa)) : 1;
  const teto = Number.isFinite(Number(limite)) && Number(limite) > 0 ? Math.floor(Number(limite)) : 3;
  if (n > teto) return { acao: 'precisa-qr', tentativa: n, motivo: 'tentativas-esgotadas' };

  const ordem = ['reload-pagina', 'limpar-cache', 'reconectar'];
  return { acao: ordem[n - 1] || 'precisa-qr', tentativa: n, motivo: null };
}

/**
 * Verifica se a pagina ainda responde (o "Auto close" continua contando).
 * Nunca lanca: qualquer erro significa "nao responde".
 *
 * @param {object|null} page pagina do puppeteer
 * @returns {Promise<boolean>}
 */
export async function paginaResponde(page) {
  if (!page || typeof page.evaluate !== 'function') return false;
  try {
    const vivo = await page.evaluate(() => 1);
    return vivo === 1;
  } catch {
    return false;
  }
}

/**
 * Recarrega a pagina. Nao mata o processo, nao toca em tokens/ (CA-2).
 *
 * @param {object|null} page pagina do puppeteer
 * @param {object} [opts]
 * @param {number} [opts.timeoutMs] tempo maximo do reload (default: 60 s)
 * @returns {Promise<{ok: boolean, motivo: string|null}>}
 */
export async function recarregarPagina(page, { timeoutMs = 60_000 } = {}) {
  if (!page || typeof page.reload !== 'function') {
    return { ok: false, motivo: 'sem-primitiva-reload' };
  }
  let timer = null;
  try {
    await Promise.race([
      Promise.resolve(page.reload()),
      new Promise((_, rej) => {
        timer = setTimeout(() => rej(new Error(`reload sem resposta em ${timeoutMs}ms`)), timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
      }),
    ]);
    return { ok: true, motivo: null };
  } catch (err) {
    return { ok: false, motivo: String(err?.message || err) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Apaga apenas os caches SEGUROS do perfil, preservando a sessao (CA-3).
 *
 * @param {string} dirPerfil diretorio do perfil do Chrome
 * @param {object} [io] injetavel para teste
 * @param {typeof fs} [io.fs]
 * @returns {{apagados: string[], preservados: string[], motivo: string|null}}
 */
export function limparCacheDoPerfil(dirPerfil, { fs: fsMod = fs } = {}) {
  const apagados = [];
  const preservados = [];

  for (const rel of CACHE_SEGURO) {
    const alvo = path.join(dirPerfil, rel);
    // Trava de seguranca: nunca apagar um caminho protegido, mesmo por engano.
    if (PRESERVAR.some((p) => alvo.includes(`${path.sep}${p}`))) {
      preservados.push(alvo);
      continue;
    }
    try {
      fsMod.rmSync(alvo, { recursive: true, force: true });
      apagados.push(alvo);
    } catch {
      // cache ocupado pelo Chrome: ignora, o proximo ciclo tenta de novo
    }
  }

  for (const p of PRESERVAR) {
    const alvo = path.join(dirPerfil, p);
    if (typeof fsMod.existsSync === 'function' && fsMod.existsSync(alvo)) preservados.push(alvo);
  }

  return { apagados, preservados, motivo: null };
}

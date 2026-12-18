/**
 * database.js
 * Deduplicação de ofertas com SQLite (better-sqlite3).
 */
import Database from 'better-sqlite3';
import path from 'node:path';
import { DATA_DIR, inicioDoDiaOperacional } from './config.js';

// FEAT-031: `DB_PATH` permite aos testes usarem um banco temporário (não sujar o
// `data/ofertas.db` de produção). Sem a env, é o banco de sempre.
const caminhoBanco = process.env.DB_PATH || path.join(DATA_DIR, 'ofertas.db');
const db = new Database(caminhoBanco);
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS fila_envio (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    loja TEXT,
    titulo TEXT,
    mensagem TEXT NOT NULL,
    url_limpa TEXT,
    chave_final TEXT,
    imagem_base64 TEXT,
    origem_foto TEXT DEFAULT '',
    meu_link TEXT DEFAULT '',
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS ofertas_enviadas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    url_limpa TEXT UNIQUE NOT NULL,
    contabiliza INTEGER NOT NULL DEFAULT 1,
    data_envio TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );
`);

/**
 * Idempotência do Direct (FEAT-005): a Meta reenvia o webhook e ninguém pode
 * receber a mesma DM duas vezes. Guarda só o mínimo (mid + igsid), sem o
 * conteúdo da mensagem — retenção mínima por LGPD.
 */
db.exec(`
  CREATE TABLE IF NOT EXISTS direct_respondidos (
    mid TEXT PRIMARY KEY,
    igsid TEXT,
    respondido_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );
`);

const stmtDirectExiste = db.prepare('SELECT 1 FROM direct_respondidos WHERE mid = ? LIMIT 1');
const stmtDirectMarca = db.prepare(
  'INSERT OR IGNORE INTO direct_respondidos (mid, igsid) VALUES (?, ?)',
);

/** @param {string} mid id da mensagem do Instagram */
export function directJaRespondido(mid) {
  if (!mid) return false;
  return Boolean(stmtDirectExiste.get(mid));
}

/** Marca a mensagem como respondida (idempotente). */
export function marcarDirectRespondido(mid, igsid) {
  if (!mid) return false;
  return stmtDirectMarca.run(mid, igsid || null).changes > 0;
}

/**
 * Mids respondidos nas últimas N horas — usado no boot do servidor para a
 * idempotência sobreviver a um restart (a Meta reenvia webhook).
 */
export function listarDirectRespondidos(horas = 24) {
  const janela = Math.max(1, Math.min(24 * 30, parseInt(horas, 10) || 24));
  return db
    .prepare(
      `SELECT mid, igsid FROM direct_respondidos
        WHERE respondido_em >= datetime('now', ?)`,
    )
    .all(`-${janela} hours`);
}

/* ================= FEAT-029: media_id -> oferta e idempotencia ================= */

/**
 * Índice `media_id -> oferta` (FEAT-029).
 *
 * POR QUE existe: quando alguém comenta (Feed/Reels) ou responde ao Story, a
 * Meta manda o `media.id` — precisamos saber QUAL oferta/link gerou aquela
 * interação. O `acervo.json` é por chave de produto (e um mesmo produto tem
 * story, post e reel, cada um com seu mediaId); varre-lo por mediaId seria
 * O(n). Aqui o mediaId é chave primária: lookup O(1). Guarda só o mínimo
 * (sem conteúdo do usuário) — retenção mínima por LGPD.
 *
 * `expira_em`: preenchido só para STORY (TTL configurável); feed/reel = NULL.
 */
db.exec(`
  CREATE TABLE IF NOT EXISTS media_ofertas (
    media_id TEXT PRIMARY KEY,
    post_type TEXT NOT NULL,
    chave TEXT NOT NULL,
    titulo TEXT,
    affiliate_url TEXT,
    chave_url TEXT,
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    expira_em TIMESTAMP
  );
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_media_ofertas_expira ON media_ofertas (expira_em)');

/**
 * Idempotência unificada do motor de interação (FEAT-029): cobre comentário
 * (`comment:<id>`) e DM (`dm:<mid>`). A chave do evento é única (INSERT OR
 * IGNORE), então reenvio da Meta nunca gera DM nem resposta duplicada.
 */
db.exec(`
  CREATE TABLE IF NOT EXISTS interacoes_respondidas (
    chave_evento TEXT PRIMARY KEY,
    tipo TEXT NOT NULL,
    igsid TEXT,
    media_id TEXT,
    status TEXT NOT NULL DEFAULT 'pendente',
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );
`);

const stmtMediaInsere = db.prepare(
  `INSERT OR REPLACE INTO media_ofertas
     (media_id, post_type, chave, titulo, affiliate_url, chave_url, criado_em, expira_em)
   VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP), ?)`,
);
const stmtMediaBusca = db.prepare('SELECT * FROM media_ofertas WHERE media_id = ? LIMIT 1');
const stmtInteracaoInsere = db.prepare(
  `INSERT OR IGNORE INTO interacoes_respondidas (chave_evento, tipo, igsid, media_id)
   VALUES (?, ?, ?, ?)`,
);
const stmtInteracaoStatus = db.prepare(
  `UPDATE interacoes_respondidas
      SET status = ?, atualizado_em = CURRENT_TIMESTAMP
    WHERE chave_evento = ?`,
);
const stmtInteracaoBusca = db.prepare(
  'SELECT * FROM interacoes_respondidas WHERE chave_evento = ? LIMIT 1',
);

/**
 * Registra o vínculo `media_id -> oferta` ao publicar. Idempotente por mediaId
 * (INSERT OR REPLACE) — republicar o mesmo mediaId só atualiza metadados.
 *
 * @param {{mediaId:string, postType?:string, chave:string, titulo?:string,
 *   affiliateUrl?:string|null, chaveUrl?:string|null, expiraEm?:string|null,
 *   criadoEm?:string|null}} dados
 * @returns {boolean} true se gravou
 */
export function registrarMediaOferta({
  mediaId,
  postType = 'IMAGE',
  chave,
  titulo = '',
  affiliateUrl = null,
  chaveUrl = null,
  expiraEm = null,
  criadoEm = null,
} = {}) {
  if (!mediaId || !chave) return false;
  stmtMediaInsere.run(
    String(mediaId),
    String(postType),
    String(chave),
    titulo || null,
    affiliateUrl || null,
    chaveUrl || null,
    criadoEm || null,
    expiraEm || null,
  );
  return true;
}

/**
 * Busca a oferta de um mediaId. Aplica o TTL de STORY:
 * `expira_em` preenchido e já vencido -> devolve `{ ..., expirado: true }`.
 * Feed/Reel têm `expira_em` NULL e nunca expiram.
 *
 * @param {string} mediaId
 * @param {{agora?:Date|number}} [opcoes]
 * @returns {object|null}
 */
export function buscarMediaOferta(mediaId, { agora = new Date() } = {}) {
  if (!mediaId) return null;
  const linha = stmtMediaBusca.get(String(mediaId));
  if (!linha) return null;

  const expira = linha.expira_em ? Date.parse(`${linha.expira_em}Z`) : null;
  const agoraMs = agora instanceof Date ? agora.getTime() : Number(agora);
  const expirado =
    Number.isFinite(expira) && expira <= (Number.isFinite(agoraMs) ? agoraMs : Date.now());
  return { ...linha, expirado };
}

/**
 * Idempotência atômica: tenta reservar a chave do evento.
 * @returns {boolean} true = primeira vez (pode responder); false = já tratado.
 */
export function reservarInteracao(chaveEvento, { tipo = 'DM', igsid = null, mediaId = null } = {}) {
  if (!chaveEvento) return false;
  return stmtInteracaoInsere.run(chaveEvento, tipo, igsid, mediaId).changes > 0;
}

/** Atualiza o status de uma interação (`pendente`/`enviado`/`erro`/`ignorado`). */
export function marcarInteracaoStatus(chaveEvento, status) {
  if (!chaveEvento || !status) return false;
  return stmtInteracaoStatus.run(status, chaveEvento).changes > 0;
}

/** Lê uma interação pela chave (para testes/diagnóstico). */
export function buscarInteracao(chaveEvento) {
  if (!chaveEvento) return null;
  return stmtInteracaoBusca.get(chaveEvento) || null;
}

// Migração idempotente: `contabiliza` separa DEDUPLICAÇÃO (0) de ENVIO (1).

// Antes, cada oferta gravava 2 linhas (URL limpa + chave do produto) e as duas
// contavam no limite diário — o MAX_ENVIOS_DIA valia pela metade.
const colunasOfertas = db.prepare('PRAGMA table_info(ofertas_enviadas)').all();
if (!colunasOfertas.some((coluna) => coluna.name === 'contabiliza')) {
  db.transaction(() => {
    db.exec('ALTER TABLE ofertas_enviadas ADD COLUMN contabiliza INTEGER NOT NULL DEFAULT 1');
    // Histórico: mantém contável só a 1ª linha de cada segundo — a fila
    // anti-ban nunca envia duas ofertas no mesmo segundo.
    db.exec(
      `UPDATE ofertas_enviadas SET contabiliza = 0
       WHERE id NOT IN (SELECT MIN(id) FROM ofertas_enviadas GROUP BY data_envio)`
    );
  })();
  console.log('🗃️  Migração: deduplicação x contagem diária separadas.');
}

// Migração idempotente: origem da foto + meu link na fila (cascata de imagem).
for (const [col, tipo] of [['origem_foto', 'TEXT DEFAULT \'\''], ['meu_link', 'TEXT DEFAULT \'\'']]) {
  const cols = db.prepare('PRAGMA table_info(fila_envio)').all();
  if (!cols.some((c) => c.name === col)) {
    db.exec(`ALTER TABLE fila_envio ADD COLUMN ${col} ${tipo}`);
    console.log(`🗃️  Migração: coluna fila_envio.${col} criada.`);
  }
}

const stmtBusca = db.prepare('SELECT 1 FROM ofertas_enviadas WHERE url_limpa = ? LIMIT 1');
const stmtInsere = db.prepare('INSERT OR IGNORE INTO ofertas_enviadas (url_limpa, contabiliza) VALUES (?, ?)');
// A virada do dia usa o FUSO DE OPERACAO (config), nao o fuso do servidor:
// num VPS em UTC o limite diario zeraria as 21h de Brasilia.
const stmtContaHoje = db.prepare(
  'SELECT COUNT(*) AS total FROM ofertas_enviadas WHERE contabiliza = 1 AND data_envio >= ?'
);

/**
 * A chave (URL limpa ou identidade do produto, ex.: "produto:meli:MLB123")
 * já foi divulgada?
 * @param {string} chave
 * @returns {boolean} true se a chave já foi enviada.
 */
export function jaFoiEnviada(chave) {
  return !!stmtBusca.get(chave);
}

/**
 * Registra uma chave após envio bem-sucedido.
 * @param {string} chave URL limpa ou identidade do produto
 * @param {boolean} contabiliza true = conta no limite diário (apenas a chave
 *   principal da oferta; as demais servem só para deduplicação).
 */
export function registrarEnvio(chave, contabiliza = true) {
  stmtInsere.run(chave, contabiliza ? 1 : 0);
}

/**
 * Quantas ofertas já foram enviadas hoje (para o limite diário).
 * @returns {number}
 */
export function contarEnviosHoje() {
  return stmtContaHoje.get(inicioDoDiaOperacional()).total;
}

/**
 * De ONDE veio a foto das ofertas já enfileiradas (cascata de imagem).
 *
 * Serve para enxergar a saúde da cascata sem abrir o log: quando o contador
 * de `placeholder` cresce, a oferta saiu SEM foto real e vale investigar a
 * loja/URL. `site:galeria` e `loja:api-imagem` são o Nível 2.5.
 * @returns {{origem: string, total: number}[]} mais frequente primeiro
 */
export function contarOrigemDasFotos() {
  return db
    .prepare(
      `SELECT origem_foto AS origem, COUNT(*) AS total
         FROM fila_envio
        WHERE origem_foto IS NOT NULL AND origem_foto <> ''
        GROUP BY origem_foto
        ORDER BY total DESC`
    )
    .all();
}

/* ================= Fila persistente de envios ================= */

const stmtFilaInsere = db.prepare(
  'INSERT INTO fila_envio (loja, titulo, mensagem, url_limpa, chave_final, imagem_base64, origem_foto, meu_link) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
);
const stmtFilaLista = db.prepare('SELECT * FROM fila_envio ORDER BY id ASC');
const stmtFilaRemove = db.prepare('DELETE FROM fila_envio WHERE id = ?');

/**
 * Persiste um item na fila (sobrevive a reinicio do app).
 * @returns {number} id da linha (usado para remover apos o envio).
 */
export function enfileirarDb({ loja = '', titulo = '', mensagem = null, mensagemFinal = null, urlLimpa = '', chaveFinal = '', imagemBase64 = null, origemFoto = '', meuLink = '' }) {
  const texto = mensagem || mensagemFinal;
  if (!texto) throw new Error('enfileirarDb: item sem texto de mensagem (mensagem/mensagemFinal vazios)');
  return stmtFilaInsere.run(loja, titulo, texto, urlLimpa, chaveFinal, imagemBase64, origemFoto || '', meuLink || '').lastInsertRowid;
}

/** Lista os itens pendentes da fila, na ordem de chegada. */
export function listarFilaDb() {
  return stmtFilaLista.all();
}

/** Remove um item da fila apos envio bem-sucedido. */
export function removerDaFilaDb(id) {
  stmtFilaRemove.run(id);
}

/* ================= FEAT-031: backfill do acervo -> media_ofertas ================= */

/**
 * Deriva a linha de `media_ofertas` a partir de uma entrada do acervo.
 * PURO: recebe `{chave, registro}` e devolve o objeto ou null (sem mediaId).
 *
 * Regras: `:post` -> IMAGE, `:reel` -> REEL, resto -> STORY; `expira_em` só p/
 * STORY (publicadoEm + STORY_TTL_HORAS); `affiliate_url` = `link` do acervo.
 *
 * @param {string} chave
 * @param {object} registro
 * @param {{storyTtlHoras?:number}} [opcoes]
 */
export function derivarMediaOfertaDoAcervo(chave, registro, { storyTtlHoras = 48 } = {}) {
  if (!chave || !registro || !registro.mediaId) return null;
  const k = String(chave);
  const formato = registro.formato || (k.includes(':') ? 'post' : 'story');
  const postType = k.endsWith(':reel') || formato === 'reel'
    ? 'REEL'
    : k.endsWith(':post') || formato === 'post'
      ? 'IMAGE'
      : 'STORY';
  const quando = Date.parse(registro.publicadoEm || '');
  const ttlMs = Number(storyTtlHoras) > 0 ? Number(storyTtlHoras) * 3600_000 : 0;
  const expiraEm =
    postType === 'STORY' && Number.isFinite(quando) && ttlMs > 0
      ? new Date(quando + ttlMs).toISOString().slice(0, 19).replace('T', ' ')
      : null;
  return {
    mediaId: String(registro.mediaId),
    postType,
    chave: k,
    titulo: registro.titulo || '',
    affiliateUrl: registro.link || null,
    chaveUrl: k.replace(/:post$|:reel$/, '').replace(/[^A-Za-z0-9_-]/g, '-'),
    expiraEm,
  };
}

/**
 * Backfill: grava em `media_ofertas` o vínculo de TODAS as entradas do acervo
 * que já foram publicadas (`publicadoEm`+`mediaId`). Idempotente (INSERT OR
 * REPLACE por media_id). Devolve quantas linhas derivou.
 *
 * @param {Record<string, object>} acervo
 * @param {{storyTtlHoras?:number}} [opcoes]
 * @returns {{gravadas:number, ignoradas:number}}
 */
export function backfillMediaOfertasDoAcervo(acervo, opcoes = {}) {
  let gravadas = 0;
  let ignoradas = 0;
  for (const [chave, registro] of Object.entries(acervo || {})) {
    const dados = derivarMediaOfertaDoAcervo(chave, registro, opcoes);
    if (!dados) {
      ignoradas += 1;
      continue;
    }
    if (registrarMediaOferta(dados)) gravadas += 1;
  }
  return { gravadas, ignoradas };
}

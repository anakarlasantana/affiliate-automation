#!/usr/bin/env node
/**
 * verificar-comentarios.mjs — confere/assina o webhook `comments` na conta IG.
 *
 * POR QUE existe: o campo `comments` do objeto Instagram só dispara depois de
 * DUAS coisas: (1) o app estar assinado no painel (Callback URL + verify_token)
 * e (2) a conta estar inscrita via `POST /{ig-user-id}/subscribed_apps`. A
 * segunda é mutação e a Meta recusa sem a permissão `instagram_manage_comments`
 * (erro #200) — aqui isso aparece explícito em vez de virar um curl no escuro.
 *
 * Uso:
 *   node scripts/verificar-comentarios.mjs            # READ-ONLY: mostra o que está assinado
 *   node scripts/verificar-comentarios.mjs --assinar  # POST subscribed_apps (subscribed_fields=comments)
 *
 * Sem credencial no .env: imprime SKIP e sai com 0 (não quebra o gate).
 */
import config from '../src/config.js';

const GRAPH = 'https://graph.facebook.com';
const versao = config.instagram.graphVersion || 'v21.0';
const userId = config.instagram.userId;
const token = config.instagram.token;

if (!userId || !token) {
  console.log('SKIP · Instagram sem credencial (defina IG_USER_ID e IG_ACCESS_TOKEN).');
  process.exit(0);
}

const endpoint = `${GRAPH}/${versao}/${userId}/subscribed_apps`;
const assinar = process.argv.includes('--assinar');

async function lerEscopos() {
  // debug_token é read-only e diz exatamente quais permissões o token tem.
  const r = await fetch(
    `${GRAPH}/${versao}/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(token)}`,
  );
  const j = await r.json();
  return Array.isArray(j?.data?.scopes) ? j.data.scopes : [];
}

async function lerAssinaturas() {
  const r = await fetch(`${endpoint}?access_token=${encodeURIComponent(token)}`);
  return { status: r.status, corpo: await r.json() };
}

try {
  const escopos = await lerEscopos();
  const temPermissao = escopos.includes('instagram_manage_comments');
  console.log(`contas IG ${userId} · escopos do token: ${escopos.join(', ') || '(nenhum)'}`);
  console.log(
    `permissao instagram_manage_comments: ${temPermissao ? 'OK' : 'FALTANDO (App Review no painel)'}`,
  );

  if (assinar) {
    const r = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `subscribed_fields=comments&access_token=${encodeURIComponent(token)}`,
    });
    const j = await r.json();
    if (r.ok) {
      console.log('OK · subscribed_fields=comments assinado na conta.');
    } else {
      console.error(`FALHOU · ${j?.error?.message || r.status}`);
      process.exitCode = 1;
    }
  }

  const atual = await lerAssinaturas();
  console.log('subscribed_apps atual:', JSON.stringify(atual.corpo?.data ?? atual.corpo).slice(0, 600));
} catch (erro) {
  console.error(`FALHOU · ${erro.message}`);
  process.exit(1);
}

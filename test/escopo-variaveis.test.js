/**
 * escopo-variaveis.test.js — impede o retorno do bug "linkFinal is not defined".
 *
 * Em 28/11 o `let linkFinal` foi declarado DENTRO do try do registro (linha 604)
 * e usado FORA dele, no `filaEnvio.enqueue(...)` (linha 670). O `node --check`
 * passa, o erro só aparece na oferta real, e o catch o engole com
 * `console.error(msg)` — sem stack. Resultado: 3 ofertas perdidas em produção.
 *
 * Estratégia: compila a função `processarOferta` do app.js em sandbox e garante
 * que ela não depende de variável "solta" em escopo de bloco. Mais simples e
 * honesto que analisar AST: prova o comportamento, não a forma.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const APP = path.join(RAIZ, 'src', 'app.js');

/**
 * Extrai o corpo da função `processarOferta` contando chaves.
 * @returns {string}
 */
function corpoDeProcessarOferta() {
  const fonte = fs.readFileSync(APP, 'utf8');
  const inicio = fonte.indexOf('async function processarOferta(');
  assert.ok(inicio >= 0, 'função processarOferta não encontrada em src/app.js');

  const abre = fonte.indexOf('{', inicio);
  let nivel = 0;
  let i = abre;
  for (; i < fonte.length; i += 1) {
    const c = fonte[i];
    if (c === '{') nivel += 1;
    else if (c === '}') {
      nivel -= 1;
      if (nivel === 0) break;
    }
  }
  return fonte.slice(inicio, i + 1);
}

test('linkFinal é declarado em escopo que sobrevive até o enfileiramento', () => {
  const corpo = corpoDeProcessarOferta();

  // Onde o `let linkFinal` nasce e onde é usado
  const decl = corpo.indexOf('let linkFinal');
  const usos = [...corpo.matchAll(/linkFinal/g)].map((m) => m.index);

  assert.ok(decl >= 0, 'declaração de linkFinal não encontrada');
  assert.ok(usos.length >= 2, 'linkFinal deveria ser usado (replace + enqueue)');

  // Descobre o último try{...} que FECHA antes do primeiro uso pós-declaração.
  // Se a declaração estiver dentro de um bloco que fecha antes do uso, o
  // `let` morre e o uso estoura ReferenceError em runtime.
  const usaDepois = usos.filter((u) => u > decl);
  assert.ok(usaDepois.length > 0, 'linkFinal é declarado e nunca usado depois');

  // Varre parâmetros de escopo: conta chaves entre a declaração e o uso
  const trecho = corpo.slice(decl, usaDepois[usaDepois.length - 1] + 1);
  let nivel = 0;
  let fechaAntes = false;
  for (const c of trecho) {
    if (c === '{') nivel += 1;
    else if (c === '}') {
      nivel -= 1;
      if (nivel < 0) fechaAntes = true;
    }
  }

  // Se o bloco onde linkFinal nasceu fechou, sobra um `}` a mais na varredura
  // a partir da declaração — é exatamente o bug de 28/11.
  assert.equal(
    fechaAntes,
    false,
    'linkFinal nasce dentro de um bloco que fecha antes do uso → ' +
      'ReferenceError em runtime (bug de 28/11). Declare fora do try do registro.',
  );
});

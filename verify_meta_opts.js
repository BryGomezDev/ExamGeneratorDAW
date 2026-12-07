#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const META_OPT = /\b(todas|ninguna|ninguno|ambas|ambos)\b|\b[a-d]\) ?y ?[a-d]\)|\b[a-d] y [a-d]\b/i;
const hasMetaOption = opts => opts.some(o => META_OPT.test(o));

function parseQuestionsNew(content) {
  const questions = [];
  const raw = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = raw.split(/\n(?=PREGUNTA:)/);
  for (const block of blocks) {
    const lines = block.split('\n');
    const fields = {};
    let currentKey = null;
    let inCodeBlock = false;
    for (const line of lines) {
      if (line.startsWith('```')) {
        inCodeBlock = !inCodeBlock;
        if (currentKey) fields[currentKey] += '\n' + line;
        continue;
      }
      if (inCodeBlock) {
        if (currentKey) fields[currentKey] += '\n' + line;
        continue;
      }
      const m = line.match(/^(PREGUNTA|A|B|C|D|RESPUESTA|EXPLICACION):\s*(.*)/);
      if (m) { currentKey = m[1]; fields[currentKey] = m[2].trim(); }
      else if (currentKey && line.trim()) { fields[currentKey] += ' ' + line.trim(); }
    }
    if (!fields.PREGUNTA || !fields.A || !fields.RESPUESTA) continue;
    const opts = ['A','B','C','D'].map(k => fields[k]||null).filter(Boolean);
    const respLetter = fields.RESPUESTA.trim().toUpperCase();
    const correctIdx = ['A','B','C','D'].indexOf(respLetter);
    questions.push({ question: fields.PREGUNTA, options: opts, correct: correctIdx === -1 ? 0 : correctIdx });
  }
  return questions;
}

// Collect all txt files
const dataDir = path.join(__dirname, 'data');
const files = [];
for (const subject of fs.readdirSync(dataDir)) {
  const subjectDir = path.join(dataDir, subject);
  if (!fs.statSync(subjectDir).isDirectory()) continue;
  for (const f of fs.readdirSync(subjectDir)) {
    if (/^(u\d+|ps)\.txt$/.test(f)) {
      files.push(path.join(subjectDir, f));
    }
  }
}
files.sort();

const KNOWN_FP = { file: path.join(dataDir, 'prog', 'u15.txt'), qIndex: 5 }; // Q6 = index 5

let totalQuestions = 0;
let totalMarked = 0;
const exceptions = [];
const knownFpHit = [];

for (const file of files) {
  const content = fs.readFileSync(file, 'utf8');
  const questions = parseQuestionsNew(content);
  const relFile = path.relative(__dirname, file).replace(/\\/g, '/');

  for (let i = 0; i < questions.length; i++) {
    totalQuestions++;
    const q = questions[i];
    if (!hasMetaOption(q.options)) continue;
    totalMarked++;

    const lastIdx = q.options.length - 1;
    const metaIdx = q.options.findIndex(o => META_OPT.test(o));

    if (metaIdx !== lastIdx) {
      const isKnownFp =
        file === KNOWN_FP.file && i === KNOWN_FP.qIndex;

      const entry = {
        file: relFile,
        qNum: i + 1,
        metaOpt: q.options[metaIdx],
        metaIdx,
        lastIdx,
        question: q.question.slice(0, 80),
      };

      if (isKnownFp) {
        knownFpHit.push(entry);
      } else {
        exceptions.push(entry);
      }
    }
  }
}

console.log('=== verify_meta_opts results ===\n');
console.log(`Files scanned : ${files.length}`);
console.log(`Total questions: ${totalQuestions}`);
console.log(`Meta-option marked: ${totalMarked}\n`);

if (knownFpHit.length > 0) {
  console.log('Known false positive (prog/u15.txt Q6 — "ambas librerías"):');
  for (const e of knownFpHit) {
    console.log(`  [FP] ${e.file} | Q${e.qNum} | "${e.metaOpt}" at index ${e.metaIdx} (last=${e.lastIdx})`);
  }
  console.log();
} else {
  console.log('Known false positive (prog/u15.txt Q6): not encountered\n');
}

if (exceptions.length === 0) {
  console.log('No unexpected exceptions. All meta options are correctly in the last position.');
  process.exit(0);
} else {
  console.log(`UNEXPECTED EXCEPTIONS (${exceptions.length}):`);
  for (const e of exceptions) {
    console.log(`  ${e.file} | Q${e.qNum} | meta="${e.metaOpt}" at index ${e.metaIdx} (last=${e.lastIdx})`);
    console.log(`    Q: "${e.question}"`);
  }
  process.exit(1);
}

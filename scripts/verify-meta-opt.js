'use strict';

const fs   = require('fs');
const path = require('path');

// ── Regexes (copied from public/index.html) ──────────────────────────────────
const META_OPT   = /\b(todas|ninguna|ninguno|ambas|ambos)\b|\b[a-d]\) ?y ?[a-d]\)|\b[a-d] y [a-d]\b|\btodos los anteriores\b|\blas dos (anteriores|primeras)\b/i;
const EXPL_LETTERS = /\b(opci[oó]n(es)?|respuestas?|alternativas?)\s+[A-D]\b|\b[A-D]\)|\b[A-D] (y|o|e) [A-D]\b|\b[A-D], [A-D]\b/;
const keepOrder  = q => q.options.some(o => META_OPT.test(o)) || EXPL_LETTERS.test(q.explanation || '');

const META_OPT_OLD = /\b(todas|ninguna|ninguno|ambas|ambos)\b|\b[a-d]\) ?y ?[a-d]\)|\b[a-d] y [a-d]\b/i;
const keepOrderOld = q => q.options.some(o => META_OPT_OLD.test(o)) || EXPL_LETTERS.test(q.explanation || '');

// ── Parser ────────────────────────────────────────────────────────────────────
function parseFile(filePath) {
  const raw     = fs.readFileSync(filePath, 'utf8');
  const blocks  = raw.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean);
  const results = [];

  for (const block of blocks) {
    const lines = block.split('\n').map(l => l.trim());
    let text = '', options = [], answer = '', explanation = '';

    for (const line of lines) {
      if (line.startsWith('PREGUNTA:'))    text        = line.slice(9).trim();
      else if (/^[A-D]:/.test(line))       options.push(line.slice(2).trim());
      else if (line.startsWith('RESPUESTA:')) answer   = line.slice(9).trim();
      else if (line.startsWith('EXPLICACION:')) explanation = line.slice(12).trim();
    }

    if (text && options.length === 4 && answer) {
      results.push({ text, options, answer, explanation });
    }
  }
  return results;
}

// ── Load all question files ───────────────────────────────────────────────────
const ROOT     = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const allQuestions = [];

for (const subj of fs.readdirSync(DATA_DIR)) {
  const subjDir = path.join(DATA_DIR, subj);
  if (!fs.statSync(subjDir).isDirectory()) continue;

  for (const fname of fs.readdirSync(subjDir)) {
    if (!/^(u\d+|ps)\.txt$/.test(fname)) continue;
    const filePath = path.join(subjDir, fname);
    const fileKey  = `${subj}/${fname.replace('.txt', '')}`;
    const qs = parseFile(filePath);
    qs.forEach((q, i) => allQuestions.push({ ...q, file: fileKey, questionIndex: i + 1 }));
  }
}

// ── Summary counts ────────────────────────────────────────────────────────────
const beforeCount = allQuestions.filter(keepOrderOld).length;
const afterCount  = allQuestions.filter(keepOrder).length;

// ── Helper to get questions for a file key ────────────────────────────────────
const byFile = fileKey => allQuestions.filter(q => q.file === fileKey);

// ── CHECK (a) — required marks ────────────────────────────────────────────────
const checkA = [
  { file: 'lm/u1',   match: q => q.text.includes('XML se incluye en el tipo de lenguaje'),           label: 'lm/u1 "XML se incluye..."' },
  { file: 'lm/u4',   match: (q, i) => i === 2,   label: 'lm/u4 P3' },
  { file: 'lm/u5',   match: (q, i) => i === 2,   label: 'lm/u5 P3' },
  { file: 'lm/u6',   match: (q, i) => i === 1,   label: 'lm/u6 P2' },
  { file: 'lm/u7',   match: (q, i) => i === 7,   label: 'lm/u7 P8' },
  { file: 'prog/u7',  match: (q, i) => i === 2,  label: 'prog/u7 P3' },
  { file: 'prog/u14', match: (q, i) => i === 0,  label: 'prog/u14 P1' },
  { file: 'prog/u14', match: (q, i) => i === 8,  label: 'prog/u14 P9' },
  { file: 'si/u4',    match: (q, i) => i === 6,  label: 'si/u4 P7' },
];

console.log('\n=== BEFORE (old META_OPT) ===');
console.log(`Total keepOrder questions: ${beforeCount}`);

console.log('\n=== AFTER (new META_OPT) ===');
console.log(`Total keepOrder questions: ${afterCount}`);
console.log(`New matches added: ${afterCount - beforeCount}`);

console.log('\n=== CHECK (a) — required marks ===');
let aPass = 0;
for (const spec of checkA) {
  const qs = byFile(spec.file);
  // Find by content match first; fall back to index match
  let q;
  if (spec.match.length === 1) {
    // text-based match
    q = qs.find(x => spec.match(x));
  } else {
    // index-based match (0-based position in file)
    const targetIdx = qs.findIndex((x, i) => spec.match(x, i));
    q = qs[targetIdx];
  }

  if (!q) {
    console.log(`  [FAIL] ${spec.label} — question not found in parsed data`);
    continue;
  }

  const passes = keepOrder(q);
  const triggerOpt = q.options.find(o => META_OPT.test(o));
  const triggerExpl = EXPL_LETTERS.test(q.explanation || '');
  let trigger = '';
  if (triggerOpt) trigger = `option "${triggerOpt}" matches META_OPT`;
  else if (triggerExpl) trigger = `explanation matches EXPL_LETTERS`;
  else trigger = 'no trigger found';

  const truncText = q.text.length > 60 ? q.text.slice(0, 60) + '…' : q.text;
  const status = passes ? 'PASS' : 'FAIL';
  if (passes) aPass++;
  console.log(`  [${status}] ${spec.label} | Q${q.questionIndex}: "${truncText}" | trigger: ${trigger}`);
}
console.log(`\nPASSED: ${aPass}/9  FAILED: ${9 - aPass}/9`);

// ── CHECK (b) — false positive guard ─────────────────────────────────────────
const checkB = [
  { file: 'lm/u6',   qIdx: 2, optContains: 'Todos los elementos menos el último',   label: 'lm/u6 P3 opt C' },
  { file: 'prog/u13', qIdx: 3, optContains: 'Todos los campos se guardan siempre',   label: 'prog/u13 P4 opt A' },
  { file: 'ipe/u5',   qIdx: 9, optContains: 'todos los integrantes',                 label: 'ipe/u5 P10 opt D' },
  { file: 'si/u4',    qIdx: 0, optContains: 'Grupo de todos los usuarios estándar',  label: 'si/u4 P1 opt C' },
  { file: 'si/u4',    qIdx: 3, optContains: 'Lista todos los grupos secundarios',    label: 'si/u4 P4 opt B' },
  { file: 'lm/u8',    qIdx: 6, optContains: 'todo en una única herramienta',         label: 'lm/u8 P7 opt B' },
];

console.log('\n=== CHECK (b) — false positive guard ===');
let bPass = 0;
for (const spec of checkB) {
  const qs = byFile(spec.file);
  const q  = qs[spec.qIdx];
  if (!q) {
    console.log(`  [FAIL] ${spec.label} — question not found (file has ${qs.length} questions)`);
    continue;
  }

  const opt = q.options.find(o => o.includes(spec.optContains));
  if (!opt) {
    console.log(`  [FAIL] ${spec.label} — option containing "${spec.optContains}" not found`);
    console.log(`         Available options: ${q.options.join(' | ')}`);
    continue;
  }

  const matched = META_OPT.test(opt);
  const status  = matched ? 'FAIL' : 'PASS';
  if (!matched) bPass++;
  console.log(`  [${status}] ${spec.label} | option: "${opt}" | META_OPT match: ${matched}`);
}
console.log(`\nPASSED: ${bPass}/6  FAILED: ${6 - bPass}/6`);

// ── CHECK (c) — special option order ─────────────────────────────────────────
console.log('\n=== CHECK (c) — special option order ===');
const SKIP_C = 'prog/u15';
let violations = 0;

for (const q of allQuestions) {
  if (!keepOrder(q)) continue;

  // Find which options trigger META_OPT
  const matchingIndices = q.options
    .map((o, i) => ({ o, i }))
    .filter(({ o }) => META_OPT.test(o))
    .map(({ i }) => i);

  if (matchingIndices.length === 0) continue;

  // Known exception
  if (q.file === SKIP_C) continue;

  // All matching options must occupy the last N positions
  const n = matchingIndices.length;
  const expectedStart = 4 - n; // e.g. 1 match → must be index 3; 2 matches → indices 2,3
  const allLast = matchingIndices.every(i => i >= expectedStart);

  if (!allLast) {
    violations++;
    const matchedOpts = matchingIndices.map(i => `[${i}]"${q.options[i]}"`).join(', ');
    const truncText = q.text.length > 60 ? q.text.slice(0, 60) + '…' : q.text;
    console.log(`  VIOLATION: ${q.file} P${q.questionIndex}: "${truncText}"`);
    console.log(`             META_OPT options at positions ${matchingIndices.join(',')} (need >= ${expectedStart}): ${matchedOpts}`);
  }
}

if (violations === 0) {
  console.log('  No violations');
}
console.log('');

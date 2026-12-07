const fs = require('fs');
const path = require('path');

const META_OPT = /\b(todas|ninguna|ninguno|ambas|ambos)\b|\b[a-d]\) ?y ?[a-d]\)|\b[a-d] y [a-d]\b/i;
const EXPL_LETTERS = /\b(opci[oó]n(es)?|respuestas?|alternativas?)\s+[A-D]\b|\b[A-D]\)|\b[A-D] (y|o|e) [A-D]\b|\b[A-D], [A-D]\b/;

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
    questions.push({
      question: fields.PREGUNTA,
      options: opts,
      correct: correctIdx === -1 ? 0 : correctIdx,
      explanation: fields.EXPLICACION || null
    });
  }
  return questions;
}

const DATA_DIR = path.join(__dirname, 'data');

// Walk data/*/u*.txt and data/*/ps.txt
const files = [];
for (const subj of fs.readdirSync(DATA_DIR)) {
  const subjDir = path.join(DATA_DIR, subj);
  if (!fs.statSync(subjDir).isDirectory()) continue;
  for (const f of fs.readdirSync(subjDir)) {
    if (/^u\d+\.txt$/.test(f) || f === 'ps.txt') {
      files.push(path.join(subjDir, f));
    }
  }
}

let total = 0, onlyOpts = 0, onlyExpl = 0, both = 0;
const falsePosibles = [];

for (const file of files.sort()) {
  const content = fs.readFileSync(file, 'utf8');
  const qs = parseQuestionsNew(content);
  const rel = path.relative(DATA_DIR, file);

  qs.forEach((q, idx) => {
    total++;
    const byOpts = q.options.some(o => META_OPT.test(o));
    const byExpl = EXPL_LETTERS.test(q.explanation || '');
    const marked = byOpts || byExpl;

    if (byOpts && byExpl) both++;
    else if (byOpts) onlyOpts++;
    else if (byExpl) onlyExpl++;

    // Flag potential false positives: byExpl && !byOpts
    if (byExpl && !byOpts) {
      const expl = q.explanation || '';
      // Extract the matching snippet for review
      const match = expl.match(EXPL_LETTERS);
      falsePosibles.push({
        file: rel,
        qNum: idx + 1,
        snippet: expl.slice(0, 120),
        matchText: match ? match[0] : '(no match?)'
      });
    }
  });
}

const totalMarked = onlyOpts + onlyExpl + both;

console.log('=== verify_expl_letters results ===\n');
console.log(`Files scanned : ${files.length}`);
console.log(`Total questions: ${total}`);
console.log(`Marked (total) : ${totalMarked}`);
console.log(`  by opts only : ${onlyOpts}`);
console.log(`  by expl only : ${onlyExpl}`);
console.log(`  by both      : ${both}`);

if (onlyExpl + both > 0) {
  console.log(`\n--- byExpl cases (${onlyExpl + both} total) ---`);
  // Print all byExpl (both onlyExpl and both) for review
  let printed = 0;
  for (const file of files.sort()) {
    const content = fs.readFileSync(file, 'utf8');
    const qs = parseQuestionsNew(content);
    const rel = path.relative(DATA_DIR, file);
    qs.forEach((q, idx) => {
      const byExpl = EXPL_LETTERS.test(q.explanation || '');
      if (!byExpl) return;
      const match = (q.explanation || '').match(EXPL_LETTERS);
      console.log(`  [${rel}] Q${idx+1} match="${match ? match[0] : '?'}" | expl: ${(q.explanation||'').slice(0,100)}`);
      printed++;
    });
  }
}

if (falsePosibles.length > 0) {
  console.log(`\n--- Potential false positives (byExpl && !byOpts): ${falsePosibles.length} ---`);
  for (const fp of falsePosibles) {
    console.log(`  [${fp.file}] Q${fp.qNum} | match="${fp.matchText}" | snippet: ${fp.snippet}`);
  }
}

console.log('');
if (totalMarked >= 210 && totalMarked <= 230) {
  console.log(`PASS: totalMarked=${totalMarked} is within [210, 230].`);
  process.exit(0);
} else {
  console.log(`FAIL: totalMarked=${totalMarked} is OUTSIDE [210, 230]. Expected ~220.`);
  process.exit(1);
}

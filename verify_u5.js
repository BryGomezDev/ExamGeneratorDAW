// verify_u5.js — run with: node verify_u5.js
const fs = require('fs');
const path = require('path');

const content = fs.readFileSync(path.join(__dirname, 'data', 'prog', 'u5.txt'), 'utf8');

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
      if (m) {
        currentKey = m[1];
        fields[currentKey] = m[2].trim();
      } else if (currentKey && line.trim()) {
        fields[currentKey] += ' ' + line.trim();
      }
    }

    if (!fields.PREGUNTA || !fields.A || !fields.RESPUESTA) continue;
    const opts = ['A', 'B', 'C', 'D'].map(k => fields[k] || null).filter(Boolean);
    const respLetter = fields.RESPUESTA.trim().toUpperCase();
    const correctIdx = ['A', 'B', 'C', 'D'].indexOf(respLetter);
    questions.push({
      question: fields.PREGUNTA,
      options: opts,
      correct: correctIdx === -1 ? 0 : correctIdx,
      explanation: fields.EXPLICACION || null,
    });
  }
  return questions;
}

const qs = parseQuestionsNew(content);
const EXPECTED = 10;

let ok = true;

if (qs.length !== EXPECTED) {
  console.error(`FAIL: expected ${EXPECTED} questions, got ${qs.length}`);
  ok = false;
} else {
  console.log(`OK: ${qs.length} questions`);
}

const q7 = qs[6]; // switch
if (!q7.question.includes('\n')) {
  console.error('FAIL: Q7 has no newlines (code block not preserved)');
  ok = false;
} else {
  console.log('OK: Q7 contains newlines');
}
if (q7.options.length !== 4) {
  console.error(`FAIL: Q7 has ${q7.options.length} options, expected 4`);
  ok = false;
} else {
  console.log('OK: Q7 has 4 options');
}

const q8 = qs[7]; // for + do-while
if (!q8.question.includes('\n')) {
  console.error('FAIL: Q8 has no newlines (code block not preserved)');
  ok = false;
} else {
  console.log('OK: Q8 contains newlines');
}
if (q8.options.length !== 4) {
  console.error(`FAIL: Q8 has ${q8.options.length} options, expected 4`);
  ok = false;
} else {
  console.log('OK: Q8 has 4 options');
}

if (ok) {
  console.log('\n✓ All assertions passed');
  process.exit(0);
} else {
  console.error('\n✗ Some assertions failed');
  process.exit(1);
}

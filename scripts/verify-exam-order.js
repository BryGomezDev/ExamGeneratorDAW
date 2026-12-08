/**
 * verify-exam-order.js
 * Test 1: "XML se incluye..." must always appear in file order (keepOrder guard).
 * Test 2: "El intercambio de datos..." must shuffle across 20 runs.
 */

const { chromium } = require('playwright');

const BASE = 'http://localhost:3000';
const RUNS = 20;

// Expected fixed order for the keepOrder question (file order, 0-indexed originals)
const XML_QUESTION_SUBSTR = 'XML se incluye en el tipo de lenguaje';
const XML_EXPECTED = [
  'Tipo 1 o de procedimiento.',
  'Tipo 2 o de presentación.',
  'Tipo 3 o descriptivos o semánticos.',
  'En todos los anteriores.',
];

const INTERCAMBIO_QUESTION_SUBSTR = 'El intercambio de datos entre diferentes aplicaciones';

async function runOnce(browser, runIdx) {
  const page = await browser.newPage();
  try {
    await page.goto(BASE, { waitUntil: 'networkidle' });

    // Landing → "Pruebas Test" card
    await page.click('#card-test');

    // home-screen (subject list) → find lm card by aria-label
    await page.waitForSelector('#home-screen.active');
    const lmCard = await page.locator('#home-screen .card[aria-label*="Lenguaje de marcas"]').first();
    await lmCard.click();

    // mode-screen → first mode card ("Examen por unidad")
    await page.waitForSelector('#mode-screen.active');
    await page.locator('#mode-grid .mode-card').first().click();

    // unit-grid appears — wait for unit cards to load (they fetch question counts async)
    await page.waitForSelector('#unit-grid .unit-card');
    // Click U1 — card whose unit-num says "U1"
    const u1Card = await page.locator('#unit-grid .unit-card').filter({ hasText: 'U1' }).first();
    await u1Card.click();

    // exam-screen
    await page.waitForSelector('#exam-screen.active');

    let xmlOptions = null;
    let intercambioOptions = null;

    // Walk through all 9 questions
    for (let qi = 0; qi < 20; qi++) {
      // Read question text
      const qText = await page.locator('#question-text').innerText();

      // Read option texts (the <span> that is NOT .option-label)
      const optionTexts = await page.locator('#options-list .option-btn').evaluateAll(btns =>
        btns.map(btn => {
          // second span holds the option text
          const spans = btn.querySelectorAll('span');
          return spans[1] ? spans[1].textContent.trim() : '';
        })
      );

      if (qText.includes(XML_QUESTION_SUBSTR)) {
        xmlOptions = optionTexts;
      }
      if (qText.includes(INTERCAMBIO_QUESTION_SUBSTR)) {
        intercambioOptions = optionTexts;
      }

      // Check if there is a next button that is NOT disabled (exam not finished)
      const nextDisabled = await page.locator('#btn-next').isDisabled();
      // We don't answer — click blank to enable next
      await page.click('#btn-blank');
      await page.waitForFunction(() => !document.getElementById('btn-next').disabled);

      // Click next
      await page.click('#btn-next');

      // If results screen appeared, we're done
      const resultsVisible = await page.locator('#results-screen.active').isVisible().catch(() => false);
      if (resultsVisible) break;

      // Wait for next question to render
      await page.waitForSelector('#exam-screen.active');
    }

    if (!xmlOptions) console.warn(`  Run ${runIdx + 1}: WARNING — XML question not found`);
    if (!intercambioOptions) console.warn(`  Run ${runIdx + 1}: WARNING — Intercambio question not found`);

    return { xmlOptions, intercambioOptions };
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true });

  const xmlResults = [];
  const intercambioResults = [];
  let test1Pass = 0;
  let test1Fail = 0;

  console.log('Running 20 exam passes…\n');

  for (let i = 0; i < RUNS; i++) {
    const { xmlOptions, intercambioOptions } = await runOnce(browser, i);

    // ── Test 1 ─────────────────────────────────────────────────────
    if (xmlOptions) {
      const match = XML_EXPECTED.every((expected, idx) => xmlOptions[idx] === expected);
      const icon = match ? '✓' : '✗';
      console.log(`Run ${String(i + 1).padStart(2)}: "XML se incluye…" → [${xmlOptions.map((o, j) => String.fromCharCode(65 + j) + ': ' + o).join(', ')}] ${icon}`);
      if (match) test1Pass++; else test1Fail++;
      xmlResults.push(xmlOptions.join('|'));
    } else {
      console.log(`Run ${String(i + 1).padStart(2)}: "XML se incluye…" → NOT FOUND`);
      test1Fail++;
    }

    if (intercambioOptions) {
      intercambioResults.push(intercambioOptions.join('|'));
    }
  }

  await browser.close();

  // ── Test 1 summary ──────────────────────────────────────────────
  console.log('');
  if (test1Fail === 0) {
    console.log(`Test 1 (order stability): ${test1Pass}/${RUNS} ✓`);
  } else {
    console.log(`Test 1 (order stability): ${test1Pass}/${RUNS} — FAILED (${test1Fail} bad orderings)`);
  }

  // ── Test 2 summary ──────────────────────────────────────────────
  const distinctOrderings = new Set(intercambioResults).size;
  const test2Pass = distinctOrderings >= 2;
  const icon2 = test2Pass ? '✓' : '✗';
  console.log(`Test 2 (shuffling): ${distinctOrderings} distinct orderings seen across ${intercambioResults.length} runs ${icon2}`);

  if (!test2Pass) {
    console.log('  FAILED — options never shuffled for the intercambio question.');
    console.log('  Observed ordering: ' + (intercambioResults[0] || 'none'));
  }

  process.exit(test1Fail > 0 || !test2Pass ? 1 : 0);
})();

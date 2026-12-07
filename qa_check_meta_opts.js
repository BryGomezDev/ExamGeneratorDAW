/**
 * qa_check_meta_opts.js
 * Verifies that meta-option questions (Todas/Ninguna/cross-refs) are shown
 * in FIXED order, while non-meta questions are still shuffled.
 */

const { chromium } = require('playwright');
const { spawn }    = require('child_process');
const path         = require('path');
const fs           = require('fs');
const http         = require('http');

// ── helpers ──────────────────────────────────────────────────────────────────

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function waitForServer(url, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await sleep(300);
    try {
      await new Promise((resolve, reject) => {
        const req = http.get(url, res => { res.resume(); resolve(); });
        req.on('error', reject);
        req.setTimeout(500, () => { req.destroy(); reject(new Error('timeout')); });
      });
      return; // server is up
    } catch { /* keep polling */ }
  }
  throw new Error(`Server at ${url} did not respond within ${timeoutMs}ms`);
}

function ensureDir(p) { if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true }); }

/**
 * Navigate through Landing → Home → prog → Mode (Por unidad) → u8.
 * Returns when the first question is visible (#question-text).
 */
async function loadU8Exam(page) {
  await page.goto('http://localhost:3000');
  // Landing screen: click "Pruebas Test"
  await page.waitForSelector('#card-test', { timeout: 10000 });
  await page.click('#card-test');
  // Home screen: click the "Programación" subject card
  await page.waitForSelector('.card[aria-label="Programación"]', { timeout: 10000 });
  await page.click('.card[aria-label="Programación"]');
  // Mode screen: click first mode card ("Examen por unidad")
  await page.waitForSelector('.mode-card', { timeout: 10000 });
  await page.locator('.mode-card').first().click();
  // Unit grid: click "U8"
  await page.waitForSelector('.unit-card', { timeout: 10000 });
  // find the card whose .unit-num text is "U8"
  await page.locator('.unit-card').filter({ hasText: /U8/ }).first().click();
  // wait for exam to start
  await page.waitForSelector('#question-text', { timeout: 10000 });
}

/** Read the 4 option span texts (A/B/C/D display order) from current question. */
async function readOptions(page) {
  return page.$$eval('.option-btn', btns =>
    btns.map(b => {
      const spans = b.querySelectorAll('span');
      // second span is the text; first is the label (A/B/C/D)
      return spans.length >= 2 ? spans[1].textContent.trim() : b.textContent.trim();
    })
  );
}

/**
 * Advance one question by clicking "En blanco" then "Siguiente".
 * Returns false if the results button appeared (exam ended).
 */
async function advanceQuestion(page) {
  if (await page.locator('#btn-results').count() > 0) return false;
  // click blank (enabled) then next (now enabled)
  await page.click('#btn-blank');
  await sleep(40);
  await page.click('#btn-next');
  await sleep(40);
  return true;
}

/**
 * Scan through all questions in the exam (up to maxQ), blanking each one.
 * Returns the option texts for the first question that includes targetText,
 * leaving that question on screen (blank NOT yet clicked).
 * Returns null if not found before exam ends.
 */
async function findQuestionByOption(page, targetText, maxQ = 60) {
  for (let i = 0; i < maxQ; i++) {
    if (await page.locator('#btn-results').count() > 0) return null;
    const opts = await readOptions(page);
    if (opts.some(o => o.includes(targetText))) {
      return opts;
    }
    const advanced = await advanceQuestion(page);
    if (!advanced) return null;
  }
  return null;
}

/**
 * Blank all remaining questions then click "Ver resultados".
 * Assumes the current question hasn't been answered yet.
 */
async function blankToEnd(page) {
  for (let i = 0; i < 120; i++) {
    // results button visible → click it and done
    const resultsBtn = page.locator('#btn-results');
    if (await resultsBtn.isVisible()) {
      await resultsBtn.click();
      return;
    }
    // blank button visible and enabled → blank + next
    const blankBtn = page.locator('#btn-blank');
    if (await blankBtn.isVisible() && await blankBtn.isEnabled()) {
      await blankBtn.click();
      await sleep(40);
      await page.click('#btn-next');
      await sleep(40);
      continue;
    }
    // next button already enabled (option was selected before we got here)
    const nextBtn = page.locator('#btn-next');
    if (await nextBtn.isVisible() && await nextBtn.isEnabled()) {
      await nextBtn.click();
      await sleep(40);
      continue;
    }
    await sleep(100);
  }
}

// ── main ─────────────────────────────────────────────────────────────────────

(async () => {
  const server = spawn('node', ['server.js'], {
    cwd: path.join(__dirname),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', d => process.stdout.write('[server] ' + d));
  server.stderr.on('data', d => process.stderr.write('[server] ' + d));

  let exitCode = 0;
  let browser;

  try {
    console.log('Waiting for server…');
    await waitForServer('http://localhost:3000');
    console.log('Server up.\n');

    ensureDir(path.join(__dirname, 'docs', 'qa'));

    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });

    // ── TEST A: Fixed order for meta question (20 iterations) ────────────────
    console.log('=== TEST A: Fixed order for meta question (20 iterations) ===');
    const META_TARGET = 'Las opciones a) y b) son correctas.';
    const EXPECTED_A  = 'Recorriendo todo el array y guardando el total de elementos.';
    const EXPECTED_C  = 'Las opciones a) y b) son correctas.';

    const recordedOrders = [];
    let screenshotSaved  = false;
    let testAPass        = true;
    let testAFailReason  = '';

    for (let iter = 0; iter < 20; iter++) {
      const page = await context.newPage();
      await loadU8Exam(page);
      const opts = await findQuestionByOption(page, META_TARGET);

      if (!opts) {
        testAPass = false;
        testAFailReason = `Iteration ${iter + 1}: meta question not found within u8 exam`;
        await page.close();
        break;
      }

      // assert position A
      if (opts[0] !== EXPECTED_A) {
        testAPass = false;
        testAFailReason = `Iteration ${iter + 1}: option A was "${opts[0]}", expected "${EXPECTED_A}"`;
        await page.close();
        break;
      }
      // assert position C
      if (opts[2] !== EXPECTED_C) {
        testAPass = false;
        testAFailReason = `Iteration ${iter + 1}: option C was "${opts[2]}", expected "${EXPECTED_C}"`;
        await page.close();
        break;
      }

      recordedOrders.push(opts.join('||'));

      if (!screenshotSaved) {
        await page.screenshot({ path: path.join(__dirname, 'docs', 'qa', 'meta-exam-375.png') });
        screenshotSaved = true;
      }

      await page.close();
    }

    // assert all 20 orders are identical
    if (testAPass) {
      const unique = new Set(recordedOrders);
      if (unique.size !== 1) {
        testAPass = false;
        testAFailReason = `Option orders differed across iterations (${unique.size} distinct orders):\n  ${[...unique].join('\n  ')}`;
      } else {
        console.log(`  All 20 iterations had identical order: ${[...unique][0]}`);
      }
    }

    console.log(testAPass ? 'TEST A: PASS' : `TEST A: FAIL — ${testAFailReason}`);
    if (!testAPass) exitCode = 1;

    // ── TEST B: Shuffle still works for non-meta question ────────────────────
    console.log('\n=== TEST B: Shuffle still works for non-meta question (10 iterations) ===');
    // Q4 "¿Qué función permite cortar una cadena de caracteres?"
    // Options: replace / substring / trim / contains — all factual, NO meta keywords
    const NON_META_TARGET = 'substring(int posición';

    const nonMetaOrders = [];
    let testBPass        = true;
    let testBFailReason  = '';
    let testBSkipped     = false;

    for (let iter = 0; iter < 10; iter++) {
      const page = await context.newPage();
      await loadU8Exam(page);
      const opts = await findQuestionByOption(page, NON_META_TARGET);
      if (!opts) {
        testBSkipped = true;
        await page.close();
        break;
      }
      nonMetaOrders.push(opts.join('||'));
      await page.close();
    }

    if (!testBSkipped) {
      const unique = new Set(nonMetaOrders);
      console.log(`  Found ${unique.size} distinct orders across 10 runs.`);
      if (unique.size < 2) {
        testBPass = false;
        testBFailReason = `All 10 runs had the same order — shuffle not working for non-meta questions.\n  Order: ${nonMetaOrders[0]}`;
      }
      console.log(testBPass
        ? `TEST B: PASS (${unique.size} distinct option orders out of 10 runs)`
        : `TEST B: FAIL — ${testBFailReason}`);
      if (!testBPass) exitCode = 1;
    } else {
      console.log('TEST B: SKIPPED — non-meta question not found in u8 exam (check unit data)');
    }

    // ── TEST C: Review screen consistency ────────────────────────────────────
    console.log('\n=== TEST C: Review screen consistency ===');
    let testCPass       = true;
    let testCFailReason = '';

    const page = await context.newPage();
    await loadU8Exam(page);

    const metaOpts = await findQuestionByOption(page, META_TARGET);
    if (!metaOpts) {
      testCPass = false;
      testCFailReason = 'Could not find meta question in exam';
    } else {
      // option C (index 2) = meta option; click it
      const optBtns = await page.$$('.option-btn');
      if (optBtns.length < 3) {
        testCPass = false;
        testCFailReason = `Only ${optBtns.length} option buttons found`;
      } else {
        await optBtns[2].click(); // option C — this enables btn-next
        await sleep(100);
        await page.click('#btn-next'); // advance past the meta question
        await sleep(100);
        // blank all remaining questions and reach results
        await blankToEnd(page);
        await page.waitForSelector('#btn-review', { timeout: 10000 });
        await page.click('#btn-review');
        await page.waitForSelector('.review-card', { timeout: 10000 });

        // find the review card for the array-length question
        const cards = await page.$$('.review-card');
        let targetCard = null;
        for (const card of cards) {
          const qText = await card.$eval('.review-q-text', el => el.textContent).catch(() => '');
          if (qText.includes('longitud de un array') || qText.includes('Cómo podemos conocer')) {
            targetCard = card;
            break;
          }
        }

        if (!targetCard) {
          testCPass = false;
          testCFailReason = 'Array-length question not found in review screen';
        } else {
          // Check option C (index 2) text in review
          const reviewOptsText = await targetCard.$$eval('.review-option', els =>
            els.map(e => e.textContent.trim())
          );
          console.log('  Review option texts:', reviewOptsText);

          if (reviewOptsText.length < 3) {
            testCPass = false;
            testCFailReason = `Only ${reviewOptsText.length} review options found`;
          } else {
            const metaIdx = reviewOptsText.findIndex(t => t.includes('Las opciones a) y b)'));
            if (metaIdx !== 2) {
              testCPass = false;
              testCFailReason = `Meta option in review at index ${metaIdx}, expected 2 (C)`;
            }
          }

          if (testCPass) {
            // Check the meta option carries "correct" class (direct or via chosen-correct)
            const reviewOptEls = await targetCard.$$('.review-option');
            const metaEl = reviewOptEls[2];
            const classStr = await metaEl.evaluate(el => el.className);
            console.log(`  Meta option class: "${classStr}"`);
            if (!classStr.includes('correct')) {
              testCPass = false;
              testCFailReason = `Meta option (C) class="${classStr}", expected "correct" substring`;
            }
          }

          // save review screenshot
          await page.screenshot({ path: path.join(__dirname, 'docs', 'qa', 'meta-review-375.png') });
        }
      }
    }

    console.log(testCPass ? 'TEST C: PASS' : `TEST C: FAIL — ${testCFailReason}`);
    if (!testCPass) exitCode = 1;

    await page.close();
    await browser.close();
    browser = undefined;

  } catch (err) {
    console.error('\nUnexpected error:', err.message);
    exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill();
    console.log('\nServer stopped.');
    console.log(exitCode === 0 ? '\n✓ All tests passed.' : '\n✗ One or more tests FAILED.');
    process.exit(exitCode);
  }
})();

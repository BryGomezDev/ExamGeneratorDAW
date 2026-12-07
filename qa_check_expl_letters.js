/**
 * qa_check_expl_letters.js
 *
 * Verifies that questions whose explanation cites option letters (A/B/C/D)
 * always display their options in the original file order, while questions
 * without such explanations are still shuffled.
 *
 * Tests:
 *   1. FIXED ORDER (20 runs): ip/u1 Q4 "She has got..." must have identical
 *      option order across all runs.
 *   2. SHUFFLE ACTIVE (10 runs): ip/u1 Q1 "Please be quiet..." must have at
 *      least 2 different orders, confirming shuffle is still applied to
 *      non-fixed questions.
 *   3. REVIEW CONSISTENCY (1 run): Q4's option order in the review screen
 *      must match the exam order.
 *
 * Usage: node qa_check_expl_letters.js
 */

'use strict';

const { chromium } = require('playwright');
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');

// ── Config ────────────────────────────────────────────────────────────────────

const PORT = 3000;
const BASE = `http://localhost:${PORT}`;
const SCREENSHOT_DIR = path.join(__dirname, 'docs', 'qa');

// Q4 of ip/u1: exact substring that identifies the question
const Q4_TEXT = 'She has got';        // occurs in one of the options or question
const Q4_QUESTION_SUBSTRING = 'Choose the right answer.'; // question text of Q4

// Q1 of ip/u1: question text
const Q1_QUESTION_SUBSTRING = 'Please be quiet';

// ── Server lifecycle ───────────────────────────────────────────────────────────

function startServer() {
  return new Promise((resolve, reject) => {
    const proc = spawn('node', ['server.js'], {
      cwd: __dirname,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    proc.stdout.on('data', d => process.stdout.write('[server] ' + d));
    proc.stderr.on('data', d => process.stderr.write('[server] ' + d));
    proc.on('error', reject);

    // Poll until listening (up to 10 s)
    let attempts = 0;
    const poll = setInterval(() => {
      attempts++;
      http.get(BASE, res => {
        clearInterval(poll);
        resolve(proc);
      }).on('error', () => {
        if (attempts >= 20) {
          clearInterval(poll);
          proc.kill();
          reject(new Error('Server did not start within 10 s'));
        }
      });
    }, 500);
  });
}

// ── Navigation helpers ────────────────────────────────────────────────────────

/**
 * From the landing screen, navigate into ip/u1 unit exam.
 */
async function goToIpU1Exam(page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });

  // Landing screen → click "Pruebas Test"
  await page.locator('#card-test').click();

  // Wait for the subject grid to populate (spinner disappears, cards appear)
  await page.locator('#subject-grid .card').first().waitFor({ state: 'visible', timeout: 15000 });

  // Click the "Inglés profesional" subject card
  await page.locator('#subject-grid .card', { hasText: 'Inglés profesional' }).first().click();

  // Wait for mode screen, click "Por unidad" (first .mode-btn or first card in mode-grid)
  const modeGrid = page.locator('#mode-grid');
  await modeGrid.waitFor({ state: 'visible' });
  // The first mode card is "Por unidad"
  await modeGrid.locator('.mode-card').first().click();

  // Wait for the unit grid to populate then click U1
  const unitGrid = page.locator('#unit-grid');
  await unitGrid.waitFor({ state: 'visible' });
  // Find unit card whose text contains "U1"
  await unitGrid.locator('.unit-card', { hasText: 'U1' }).first().click();

  // Wait for exam screen
  await page.locator('#exam-screen').waitFor({ state: 'visible' });
  await page.locator('#question-text').waitFor({ state: 'visible' });
}

/**
 * Read the current question text and all 4 option button texts.
 * Returns { questionText, options: [string, string, string, string] }
 */
async function readCurrentQuestion(page) {
  const questionText = await page.locator('#question-text').innerText();
  const optBtns = page.locator('.option-btn');
  const count = await optBtns.count();
  const options = [];
  for (let i = 0; i < count; i++) {
    // The span:last-child inside each .option-btn holds the option text
    const text = await optBtns.nth(i).locator('span').last().innerText();
    options.push(text.trim());
  }
  return { questionText: questionText.trim(), options };
}

/**
 * Scan through all questions in the current exam using #btn-blank until we
 * find the one whose question text includes `substring`. Returns the options
 * array for that question, or null if not found.
 *
 * Side effect: blanks all questions up to and including the target.
 */
async function findAndRecordQuestion(page, substring) {
  const total = parseInt(
    (await page.locator('#exam-counter').innerText()).match(/de (\d+)/)[1],
    10
  );

  for (let i = 0; i < total; i++) {
    const { questionText, options } = await readCurrentQuestion(page);

    if (questionText.includes(substring)) {
      // Found it — blank this question (so exam can continue) then return
      await page.locator('#btn-blank').click();
      await page.waitForSelector('#btn-next:not([disabled])');
      return options;
    }

    // Not it — blank and advance
    const blankBtn = page.locator('#btn-blank');
    if (await blankBtn.isEnabled()) {
      await blankBtn.click();
      await page.waitForSelector('#btn-next:not([disabled])');
    }
    await page.locator('#btn-next').click();
    await page.locator('#question-text').waitFor({ state: 'visible' });
  }

  return null; // question not found in this exam
}

/**
 * Finish remaining questions with blank answers so we can reach results.
 */
async function blankRemainingAndFinish(page) {
  // Keep pressing blank + next until we reach results screen
  let safety = 50;
  while (safety-- > 0) {
    const isResults = await page.locator('#results-screen').isVisible();
    if (isResults) break;

    const blankBtn = page.locator('#btn-blank');
    if (await blankBtn.isEnabled()) {
      await blankBtn.click();
      await page.waitForSelector('#btn-next:not([disabled])');
    }
    await page.locator('#btn-next').click();
    // Small wait for screen transition
    await page.waitForTimeout(100);
  }
  await page.locator('#results-screen').waitFor({ state: 'visible' });
}

// ── Screenshot helper ─────────────────────────────────────────────────────────

function ensureScreenshotDir() {
  if (!fs.existsSync(SCREENSHOT_DIR)) {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

(async () => {
  ensureScreenshotDir();

  let serverProc;
  let browser;
  const results = { fixed: null, shuffle: null, review: null };

  try {
    // Start server
    console.log('Starting server...');
    serverProc = await startServer();
    console.log('Server up.\n');

    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
    });

    // ── Test 1: Fixed order across 20 runs ──────────────────────────────────
    console.log('=== TEST 1: Fixed order for Q4 (20 runs) ===');
    const q4Orders = [];

    for (let run = 0; run < 20; run++) {
      const page = await context.newPage();
      await goToIpU1Exam(page);
      const opts = await findAndRecordQuestion(page, Q4_QUESTION_SUBSTRING);
      if (opts) {
        q4Orders.push(opts.join('|'));
        process.stdout.write(`  run ${run + 1}/20: [${opts.map(o => o.slice(0,20)).join(' / ')}]\n`);
      } else {
        console.error(`  run ${run + 1}: Q4 NOT FOUND`);
        q4Orders.push('NOT_FOUND');
      }
      await page.close();
    }

    const uniqueOrders = [...new Set(q4Orders)];
    if (uniqueOrders.length === 1 && !uniqueOrders[0].includes('NOT_FOUND')) {
      console.log(`PASS: All 20 runs have identical Q4 option order.\n`);
      results.fixed = true;
    } else {
      console.error(`FAIL: ${uniqueOrders.length} distinct orders found:\n  ${uniqueOrders.join('\n  ')}\n`);
      results.fixed = false;
    }

    // ── Test 2: Shuffle still active for Q1 (10 runs) ──────────────────────
    console.log('=== TEST 2: Shuffle active for Q1 (10 runs) ===');
    const q1Orders = [];

    for (let run = 0; run < 10; run++) {
      const page = await context.newPage();
      await goToIpU1Exam(page);
      const opts = await findAndRecordQuestion(page, Q1_QUESTION_SUBSTRING);
      if (opts) {
        q1Orders.push(opts.join('|'));
        process.stdout.write(`  run ${run + 1}/10: [${opts.map(o => o.slice(0,15)).join(' / ')}]\n`);
      } else {
        console.error(`  run ${run + 1}: Q1 NOT FOUND`);
        q1Orders.push('NOT_FOUND');
      }
      await page.close();
    }

    const uniqueQ1 = [...new Set(q1Orders)];
    const notFound = q1Orders.filter(o => o === 'NOT_FOUND').length;
    if (notFound === 0 && uniqueQ1.length >= 2) {
      console.log(`PASS: Q1 had ${uniqueQ1.length} distinct orders across 10 runs — shuffle is active.\n`);
      results.shuffle = true;
    } else if (notFound > 0) {
      console.error(`FAIL: Q1 not found in ${notFound}/10 runs.\n`);
      results.shuffle = false;
    } else {
      console.error(`FAIL: Q1 had only 1 distinct order across 10 runs — shuffle may be broken.\n`);
      results.shuffle = false;
    }

    // ── Test 3: Review screen consistency ──────────────────────────────────
    console.log('=== TEST 3: Review screen Q4 order matches exam order ===');
    {
      const page = await context.newPage();
      await goToIpU1Exam(page);

      // Scan to find Q4 and remember its index and options
      const total = parseInt(
        (await page.locator('#exam-counter').innerText()).match(/de (\d+)/)[1],
        10
      );

      let q4ExamOrder = null;
      let q4QuestionNum = null; // 1-based index displayed in review

      for (let i = 0; i < total; i++) {
        const counter = await page.locator('#exam-counter').innerText();
        const qNum = parseInt(counter.match(/Pregunta (\d+)/)[1], 10);
        const { questionText, options } = await readCurrentQuestion(page);

        if (questionText.includes(Q4_QUESTION_SUBSTRING)) {
          q4ExamOrder = options;
          q4QuestionNum = qNum;
          // Answer it (pick first option so it shows up in review)
          await page.locator('.option-btn').first().click();
          await page.waitForSelector('#btn-next:not([disabled])');
        } else {
          // Blank this question
          const blankBtn = page.locator('#btn-blank');
          if (await blankBtn.isEnabled()) {
            await blankBtn.click();
            await page.waitForSelector('#btn-next:not([disabled])');
          }
        }

        // Click next — may go to results or next question
        await page.locator('#btn-next').click();
        await page.waitForTimeout(200);

        // Check if we've landed on results
        if (await page.locator('#results-screen').isVisible()) break;
      }

      // If not on results yet, finish remaining
      if (!await page.locator('#results-screen').isVisible()) {
        await blankRemainingAndFinish(page);
      }

      if (!q4ExamOrder) {
        console.error('FAIL: Q4 not found during exam for review test.\n');
        results.review = false;
      } else {
        // Screenshot: exam finished (results screen)
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'expl-exam-375.png') });
        console.log(`  Saved docs/qa/expl-exam-375.png`);

        // Go to review
        await page.locator('#btn-review').click();
        await page.locator('#review-screen').waitFor({ state: 'visible' });

        // Screenshot: review screen
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'expl-review-375.png') });
        console.log(`  Saved docs/qa/expl-review-375.png`);

        // Find the review card for Q4 by its question number heading
        const reviewCards = page.locator('.review-card');
        const cardCount = await reviewCards.count();

        let q4ReviewOrder = null;
        for (let c = 0; c < cardCount; c++) {
          const card = reviewCards.nth(c);
          const header = await card.locator('.review-q-num').innerText();
          if (header.toLowerCase().includes(`pregunta ${q4QuestionNum}`)) {
            const optDivs = card.locator('.review-option');
            const optCount = await optDivs.count();
            q4ReviewOrder = [];
            for (let o = 0; o < optCount; o++) {
              q4ReviewOrder.push((await optDivs.nth(o).innerText()).trim());
            }
            break;
          }
        }

        if (!q4ReviewOrder) {
          console.error(`FAIL: Q4 review card (Pregunta ${q4QuestionNum}) not found.\n`);
          results.review = false;
        } else {
          // Extract just the option text (strip the leading icon/letter character)
          const reviewTexts = q4ReviewOrder.map(t => t.replace(/^[✓✗A-D]\s*/, '').trim());
          const examTexts = q4ExamOrder;

          console.log(`  Exam order  : ${examTexts.map(t => t.slice(0,25)).join(' | ')}`);
          console.log(`  Review order: ${reviewTexts.map(t => t.slice(0,25)).join(' | ')}`);

          const match = examTexts.length === reviewTexts.length &&
            examTexts.every((t, i) => reviewTexts[i] === t);

          if (match) {
            console.log(`PASS: Review order matches exam order for Q4.\n`);
            results.review = true;
          } else {
            console.error(`FAIL: Review order does NOT match exam order for Q4.\n`);
            results.review = false;
          }
        }
      }

      await page.close();
    }

  } catch (err) {
    console.error('Unexpected error:', err);
  } finally {
    if (browser) await browser.close();
    if (serverProc) serverProc.kill();
  }

  // ── Summary ───────────────────────────────────────────────────────────────
  console.log('══════════════════════════════════════════');
  console.log('RESULTS:');
  console.log(`  Test 1 (Fixed order Q4, 20 runs): ${results.fixed  === true ? 'PASS' : results.fixed  === false ? 'FAIL' : 'SKIP'}`);
  console.log(`  Test 2 (Shuffle active Q1, 10 runs): ${results.shuffle === true ? 'PASS' : results.shuffle === false ? 'FAIL' : 'SKIP'}`);
  console.log(`  Test 3 (Review consistency):         ${results.review  === true ? 'PASS' : results.review  === false ? 'FAIL' : 'SKIP'}`);
  console.log('══════════════════════════════════════════');

  const allPass = results.fixed && results.shuffle && results.review;
  if (allPass) {
    console.log('OVERALL: PASS');
    process.exit(0);
  } else {
    console.log('OVERALL: FAIL');
    process.exit(1);
  }
})();

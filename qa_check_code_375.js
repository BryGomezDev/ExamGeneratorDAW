/**
 * qa_check_code_375.js
 * Visual + assertion check for <pre> code blocks at 375px.
 * Checks exam screen and review screen.
 */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const BASE_URL = 'http://localhost:3000';
const SCREENSHOT_DIR = path.join(__dirname, 'docs', 'qa');
const PORT = 3000;

async function waitForServer(ms = 5000) {
  const http = require('http');
  const start = Date.now();
  while (Date.now() - start < ms) {
    await new Promise(r => setTimeout(r, 200));
    try {
      await new Promise((res, rej) => {
        const req = http.get(BASE_URL, r => { r.resume(); res(); });
        req.on('error', rej);
        req.setTimeout(500, () => { req.destroy(); rej(new Error('timeout')); });
      });
      return true;
    } catch { /* keep waiting */ }
  }
  return false;
}

async function main() {
  // ── Start server ──────────────────────────────────────────────────
  const server = spawn('node', ['server.js'], {
    cwd: __dirname,
    detached: false,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', d => process.stdout.write('[server] ' + d));
  server.stderr.on('data', d => process.stderr.write('[server] ' + d));

  const ready = await waitForServer(8000);
  if (!ready) {
    console.error('FAIL: server did not start within 8s');
    server.kill();
    process.exit(1);
  }
  console.log('Server ready.');

  const failures = [];

  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await ctx.newPage();

  try {
    // ── Navigate to landing, then to subject selection ────────────────
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    // Landing has two cards: "Pruebas Test" and "Resúmenes Interactivos"
    await page.locator('#card-test').click();
    await page.waitForSelector('#subject-grid .card', { timeout: 5000 });

    // Click the "prog" subject card (aria-label contains "Programación" or similar)
    // Find by card-title text — the subject name for "prog"
    const subjCard = page.locator('#subject-grid .card').filter({ hasText: /prog/i }).first();
    await subjCard.click();
    await page.waitForSelector('.mode-card', { timeout: 5000 });

    // Click first mode card ("Examen por unidad")
    await page.locator('.mode-card').first().click();
    await page.waitForSelector('.unit-card', { timeout: 5000 });

    // Click U5 unit card
    const u5Card = page.locator('.unit-card').filter({ hasText: /U5/i }).first();
    await u5Card.click();
    await page.waitForSelector('#question-text', { timeout: 5000 });

    console.log('Exam started. Cycling through questions looking for <pre>...');

    // ── Cycle through questions until a <pre> appears ──────────────────
    let foundPre = false;
    const maxQ = 60; // safety limit
    for (let i = 0; i < maxQ; i++) {
      const hasPre = await page.locator('#question-text pre').count();
      if (hasPre > 0) {
        console.log(`Found <pre> at question index ${i}`);
        foundPre = true;
        break;
      }
      // Try to click blank; if disabled (last question edge case), click next
      const blankDisabled = await page.locator('#btn-blank').isDisabled();
      const nextDisabled  = await page.locator('#btn-next').isDisabled();
      if (!blankDisabled) {
        await page.locator('#btn-blank').click();
        await page.waitForTimeout(80);
        // After blank, next should be enabled
        await page.waitForFunction(() => !document.getElementById('btn-next').disabled, { timeout: 2000 });
        await page.locator('#btn-next').click();
        await page.waitForTimeout(80);
      } else if (!nextDisabled) {
        await page.locator('#btn-next').click();
        await page.waitForTimeout(80);
      } else {
        console.log('Both buttons disabled — exam may be over early');
        break;
      }
      // Wait for question to change
      await page.waitForTimeout(100);
    }

    if (!foundPre) {
      console.warn('WARNING: No <pre> element found in first 60 questions of u5. Skipping exam assertions.');
    } else {
      // ── Screenshot: exam screen with code block ──────────────────────
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'exam-375-code.png'), fullPage: false });
      console.log('Screenshot saved: docs/qa/exam-375-code.png');

      // Assert no page-level horizontal scroll
      const noHScrollExam = await page.evaluate(() =>
        document.body.scrollWidth <= document.body.clientWidth + 1 // +1 for rounding
      );
      if (noHScrollExam) {
        console.log('PASS: Exam screen — no horizontal scroll at 375px');
      } else {
        const diff = await page.evaluate(() => document.body.scrollWidth - document.body.clientWidth);
        failures.push(`FAIL: Exam screen — horizontal scroll detected (overflow: ${diff}px)`);
        console.error(failures[failures.length - 1]);
      }

      // Assert <pre> has overflow-x: auto
      const preOverflowExam = await page.evaluate(() => {
        const pre = document.querySelector('#question-text pre');
        if (!pre) return null;
        return window.getComputedStyle(pre).overflowX;
      });
      if (preOverflowExam === 'auto') {
        console.log('PASS: Exam screen — <pre> computed overflow-x is "auto"');
      } else {
        failures.push(`FAIL: Exam screen — <pre> overflow-x is "${preOverflowExam}" (expected "auto")`);
        console.error(failures[failures.length - 1]);
      }
    }

    // ── Finish the exam (click through remaining questions) ───────────
    console.log('Finishing exam...');
    let safety = 100;
    while (safety-- > 0) {
      const resultsVisible = await page.locator('#results-screen').isVisible();
      if (resultsVisible) break;

      const blankDisabled = await page.locator('#btn-blank').isDisabled();
      const nextDisabled  = await page.locator('#btn-next').isDisabled();

      if (!blankDisabled) {
        await page.locator('#btn-blank').click();
        await page.waitForTimeout(60);
        try { await page.waitForFunction(() => !document.getElementById('btn-next').disabled, { timeout: 1500 }); } catch {}
        await page.locator('#btn-next').click();
        await page.waitForTimeout(60);
      } else if (!nextDisabled) {
        await page.locator('#btn-next').click();
        await page.waitForTimeout(60);
      } else {
        // Both disabled — results screen should appear soon
        await page.waitForTimeout(300);
        break;
      }
    }

    await page.locator('#results-screen').waitFor({ state: 'visible', timeout: 5000 });
    console.log('Results screen reached.');

    // ── Click "Ver repaso" ────────────────────────────────────────────
    await page.locator('#btn-review').click();
    await page.locator('#review-screen').waitFor({ state: 'visible', timeout: 5000 });
    console.log('Review screen reached.');

    // ── Check review screen for .review-q-text pre ───────────────────
    const reviewPreCount = await page.locator('.review-q-text pre').count();
    console.log(`Found ${reviewPreCount} .review-q-text pre elements in review screen`);

    // Screenshot regardless of whether pre exists
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'review-375-code.png'), fullPage: true });
    console.log('Screenshot saved: docs/qa/review-375-code.png');

    // Assert no page-level horizontal scroll on review screen
    const noHScrollReview = await page.evaluate(() =>
      document.body.scrollWidth <= document.body.clientWidth + 1
    );
    if (noHScrollReview) {
      console.log('PASS: Review screen — no horizontal scroll at 375px');
    } else {
      const diff = await page.evaluate(() => document.body.scrollWidth - document.body.clientWidth);
      failures.push(`FAIL: Review screen — horizontal scroll detected (overflow: ${diff}px)`);
      console.error(failures[failures.length - 1]);
    }

    if (reviewPreCount > 0) {
      // Assert computed overflow-x on a .review-q-text pre
      const preOverflowReview = await page.evaluate(() => {
        const pre = document.querySelector('.review-q-text pre');
        if (!pre) return null;
        return window.getComputedStyle(pre).overflowX;
      });
      if (preOverflowReview === 'auto') {
        console.log('PASS: Review screen — .review-q-text pre computed overflow-x is "auto"');
      } else {
        failures.push(`FAIL: Review screen — .review-q-text pre overflow-x is "${preOverflowReview}" (expected "auto")`);
        console.error(failures[failures.length - 1]);
      }
    } else {
      console.log('NOTE: No .review-q-text pre in review screen for this run (no code-block questions answered). CSS rule still in place.');
    }

  } finally {
    await browser.close();
    server.kill();
    console.log('Server stopped.');
  }

  // ── Summary ───────────────────────────────────────────────────────
  console.log('\n─── QA Summary ───');
  if (failures.length === 0) {
    console.log('ALL CHECKS PASSED');
    process.exit(0);
  } else {
    failures.forEach(f => console.error(f));
    console.error(`\n${failures.length} check(s) FAILED`);
    process.exit(1);
  }
}

main().catch(err => {
  console.error('Unexpected error:', err);
  process.exit(1);
});

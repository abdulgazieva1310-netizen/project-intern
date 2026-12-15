// Renders presentation/final_presentation.pdf from deck.html (#73).
//   python3 presentation/deck/chart.py && node presentation/deck/build.cjs [--png]
// Needs Playwright with Chromium (`npm i -g playwright && npx playwright install chromium`).
const { chromium } = require('playwright');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto('file://' + path.join(__dirname, 'deck.html'), { waitUntil: 'networkidle' });
  await page.pdf({ path: path.join(__dirname, '..', 'final_presentation.pdf'), width: '1280px', height: '720px', printBackground: true });
  if (process.argv.includes('--png')) {
    const slides = await page.$$('.slide');
    for (let i = 0; i < slides.length; i += 1) await slides[i].screenshot({ path: `/tmp/slide-${i + 1}.png` });
  }
  await browser.close();
  console.log('wrote presentation/final_presentation.pdf');
})();

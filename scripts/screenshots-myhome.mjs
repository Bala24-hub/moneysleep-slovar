// Глава 1 «My Home»: пять портретных экранов на ширине 393 + сравнение с эталонами docs/mockups/myhome/.
//   node scripts/screenshots-myhome.mjs [url]   (нужен npm run dev)  → docs/screens/myhome/
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const APP = process.argv[2] ?? 'http://localhost:5173/';
const OUT = new URL('../docs/screens/myhome/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const SHOTS = [
  ['MyHome-0-karta', { wish: 'house', coins: 3 }, 'map'],
  ['MyHome-1-stroim', { wish: 'house', coins: 3 }, 'wish'],
  ['MyHome-2-gotovo', { wish: 'house', coins: 5 }, 'wish'],
  ['MyHome-3-vybor', { wish: null, coins: 0, bought: [{ id: 'house', at: 1 }] }, 'wish'],
  ['MyHome-4-shchenok', { wish: 'puppy', coins: 2, bought: [{ id: 'house', at: 1 }] }, 'wish', 'tapHouse'],
];

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 393, height: 760 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.error('PAGEERROR', e.message));
await p.goto(APP);
await p.waitForFunction(() => !!window.__ms);
for (const [name, state, screen, act] of SHOTS) {
  await p.evaluate(async ([s, scr]) => { await window.__ms.meta(s); await window.__ms[scr](); }, [state, screen]);
  await p.waitForTimeout(900);
  if (act === 'tapHouse') {
    await p.mouse.click(250, 260);
    await p.waitForTimeout(400);
  }
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: OUT + name + '.png' });
  console.log('✓', name);
}
await browser.close();

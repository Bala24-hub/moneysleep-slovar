// Глава 1 «My Home», версия 2 (двор из 16 вещей): четыре состояния экрана желания на ширине 393
// и сравнение с эталонами docs/mockups/myhome-v2/Dvor-1…4.
//   node scripts/screenshots-myhome.mjs [url]   (нужен npm run dev)  → docs/screens/myhome-v2/
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const APP = process.argv[2] ?? 'http://localhost:5173/';
const OUT = new URL('../docs/screens/myhome-v2/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const PARTS = ['walls', 'door', 'window', 'roof', 'chimney'];
const YARD = ['flowers', 'mailbox', 'fence', 'doghouse', 'puppy', 'bench', 'lamp', 'apple_tree', 'telescope', 'bike', 'car'];
const b = (ids) => ids.map((id, i) => ({ id, at: i + 1 }));

const SHOTS = [
  ['Dvor-1-stroim-dom', { wish: 'roof', coins: 0, bought: b(['walls', 'door', 'window']) }],
  ['Dvor-2-v-processe', { wish: 'apple_tree', coins: 2, bought: b([...PARTS, 'flowers', 'mailbox', 'fence', 'doghouse', 'puppy']) }],
  ['Dvor-3-pered-mashinoj', { wish: 'car', coins: 4, bought: b([...PARTS, ...YARD.slice(0, -1)]) }],
  ['Dvor-4-vsyo-kupleno', { wish: null, coins: 0, bought: b([...PARTS, ...YARD]) }],
];

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 393, height: 760 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.error('PAGEERROR', e.message));
await p.goto(APP);
await p.waitForFunction(() => !!window.__ms);
for (const [name, state] of SHOTS) {
  await p.evaluate(async (s) => { await window.__ms.meta({ ...s, pending: null }); await window.__ms.wish(); }, state);
  await p.waitForTimeout(900);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: OUT + name + '.png' });
  console.log('✓', name);
}
await browser.close();

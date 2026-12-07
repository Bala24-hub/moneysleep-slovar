// Глава 1 «My Home»: кадры НА СОГЛАСОВАНИЕ (того, чего нет в эталонах). Нужен npm run dev.
//   node scripts/screenshots-myhome-proposals.mjs [url]  → docs/screens/myhome-proposals/
// Горизонтальные макеты iPad собираются на странице из тех же элементов экранов (в приложении этой раскладки нет).
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const APP = process.argv[2] ?? 'http://localhost:5173/';
const OUT = new URL('../docs/screens/myhome-proposals/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const ALL = ['house', 'puppy', 'telescope', 'fence', 'car'].map((id, i) => ({ id, at: i }));

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
async function page(w, h) {
  const p = await (await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true })).newPage();
  p.on('pageerror', (e) => console.error('PAGEERROR', e.message));
  await p.goto(APP);
  await p.waitForFunction(() => !!window.__ms);
  return p;
}
const state = (p, s, scr = 'wish') => p.evaluate(async ([st, sc]) => { await window.__ms.meta(st); await window.__ms[sc](); }, [s, scr]);
const shot = async (p, name, opts = {}) => {
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(700);
  await p.screenshot({ path: OUT + name + '.png', ...opts });
  console.log('✓', name);
};

// ---------------------------------------------------------------- портрет 393×760
const p = await page(393, 760);
await state(p, { wish: null, coins: 0, bought: ALL });
await shot(p, 'P1-mesta-predmetov-B', { clip: { x: 0, y: 150, width: 393, height: 280 } });
await state(p, { wish: 'car', coins: 3, bought: ALL.slice(0, 4) });
await shot(p, 'P2-mashina-10-monet');
await state(p, { wish: null, coins: 0, bank: 2, bought: ALL });
await shot(p, 'P3-vse-kupleno');

// ---------------------------------------------------------------- iPad горизонтально 1180×820 (макеты)
const L = await page(1180, 820);
/** Горизонтальная раскладка из элементов портретного экрана: сцена слева крупно, остальное справа. */
const landscape = (kind) => L.evaluate((kind) => {
  const scr = document.querySelector('.screen.mh:not(.screen-out) .mh-scr');
  const root = scr.parentElement;
  const W = 1180, H = 820;
  const canvas = document.createElement('div');
  canvas.className = 'mh-scr';
  Object.assign(canvas.style, { width: W + 'px', height: H + 'px', transform: 'none' });
  const box = (left, top, w, h, scale, oy = 0) => {
    const b = document.createElement('div');
    Object.assign(b.style, { position: 'absolute', left: left + 'px', top: top + 'px', width: w + 'px', height: h + 'px', overflow: 'visible' });
    const inner = document.createElement('div');
    Object.assign(inner.style, { position: 'absolute', left: 0, top: -oy * scale + 'px', width: '393px', height: '760px', transform: `scale(${scale})`, transformOrigin: '0 0' });
    b.append(inner);
    canvas.append(b);
    return inner;
  };
  const take = (sel) => [...scr.querySelectorAll(sel)];
  // шапка во всю ширину
  const hd = scr.querySelector('.mh-hd');
  Object.assign(hd.style, { left: '28px', right: 'auto', width: `${(W - 56) / 1.15}px`, top: '18px', transform: 'scale(1.15)', transformOrigin: '0 0' });
  canvas.append(hd);
  if (kind === 'map') {
    const jr = scr.querySelector('.mh-jr');
    Object.assign(jr.style, { left: '28px', right: 'auto', width: '361px', top: '92px', transform: 'scale(1.1)', transformOrigin: '0 0' });
    canvas.append(jr);
    const map = box(60, 150, 680, 640, 1.8, 205);
    map.append(scr.querySelector('.mh-map'));
    const card = scr.querySelector('.mh-card');
    Object.assign(card.style, { left: 'auto', right: '48px', bottom: 'auto', top: '430px', width: '400px', height: '120px', transform: 'scale(1.05)', transformOrigin: '100% 0' });
    canvas.append(card);
  } else {
    // сцена слева
    const scene = box(20, 120, 620, 520, 1.6, 150);
    for (const el of take(':scope > .mh-lay, :scope > .mh-im, :scope > .mh-bub')) scene.append(el);
    // справа: заголовок, монеты, кнопка, «Next: you choose!»
    const col = box(660, 150, 480, 620, 1.2, 76);
    const tt = scr.querySelector('.mh-tt');
    col.append(tt);
    const shift = (el, top) => { if (el) { el.style.top = top + 'px'; col.append(el); } };
    shift(scr.querySelector('.mh-cn'), 76 + 130);
    shift(scr.querySelector('.mh-pl'), 76 + 205);
    shift(scr.querySelector('.mh-ws'), 76 + 305);
  }
  scr.replaceWith(canvas);
  root.style.background = '#fcfcfe';
}, kind);

await state(L, { wish: 'house', coins: 3 }, 'map');
await landscape('map');
await shot(L, 'P4-ipad-karta');
await state(L, { wish: 'house', coins: 3 });
await landscape('wish');
await shot(L, 'P5-ipad-zhelanie');
await state(L, { wish: 'puppy', coins: 2, bought: ALL.slice(0, 1) });
await landscape('wish');
await shot(L, 'P6-ipad-shchenok');

// ---------------------------------------------------------------- занятие в портрете (временно, до макета)
const R = await page(393, 852);
await R.evaluate(() => window.__ms.room('words'));
await shot(R, 'P7-zanyatie-portret');
await browser.close();

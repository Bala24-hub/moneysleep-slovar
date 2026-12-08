// Новый Мо в занятиях (позы think / oops / thanks / coin) — скриншоты и проверка вёрстки:
// пузырь не выходит за карточку, кружки этапов не наезжают на монеты.
// node scripts/screenshots-room-mo.mjs [url]. Нужен dev-сервер. Пишет в docs/screens/room-mo/.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const APP = process.argv[2] ?? 'http://localhost:5173/';
const OUT = new URL('../docs/screens/room-mo/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ms = (p, fn, ...a) => p.evaluate(([f, args]) => window.__ms[f](...args), [fn, a]);
async function tap(p, id) {
  const r = await ms(p, 'rect', id);
  if (!r) throw new Error('нет на экране: ' + id);
  await p.mouse.click(r.x, r.y);
}
const idle = (p) => p.waitForFunction(() => { const s = window.__ms.state(); return s && !s.busy && !!s.target; }, null, { timeout: 20000 });
const pose = (p) => p.evaluate(() => {
  const im = document.querySelector('.screen.room:not(.screen-out) .mo-pose .mo-fig-pose.on img');
  return im ? im.getAttribute('src').replace(/.*mo_|\.webp$/g, '') : null;
});

/** Пузырь внутри карточки и текст не обрезан; последний кружок этапа (с кольцом и номером) левее монет. */
const check = (p) => p.evaluate(() => {
  const root = document.querySelector('.screen.room:not(.screen-out)');
  const out = {};
  const b = root.querySelector('.bubble:not(.hidden)');
  if (b) {
    const c = root.querySelector('.card').getBoundingClientRect();
    const r = b.getBoundingClientRect();
    const t = b.querySelector('.bubble-text');
    out.bubble = { inCard: r.left >= c.left - 0.5 && r.right <= c.right + 0.5, clipped: t.scrollWidth > t.clientWidth + 1, lines: Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight)) };
  }
  const stages = [...root.querySelectorAll('.stage')];
  const last = stages[stages.length - 1];
  let right = 0;
  for (const el of [last, ...last.querySelectorAll('*')]) right = Math.max(right, el.getBoundingClientRect().right);
  const coins = root.querySelector('.topbar .coins').getBoundingClientRect();
  out.headerGap = Math.round((coins.left - right) * 10) / 10;
  return out;
});

const DEVICES = [
  ['iPhone-375', { width: 375, height: 812 }, 3],
  ['iPhone-393', { width: 393, height: 852 }, 3],
  ['iPad-landshaft', { width: 1180, height: 820 }, 2],
  ['iPad-portret', { width: 820, height: 1180 }, 2],
];
let bad = 0;
for (const [tag, viewport, dpr] of DEVICES) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.error('PAGEERROR', e.message));
  await p.goto(APP);
  await p.waitForFunction(() => !!window.__ms);
  await p.waitForTimeout(600);
  const shot = async (n, want) => {
    const got = await pose(p);
    const c = await check(p);
    const ok = got === want && c.headerGap > 0 && (!c.bubble || (c.bubble.inCard && !c.bubble.clipped));
    if (!ok) bad++;
    await p.screenshot({ path: `${OUT}${tag}-${n}.png` });
    console.log(ok ? '✓' : '✗', tag, n, 'поза', got, JSON.stringify(c));
  };
  // Проверка: вопрос — think (третий этап ещё с замком)
  await ms(p, 'heardAll');
  await ms(p, 'next', 'kitchen.cup');
  await ms(p, 'room', 'check');
  await idle(p);
  await p.waitForTimeout(400);
  await shot('1-vopros', 'think');
  // ошибка с длинной репликой — oops
  await tap(p, 'kitchen.fork');
  await p.waitForTimeout(700);
  await shot('2-oshibka', 'oops');
  await idle(p);
  // Фразы: предмет прилетел к Мо, «Thank you» — thanks
  await ms(p, 'learnAll');
  await ms(p, 'next', 'kitchen.cup');
  await ms(p, 'room', 'phrases');
  await idle(p);
  await tap(p, 'kitchen.cup');
  await p.waitForFunction(() => document.querySelector('.screen.room:not(.screen-out) .mo-fig-pose.on img')?.src.includes('mo_thanks'), null, { timeout: 5000 });
  await p.waitForTimeout(900);
  await shot('3-spasibo', 'thanks');
  // круг до конца — coin
  for (let i = 0; i < 4; i++) {
    await idle(p);
    await tap(p, (await ms(p, 'state')).target);
    await p.waitForTimeout(200);
  }
  await p.waitForSelector('.overlay', { timeout: 30000 });
  await p.waitForTimeout(900);
  await shot('4-krug-proyden', 'coin');
  await ctx.close();
}
await browser.close();
if (bad) {
  console.error(`ошибок: ${bad}`);
  process.exit(1);
}

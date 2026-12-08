// Глава 1 «My Home» v2: полный путь в браузере — от стен до машины, 41 монета.
// Монета приходит (как после занятия), ребёнок возвращается на экран желания, события проигрываются;
// на экране выбора жмём Choose. Проверяется: каждое событие играет свой файл, эффект звучит перед репликой
// (монета — sfx_coin на каждую, покупка — sfx_buy), пузырь появляется вместе с голосом и совпадает с ним,
// все файлы есть, прогресс переживает перезапуск; в конце — тап по каждой вещи (sfx_<id>, затем «My X.»).
//   node scripts/e2e-myhome.mjs [url]   (нужен npm run dev)
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const APP = process.argv[2] ?? 'http://localhost:5173/';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 393, height: 760 }, hasTouch: true, isMobile: true });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));

async function boot() {
  await p.goto(APP);
  await p.waitForFunction(() => !!window.__ms);
  // звук: записываем каждый сегмент и что в пузыре в момент его начала (сам звук не ждём — быстрый прогон)
  await p.evaluate(() => {
    const app = window.__ms.app;
    window.__log = window.__log ?? [];
    app.audio.play = async (segs, onSeg) => {
      const rec = [];
      for (let i = 0; i < segs.length; i++) {
        onSeg?.(i);
        const bub = document.querySelector('.screen.mh:not(.screen-out) .mh-bub2 span')?.textContent ?? null;
        rec.push({ url: segs[i].url, text: segs[i].text, bub });
        await new Promise((r) => setTimeout(r, 30));
      }
      window.__log.push(rec);
      return true;
    };
  });
}
const idle = () => p.waitForFunction(() => window.__ms.app.meta.state.pending === null && !document.querySelector('.mh-bub2'), null, { timeout: 60000 });
const onChoice = () => p.evaluate(() => !!document.querySelector('.screen.mh:not(.screen-out) .mh-ch'));
async function tap(sel, i = 0) {
  const r = await p.evaluate(([s, k]) => {
    const el = document.querySelectorAll('.screen.mh:not(.screen-out) ' + s)[k];
    const b = el.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }, [sel, i]);
  await p.mouse.click(r.x, r.y);
}

await boot();
await p.evaluate(async () => { await window.__ms.meta({}); await window.__ms.wish(); });
await idle();
let coins = 0, step = 0, reloaded = false;
const picks = [];
while (true) {
  const st = await p.evaluate(() => window.__ms.app.meta.state);
  if (st.bought.length === 16) break;
  if (await onChoice()) {
    const n = await p.evaluate(() => document.querySelectorAll('.screen.mh:not(.screen-out) .mh-cd').length);
    const k = step++ % n;
    await tap('.mh-cd', k);
    await p.waitForTimeout(150);
    await tap('.mh-pl');
    await p.waitForTimeout(400);
    picks.push((await p.evaluate(() => window.__ms.app.meta.state)).bought.length + ':' + (await p.evaluate(() => window.__ms.app.meta.state.wish ?? window.__ms.app.meta.state.pending?.events?.[0]?.ev?.id)));
    await idle();
    await p.waitForTimeout(300);
    continue;
  }
  // занятие пройдено → монета; затем ребёнок возвращается на экран желания
  await p.evaluate(async () => { await window.__ms.app.meta.addCoin(); });
  coins++;
  if (coins === 20 && !reloaded) {
    // перезапуск посреди пути: состояние (и непоказанные события) из IndexedDB
    const before = JSON.stringify(await p.evaluate(() => window.__ms.app.meta.state));
    const log = await p.evaluate(() => window.__log);
    await boot();
    await p.evaluate((l) => { window.__log = l; }, log);
    const after = JSON.stringify(await p.evaluate(() => window.__ms.app.meta.state));
    console.log(before === after ? '✓ перезапуск: состояние то же' : '✗ перезапуск: состояние другое');
    reloaded = true;
  }
  await p.evaluate(() => window.__ms.wish());
  await idle();
  await p.waitForTimeout(700);
}
const st = await p.evaluate(() => window.__ms.app.meta.state);
console.log('монет:', coins, 'earned:', st.earned, 'куплено:', st.bought.length, '— порядок:', st.bought.map((b) => b.id).join(' '));

// тап по каждой вещи на экране «всё куплено»
const n0 = await p.evaluate(() => window.__log.length);
const tapped = [];
for (const id of ['walls', 'door', 'window', 'roof', 'chimney', 'flowers', 'mailbox', 'fence', 'doghouse', 'puppy', 'bench', 'lamp', 'apple_tree', 'telescope', 'bike', 'car']) {
  const pt = await p.evaluate((id) => {
    const scr = document.querySelector('.screen.mh:not(.screen-out) .mh-scr');
    const el = scr.querySelector(`polygon[data-part="${id}"]`) ?? [...scr.querySelectorAll('img.mh-tap')].find((i) => i.src.includes(`/${id}.webp`));
    const r = el.getBoundingClientRect();
    for (let fy = 0.5; fy < 0.95; fy += 0.07) for (let fx = 0.3; fx < 0.75; fx += 0.07) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy;
      if (document.elementFromPoint(x, y) === el) return { x, y };
    }
    return null;
  }, id);
  const k = await p.evaluate(() => window.__log.length);
  await p.mouse.click(pt.x, pt.y);
  await p.waitForFunction((k) => window.__log.length > k && !document.querySelector('.mh-bub2') && !document.querySelector('.mh-live'), k, { timeout: 10000 });
  await p.waitForTimeout(900); // оживление закончилось — экран снова принимает тапы
  tapped.push(id);
}

const log = await p.evaluate(() => window.__log);
const file = (u) => (u ? u.split('/').pop() : null);
let bad = 0;
const urls = new Set();
const calls = log.map((rec) => rec.map((x) => file(x.url)).join(' + '));
for (const rec of log) {
  for (const x of rec) if (x.url) urls.add(x.url);
  const voice = rec.findIndex((x) => x.text);
  const ok = rec.every((x, i) =>
    i === voice ? x.url && x.bub === x.text // пузырь появился с голосом и совпадает
      : x.url && /\/sfx_/.test(x.url) && x.bub === null && (voice < 0 || i < voice)); // эффект до голоса, без пузыря
  if (!ok) { bad++; console.log('✗', JSON.stringify(rec)); }
}
const count = (re) => calls.slice(0, n0).filter((c) => re.test(c)).length;
console.log('путь:', n0, 'звуков | choose:', count(/^mo_choose_/), '| монета:', count(/^sfx_coin/), '(с репликой:', count(/^sfx_coin\.mp3 \+ mo_/) + ')',
  '| покупка:', count(/^sfx_buy\.mp3 \+ mo_my_/), '| well done:', count(/mo_well_done/), '| ошибок порядка/пузыря:', bad);
console.log('тапы:');
calls.slice(n0).forEach((c, i) => console.log('  ', tapped[i].padEnd(11), c));
let missing = 0;
for (const u of urls) {
  const r = await p.request.fetch(new URL(u, APP).href, { method: 'HEAD' });
  if (!r.ok() || !(r.headers()['content-type'] ?? '').startsWith('audio/')) { missing++; console.log('✗ нет файла', u, r.status()); }
}
console.log('файлов:', urls.size, 'нет:', missing, '| ошибки страницы:', errors.length ? errors : 'нет');
await browser.close();

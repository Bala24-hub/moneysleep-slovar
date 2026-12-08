// Глава 1 «My Home» v2: полный путь в браузере — от стен до машины, 41 монета.
// Монета приходит (как после занятия), ребёнок возвращается на экран желания, события проигрываются;
// на экране выбора жмём Choose. Проверяется: каждое событие играет свой файл, пузырь совпадает со звуком,
// все файлы есть, прогресс переживает перезапуск.  node scripts/e2e-myhome.mjs [url]   (нужен npm run dev)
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
  // звук: записываем, что играет и что в пузыре в этот момент (сам звук не ждём — быстрый прогон)
  await p.evaluate(() => {
    const app = window.__ms.app;
    window.__log = window.__log ?? [];
    app.audio.play = async (segs) => {
      const bub = document.querySelector('.screen.mh:not(.screen-out) .mh-bub2 span')?.textContent ?? null;
      window.__log.push({ bub, segs: segs.map((s) => ({ url: s.url, text: s.text })) });
      await new Promise((r) => setTimeout(r, 40));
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
const log = await p.evaluate(() => window.__log);
console.log('монет:', coins, 'earned:', st.earned, 'куплено:', st.bought.length, '— порядок:', st.bought.map((b) => b.id).join(' '));
// пузырь = текст последнего сегмента; у каждой реплики файл
let bad = 0;
const urls = new Set();
for (const e of log) {
  const line = e.segs[e.segs.length - 1];
  if (!line.url || e.bub !== line.text) { bad++; console.log('✗', e); }
  for (const s of e.segs) if (s.url) urls.add(s.url);
}
const files = log.map((e) => e.segs.at(-1).url.split('/').pop());
const count = (re) => files.filter((f) => re.test(f)).length;
console.log('реплик:', log.length, '| choose:', count(/^mo_choose_/), '| bought:', count(/^mo_my_/), '| coin:', count(/^mo_(one_more_coin|halfway|one_more_to_go)/), '| well done:', count(/^mo_well_done/), '| пузырь ≠ звук:', bad);
let missing = 0;
for (const u of urls) {
  const r = await p.request.fetch(new URL(u, APP).href, { method: 'HEAD' });
  if (!r.ok() || !(r.headers()['content-type'] ?? '').startsWith('audio/')) { missing++; console.log('✗ нет файла', u, r.status()); }
}
console.log('файлов:', urls.size, 'нет:', missing, '| ошибки страницы:', errors.length ? errors : 'нет');
await browser.close();

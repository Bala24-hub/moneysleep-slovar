// Станок картинок через OpenAI (Доп-5, 10.12.2026). Рисует по файлам-заданиям art/tickets/<id>.json → art/out/<id>.png,
// ведёт учёт расходов в art/ledger.json и останавливается на потолке (art/config.json → capUsd, по умолчанию 15 $).
//
//   npm run draw                         сухой прогон: что будет нарисовано, сколько уже потрачено (ничего не отправляет)
//   npm run draw -- --yes                нарисовать всё, чего ещё нет в art/out/
//   npm run draw -- --only test-01-beaver --yes
//   npm run draw -- --only test-01-beaver --force --yes   перерисовать (тоже идёт в учёт)
//
// Ключа в коде нет и скрипт его не печатает: прокси среды сам подставляет ключ для api.openai.com («Сетевой секрет»).
// Нет ключа или хост закрыт — понятное сообщение и выход, без повторных попыток.
// Готовая картинка НЕ копируется в assets/ (поле out задания): это делается после приёмки.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..');
const ART = join(ROOT, 'art');
const CFG = JSON.parse(readFileSync(join(ART, 'config.json'), 'utf8'));
const LEDGER = join(ART, 'ledger.json');
const API = 'https://api.openai.com/v1/images';
const SIZES = ['1024x1024', '1024x1536', '1536x1024'];

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const value = (n) => {
  const i = argv.indexOf(n);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null;
};
const YES = flag('--yes');
const FORCE = flag('--force');
const ONLY = value('--only')?.split(',').map((s) => s.trim()).filter(Boolean) ?? null;

class Stop extends Error {}
const usd = (n) => `$${n.toFixed(3)}`;
/** Ключ в тексте ошибки OpenAI маскируется (sk-…), даже частично. */
export const scrub = (s) => String(s).replace(/sk-[A-Za-z0-9_\-*.]+/g, 'sk-…').slice(0, 400);

// ---------------------------------------------------------------- учёт
function readLedger() {
  return existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : { note: 'Учёт трат станка картинок (scripts/draw.mjs). totalUsd — нарастающим итогом.', totalUsd: 0, items: [] };
}
function writeLedger(l) {
  writeFileSync(LEDGER, JSON.stringify(l, null, 2) + '\n');
}

// ---------------------------------------------------------------- задания
function loadTickets() {
  const dir = join(ART, 'tickets');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const all = files.map((f) => ({ file: f, ...JSON.parse(readFileSync(join(dir, f), 'utf8')) }));
  return ONLY ? all.filter((t) => ONLY.includes(t.id)) : all;
}

/** Проверка задания; для заданий с Мо — обязательная строка про нашего Мо и наши позы в refs. Возвращает итоговый промпт. */
export function checkTicket(t) {
  const errs = [];
  if (!t.id || t.id !== basename(t.file, '.json')) errs.push(`id должен совпадать с именем файла (${t.file})`);
  if (!t.prompt) errs.push('нет prompt');
  if (!SIZES.includes(t.size)) errs.push(`size ${t.size}: можно ${SIZES.join(', ')}`);
  if (!['transparent', 'opaque'].includes(t.background)) errs.push('background: transparent или opaque');
  for (const r of t.refs ?? []) if (!existsSync(join(ROOT, r))) errs.push(`нет образца ${r}`);
  let prompt = t.prompt ?? '';
  if (/\bMo\b/.test(prompt)) {
    if (!(t.refs ?? []).some((r) => r.startsWith(CFG.moRefPrefix))) errs.push(`в задании с Мо нужен наш Мо в refs (${CFG.moRefPrefix}*.webp)`);
    // своя строка про Мо в задании (moRule) — только для кадров-исключений, например колпак не на голове (br-22)
    const rule = typeof t.moRule === 'string' && t.moRule.trim() ? t.moRule.trim() : CFG.moRule;
    if (!prompt.includes(rule)) prompt = `${prompt} ${rule}`;
  }
  return { errs, prompt };
}

// ---------------------------------------------------------------- запрос
const MIME = { '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

async function call(t, prompt) {
  const refs = t.refs ?? [];
  let res;
  try {
    if (refs.length) {
      // картинки-образцы — через edits: несколько файлов image[] вместе с текстом
      const fd = new FormData();
      fd.append('model', CFG.model);
      fd.append('prompt', prompt);
      fd.append('size', t.size);
      fd.append('quality', CFG.quality);
      fd.append('background', t.background);
      fd.append('output_format', CFG.outputFormat);
      fd.append('n', '1');
      for (const r of refs) fd.append('image[]', new Blob([readFileSync(join(ROOT, r))], { type: MIME[extname(r).toLowerCase()] ?? 'application/octet-stream' }), basename(r));
      res = await fetch(`${API}/edits`, { method: 'POST', body: fd });
    } else {
      res = await fetch(`${API}/generations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: CFG.model, prompt, size: t.size, quality: CFG.quality, background: t.background, output_format: CFG.outputFormat, n: 1 }),
      });
    }
  } catch (e) {
    const cause = [];
    for (let c = e; c && cause.length < 6; c = c.cause) if (c.message) cause.push(c.message);
    const msg = cause.join(' → ');
    if (/403|Proxy response|ENOTFOUND|connect_rejected/i.test(msg))
      throw new Stop(`хост api.openai.com закрыт: в среде нет «Сетевого секрета» с ключом OpenAI для api.openai.com (${scrub(msg)}). Ключ добавляет Герхард; повторять не нужно.`);
    throw new Stop(`нет связи с api.openai.com: ${scrub(msg)}`);
  }
  if (!res.ok) {
    const body = scrub(await res.text());
    if (res.status === 401) throw new Stop(`OpenAI ответил 401: ключ не подставлен или не подходит. ${body}`);
    if (res.status === 403) throw new Stop(`OpenAI ответил 403: у ключа нет доступа к модели ${CFG.model} или к картинкам. ${body}`);
    if (res.status === 429) throw new Stop(`OpenAI ответил 429: лимит или кончились кредиты. ${body}`);
    throw new Stop(`OpenAI ответил ${res.status}: ${body}`);
  }
  return res.json();
}

/** Стоимость по usage из ответа (цены за 1 млн токенов из config.json); нет usage — оценка за картинку. */
export function costOf(j, size) {
  const u = j.usage;
  const p = CFG.prices;
  if (!u) return { usd: CFG.estimatePerImageUsd[size], how: 'оценка (в ответе нет usage)' };
  const d = u.input_tokens_details ?? {};
  const image = d.image_tokens ?? 0;
  const text = d.text_tokens ?? Math.max(0, (u.input_tokens ?? 0) - image);
  const out = u.output_tokens ?? 0;
  const v = (text * p.textInputPerMillion + image * p.imageInputPerMillion + out * p.imageOutputPerMillion) / 1e6;
  return { usd: Math.round(v * 10000) / 10000, how: `usage: текст ${text}, картинки на входе ${image}, на выходе ${out} токенов` };
}

// ---------------------------------------------------------------- проверка результата
/** Кромка прозрачной картинки: альфа не выше этого (из 255). Герхард, Доп-12: «кромка не выше 8 из 255» — модель
 * оставляет на краю почти невидимую дымку 1–2 из 255 (солнце и лягушка Доп-9), это не брак. */
export const EDGE_MAX = 8;

/** Размер из заголовка PNG; для transparent — вся кромка (крайние строки и столбцы) с альфой не выше EDGE_MAX (ffmpeg → RGBA). */
export function inspect(file, t) {
  const b = readFileSync(file);
  if (b.readUInt32BE(12) !== 0x49484452) return { ok: false, why: 'не PNG' };
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  const [ew, eh] = t.size.split('x').map(Number);
  if (w !== ew || h !== eh) return { ok: false, why: `размер ${w}×${h} вместо ${t.size}` };
  if (t.background !== 'transparent') return { ok: true, w, h };
  let rgba;
  try {
    rgba = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: w * h * 4 + 1024 });
  } catch {
    return { ok: false, why: 'не проверить прозрачность: нет ffmpeg' };
  }
  const alpha = (x, y) => rgba[(y * w + x) * 4 + 3];
  let max = 0, over = 0;
  const see = (x, y) => {
    const a = alpha(x, y);
    max = Math.max(max, a);
    if (a > EDGE_MAX) over++;
  };
  for (let x = 0; x < w; x++) see(x, 0), see(x, h - 1);
  for (let y = 1; y < h - 1; y++) see(0, y), see(w - 1, y);
  return over === 0 ? { ok: true, w, h } : { ok: false, why: `фон не прозрачный: на кромке ${over} точек с альфой выше ${EDGE_MAX} (наибольшая ${max})` };
}

// ---------------------------------------------------------------- main
async function main() {
  const ledger = readLedger();
  const cap = CFG.capUsd;
  const tickets = loadTickets();
  if (ONLY && !tickets.length) throw new Stop(`нет заданий ${ONLY.join(', ')} в art/tickets/`);
  console.log(`Станок картинок: модель ${CFG.model}, качество ${CFG.quality}. Потрачено ${usd(ledger.totalUsd)} из потолка ${usd(cap)}.`);
  const todo = [];
  for (const t of tickets) {
    const { errs, prompt } = checkTicket(t);
    const out = join(ART, 'out', `${t.id}.png`);
    if (errs.length) {
      console.log(`  ✗ ${t.id}: ${errs.join('; ')}`);
      continue;
    }
    if (existsSync(out) && !FORCE) {
      console.log(`  · ${t.id}: уже нарисована (art/out/${t.id}.png), без --force не перерисовываю`);
      continue;
    }
    todo.push({ t, prompt, out });
    console.log(`  → ${t.id}: ${t.size}, фон ${t.background}, образцов ${t.refs?.length ?? 0}, оценка до ${usd(CFG.estimatePerImageUsd[t.size])}`);
  }
  const est = todo.reduce((n, x) => n + CFG.estimatePerImageUsd[x.t.size], 0);
  console.log(`Итого к рисованию: ${todo.length}, оценка до ${usd(est)}; после — до ${usd(ledger.totalUsd + est)} из ${usd(cap)}.`);
  if (!YES) return console.log('Сухой прогон: запросов не было, деньги не тратились. Для рисования добавьте --yes.');
  for (const { t, prompt, out } of todo) {
    const next = CFG.estimatePerImageUsd[t.size];
    if (ledger.totalUsd >= cap || ledger.totalUsd + next > cap)
      throw new Stop(`потолок: потрачено ${usd(ledger.totalUsd)}, следующая картинка до ${usd(next)}, потолок ${usd(cap)}. Ничего не рисую.`);
    console.log(`  … ${t.id}`);
    const j = await call(t, prompt);
    const b64 = j.data?.[0]?.b64_json;
    const cost = costOf(j, t.size);
    ledger.totalUsd = Math.round((ledger.totalUsd + cost.usd) * 10000) / 10000;
    const item = { id: t.id, at: new Date().toISOString(), model: CFG.model, size: t.size, quality: CFG.quality, background: t.background, costUsd: cost.usd, cost: cost.how, totalUsd: ledger.totalUsd, status: 'брак', reason: '' };
    if (!b64) {
      item.reason = 'в ответе нет картинки';
    } else {
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, Buffer.from(b64, 'base64'));
      const ch = inspect(out, t);
      item.status = ch.ok ? 'ok' : 'брак';
      item.reason = ch.ok ? '' : ch.why;
      item.file = `art/out/${t.id}.png`;
    }
    ledger.items.push(item);
    writeLedger(ledger);
    console.log(`  ${item.status === 'ok' ? '✓' : '✗ брак:'} ${t.id} ${item.reason} — ${usd(cost.usd)} (${cost.how}); итого ${usd(ledger.totalUsd)}`);
  }
}

// запуск как скрипт (а не импорт из тестов)
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main().catch((e) => {
    console.error(e instanceof Stop ? `Стоп: ${e.message}` : e);
    process.exit(e instanceof Stop ? 2 : 1);
  });

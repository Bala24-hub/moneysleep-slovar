// Озвучка языковых пакетов голосом Mo (ElevenLabs). Офлайн-инструмент для ассетов — приложение ElevenLabs не вызывает.
//
//   npm run voice                                   сухой прогон: что озвучить, сколько знаков (ничего не тратит)
//   npm run voice -- --lang en-US,es-419 --yes      генерация (стоп, если знаков больше --max-chars, по умолчанию 2500)
//   npm run voice -- --only kitchen.cup --yes       только эти id
//   npm run voice -- --force mo.thank_you --yes     перезаписать эти id, даже если файл есть
//   npm run voice -- --lang myhome                  реплики двора (assets/myhome/audio, тексты из src/meta/myhome.ts)
//   npm run voice -- --ping                         проверка связи и ключа без кредитов (пустой текст)
//   VOICE_PYTHON=.venv-voice/bin/python npm run voice -- --lang en-US,myhome --retake --below 150 --takes 3 --max-credits 300 --yes
//                                                   дубли для строк ниже 150 Гц (замер Praat), остаётся дубль ближе к медиане набора
//   npm run voice -- --sample docs/audio-preview/test-v4 --name A --model eleven_v4 --prefix "[warmly] " --texts "Hi!|Try again." --yes
//                                                   проба в тестовую папку (ассеты не трогает): <name>_1.mp3 …, <name>.json, <name>_all.mp3
//
// Ключа в коде нет: прокси среды подставляет заголовок xi-api-key для api.elevenlabs.io (сетевой секрет).
// NODE_USE_ENV_PROXY=1 (в npm-скрипте) — чтобы fetch в Node ходил через HTTPS_PROXY.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { formId } from '../../src/content/keys.ts';
import { voiceLines } from '../../src/meta/myhome.ts';
import type { Line, Pack } from '../../src/content/types.ts';
import { ROOT, loadCatalog, loadPack } from '../../scripts/packs-lib.ts';
import { writeMouthTrack } from '../../scripts/mouth-tracks.ts';
import { concatWithGaps, loudness, pitch, shape, type Pitch } from './audio.ts';

interface Config {
  voiceId: string;
  modelId: string;
  outputFormat: string;
  targetLufs: number;
  peakLimit: number;
  keepSilenceSec: number;
  silenceThresholdDb: number;
  previewGapSec: number;
  maxChars: number;
}
const CFG = JSON.parse(readFileSync(join(import.meta.dirname, 'config.json'), 'utf8')) as Config;

interface Item {
  lang: string;
  id: string;
  text: string;
  file: string; // относительно корня репозитория
  chars: number;
}

interface LogEntry {
  text: string;
  chars: number;
  voiceId: string;
  modelId: string;
  lufs: number;
  at: string;
  /** Высота голоса (Praat), Гц, и какой дубль оставлен — после --retake. */
  f0?: number;
  take?: string;
}
type Log = Record<string, LogEntry>;

// ---------------------------------------------------------------- аргументы
const argv = process.argv.slice(2);
const flag = (n: string) => argv.includes(n);
const list = (n: string): string[] | null => {
  const i = argv.indexOf(n);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1].split(',').map((s) => s.trim()).filter(Boolean) : null;
};
const num = (n: string, d: number) => {
  const v = list(n);
  return v ? Number(v[0]) : d;
};
const YES = flag('--yes');
const MAX = num('--max-chars', CFG.maxChars);
/** Лимит кредитов по ответам API (заголовок character-cost); перед каждой строкой — с запасом «1 знак = 1 кредит». */
const MAX_CREDITS = num('--max-credits', Infinity);
const ONLY = list('--only');
const FORCE = new Set(list('--force') ?? []);
/** Реплики двора: не языковой пакет, а свой источник (assets/myhome/audio). */
const MYHOME = 'myhome';
const LANGS = list('--lang') ?? [...loadCatalog().languages.map((l) => l.lang), MYHOME];
const PING = flag('--ping');
/** Значение флага как есть (без разбиения по запятым): для --texts и --prefix. */
const raw = (n: string): string | null => {
  const i = argv.indexOf(n);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null;
};
const SAMPLE = raw('--sample');
const RETAKE = flag('--retake');
const BELOW = num('--below', 150);
const TAKES = num('--takes', 3);
const MODEL = raw('--model') ?? CFG.modelId;
/** Только обработать уже лежащие файлы (обрезка + громкость), без ElevenLabs и без кредитов. */
const RESHAPE = list('--reshape');
const chars = (t: string) => [...t].length;

// ---------------------------------------------------------------- что озвучивать (порядок как в pack.json)
function entries(pack: Pack): [string, Line][] {
  const out: [string, Line][] = [];
  for (const [id, w] of Object.entries(pack.words)) out.push([id, w], [formId(id), w.form]);
  out.push(...Object.entries(pack.phrases), ...Object.entries(pack.actions ?? {}), ...Object.entries(pack.matrix ?? {}), ...Object.entries(pack.mo));
  return out;
}

interface Src {
  id: string;
  text: string;
  file: string; // относительно корня репозитория
}

/** Все записи источника: языковой пакет (порядок pack.json) или реплики двора (порядок voiceLines). */
function source(lang: string): Src[] {
  if (lang === MYHOME) return voiceLines().map((l) => ({ id: basename(l.audio, '.mp3'), text: l.text, file: l.audio }));
  const pack = loadPack(lang);
  if (!pack) throw new Error(`нет пакета content/packs/${lang}/pack.json`);
  return entries(pack).map(([id, line]) => ({ id, text: line?.text?.trim() ?? '', file: join(pack.audioDir, line?.audio || `${id}.mp3`) }));
}

/**
 * Озвучить, если файла нет или он записан этим скриптом другим голосом, моделью или текстом (по журналу).
 * Готовые файлы пакетов без журнала — эталон из ассетов, их не трогаем без --force.
 * Двор: файлы без журнала — старая запись другим голосом, они перезаписываются. Прерванный прогон продолжается с места.
 */
function needed(lang: string, x: Src, log: Log): boolean {
  if (!existsSync(join(ROOT, x.file)) || FORCE.has(x.id)) return true;
  const e = log[x.id];
  // файл без записи в журнале: в пакетах это готовые ассеты (эталон, не трогаем), во дворе — старая запись другим голосом
  if (!e) return lang === MYHOME;
  return e.voiceId !== CFG.voiceId || e.modelId !== CFG.modelId || e.text !== x.text;
}

function plan(lang: string): { items: Item[]; noText: string[] } {
  const log = readLog(lang);
  const items: Item[] = [];
  const noText: string[] = [];
  for (const { id, text, file } of source(lang)) {
    if (ONLY && !ONLY.includes(id)) continue;
    if (!needed(lang, { id, text, file }, log)) continue;
    if (!text) {
      noText.push(id);
      continue;
    }
    if (!file.endsWith('.mp3')) throw new Error(`${lang}/${id}: скрипт пишет только .mp3, а в пакете ${file}`);
    items.push({ lang, id, text, file, chars: chars(text) });
  }
  return { items, noText };
}

// ---------------------------------------------------------------- ElevenLabs
class Stop extends Error {}

const CLOSED =
  'Прокси среды не пускает к api.elevenlabs.io. Нужен «Сетевой секрет» среды для api.elevenlabs.io (заголовок xi-api-key): он подставляет ключ и открывает домен.';

/** Причина сетевой ошибки fetch целиком: undici прячет ответ прокси («Proxy response (403) …») в глубине cause. */
function netCause(e: unknown): string {
  const parts: string[] = [];
  for (let c = e as { message?: string; cause?: unknown } | undefined; c && parts.length < 6; c = c.cause as typeof c)
    if (c.message && !parts.includes(c.message)) parts.push(c.message);
  return parts.join(' → ');
}

async function tts(text: string, model = CFG.modelId): Promise<{ audio: Buffer; cost: number | null }> {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${CFG.voiceId}?output_format=${CFG.outputFormat}`;
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({ text, model_id: model }),
      });
    } catch (e) {
      throw new Stop(`нет связи с api.elevenlabs.io (${netCause(e)}).\n${CLOSED}`);
    }
    if (res.ok) {
      const cost = Number(res.headers.get('character-cost') ?? res.headers.get('x-character-count') ?? NaN);
      return { audio: Buffer.from(await res.arrayBuffer()), cost: Number.isFinite(cost) ? cost : null };
    }
    const body = (await res.text()).slice(0, 300);
    if (res.status === 401 || res.status === 403)
      throw new Stop(`ElevenLabs ответил ${res.status}: ${body}\nКлюч не подставлен или не подходит: нужен «Сетевой секрет» среды для api.elevenlabs.io (путь /v1/text-to-speech/, заголовок xi-api-key).`);
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      const wait = 2000 * 2 ** (attempt - 1);
      console.log(`  … ${res.status}, повтор через ${wait / 1000} с`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    throw new Stop(`ElevenLabs ответил ${res.status}: ${body}`);
  }
}

/**
 * Проверка связи без кредитов: тот же запрос, что при озвучке, но с пустым текстом.
 * С ключом ElevenLabs отвечает 200 и пустым mp3 (0 знаков) или ошибкой проверки текста (400/422); 401 — ключа нет.
 */
async function ping() {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${CFG.voiceId}?output_format=${CFG.outputFormat}`;
  console.log(`Проверка связи: POST ${url.replace(/\?.*/, '')} с пустым текстом (0 знаков, кредиты не тратятся).`);
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({ text: '', model_id: CFG.modelId }),
    });
  } catch (e) {
    console.log(`Нет связи: ${netCause(e)}`);
    console.log(CLOSED);
    process.exitCode = 1;
    return;
  }
  const audio = (res.headers.get('content-type') ?? '').startsWith('audio/');
  const body = audio ? '' : (await res.text()).slice(0, 400);
  const cost = res.headers.get('character-cost') ?? res.headers.get('x-character-count');
  console.log(`Ответ: ${res.status} ${res.statusText}${audio ? `, пустой звук (${res.headers.get('content-type')})` : ''}${cost != null ? `, списано знаков: ${cost}` : ''}`);
  if (body) console.log(body);
  if (res.ok || res.status === 400 || res.status === 422) console.log('Итог: домен открыт, ключ принят. Можно озвучивать.');
  else if (res.status === 401 || res.status === 403) {
    console.log('Итог: домен открыт, но ключ не подставлен или не подходит: нужен «Сетевой секрет» для api.elevenlabs.io, заголовок xi-api-key.');
    process.exitCode = 1;
  } else {
    console.log('Итог: неожиданный ответ, озвучку не запускать.');
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------- журнал и прослушка
const logPath = (lang: string) => join(import.meta.dirname, 'log', `${lang}.json`);
const readLog = (lang: string): Log => (existsSync(logPath(lang)) ? JSON.parse(readFileSync(logPath(lang), 'utf8')) : {});
const writeLog = (lang: string, log: Log) => {
  mkdirSync(dirname(logPath(lang)), { recursive: true });
  writeFileSync(logPath(lang), JSON.stringify(log, null, 2) + '\n');
};

/** docs/audio-preview/<lang>-<комната>.mp3 — всё, что озвучено скриптом, в порядке pack.json. */
async function buildPreviews(lang: string): Promise<string[]> {
  if (lang === MYHOME) {
    const log = readLog(lang);
    const files = source(lang)
      .filter((x) => log[x.id] && existsSync(join(ROOT, x.file)))
      .map((x) => join(ROOT, x.file));
    if (!files.length) return [];
    const out = join(ROOT, 'docs/audio-preview', `${MYHOME}.mp3`);
    mkdirSync(dirname(out), { recursive: true });
    await concatWithGaps(files, out, CFG.previewGapSec);
    return [`docs/audio-preview/${MYHOME}.mp3 (${files.length} строк)`];
  }
  const pack = loadPack(lang)!;
  const log = readLog(lang);
  const rooms = loadCatalog().rooms;
  const made: string[] = [];
  for (const [i, room] of rooms.entries()) {
    const ids = entries(pack)
      .map(([id, line]) => ({ id, file: join(ROOT, pack.audioDir, line?.audio || `${id}.mp3`) }))
      .filter(({ id, file }) => log[id] && existsSync(file))
      .filter(({ id }) => id.startsWith(`${room}.`) || id.includes(`.${room}.`) || (i === 0 && id.startsWith('mo.')));
    if (!ids.length) continue;
    const out = join(ROOT, 'docs/audio-preview', `${lang}-${room}.mp3`);
    mkdirSync(dirname(out), { recursive: true });
    await concatWithGaps(ids.map((x) => x.file), out, CFG.previewGapSec);
    made.push(`docs/audio-preview/${lang}-${room}.mp3 (${ids.length} строк)`);
  }
  return made;
}

// ---------------------------------------------------------------- обработка готовых файлов
/** --reshape id,…: перезаписывает ТОЛЬКО эти файлы тем же конвейером (обрезка тишины + громкость). Сеть не нужна. */
async function reshapeExisting(ids: string[]) {
  let n = 0;
  for (const lang of LANGS) {
    const byId = new Map(source(lang).map((x) => [x.id, join(ROOT, x.file)]));
    for (const id of ids) {
      if (!byId.has(id)) throw new Error(`${lang}: нет записи ${id}`);
      if (!existsSync(byId.get(id)!)) throw new Error(`${lang}: нет файла ${byId.get(id)}`);
    }
    for (const id of ids) {
      const file = byId.get(id)!;
      const before = await loudness(file);
      const tmp = mkdtempSync(join(tmpdir(), 'ms-reshape-'));
      try {
        const src = join(tmp, 'src.mp3');
        writeFileSync(src, readFileSync(file));
        const part = file + '.part.mp3';
        const after = await shape(src, part, CFG);
        renameSync(part, file);
        writeMouthTrack(file);
        n++;
        console.log(`  ✓ ${lang} ${id}: ${before.toFixed(1)} → ${after.toFixed(1)} LUFS`);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    }
  }
  console.log(`Обработано файлов: ${n}. Запросов к ElevenLabs: 0, кредиты не тратились.`);
}

// ---------------------------------------------------------------- проба
/**
 * --sample <папка>: озвучить --texts "a|b|…" моделью --model с префиксом --prefix в тестовую папку под docs/audio-preview/.
 * Обработка обычная (обрезка, громкость); ассеты, журнал и дорожки рта не трогаются. Стоп, если по ответу API списано больше --max-chars.
 */
async function sample(dir: string) {
  const out = join(ROOT, dir);
  if (!out.startsWith(join(ROOT, 'docs/audio-preview') + '/')) throw new Error('--sample пишет только в docs/audio-preview/<папка>');
  const name = raw('--name') ?? 'S';
  const prefix = raw('--prefix') ?? '';
  const texts = (raw('--texts') ?? '').split('|').map((t) => t.trim()).filter(Boolean);
  if (!texts.length) throw new Error('нет --texts "строка 1|строка 2"');
  const sent = texts.map((t) => prefix + t);
  const total = sent.reduce((n, t) => n + chars(t), 0);
  console.log(`Проба ${name}: голос ${CFG.voiceId} · модель ${MODEL} · префикс ${JSON.stringify(prefix)} → ${dir}`);
  sent.forEach((t, i) => console.log(`  ${name}_${i + 1}  ${String(chars(t)).padStart(3)}  ${t}`));
  console.log(`Итого: ${sent.length} строк, ${total} знаков. Лимит --max-chars ${MAX}.`);
  if (!YES) return console.log('Сухой прогон: ничего не отправлено. Для генерации добавьте --yes.');
  if (total > MAX) {
    process.exitCode = 2;
    return console.log(`Стоп: ${total} знаков больше лимита ${MAX}.`);
  }
  mkdirSync(out, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), 'ms-sample-'));
  const items: { file: string; text: string; sent: string; chars: number; cost: number | null; lufs: number }[] = [];
  let apiCost = 0;
  try {
    for (const [i, t] of sent.entries()) {
      const { audio, cost } = await tts(t, MODEL);
      if (cost != null) apiCost += cost;
      const rawFile = join(tmp, 'raw.mp3');
      writeFileSync(rawFile, audio);
      const file = `${name}_${i + 1}.mp3`;
      const lufs = await shape(rawFile, join(out, file), CFG);
      items.push({ file, text: texts[i], sent: t, chars: chars(t), cost, lufs });
      console.log(`  ✓ ${file} (${chars(t)} зн., по API ${cost ?? '?'}, ${lufs.toFixed(1)} LUFS)`);
      if (apiCost > MAX) throw new Stop(`по ответу API списано ${apiCost}, больше лимита ${MAX}`);
    }
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    console.log(`\nОстановлено: ${e.message}`);
    process.exitCode = 1;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
    if (items.length) {
      writeFileSync(join(out, `${name}.json`), JSON.stringify({ voiceId: CFG.voiceId, modelId: MODEL, prefix, apiCost, items }, null, 2) + '\n');
      await concatWithGaps(items.map((x) => join(out, x.file)), join(out, `${name}_all.mp3`), CFG.previewGapSec);
    }
    console.log(`\nГотово ${items.length} из ${sent.length}; знаков отправлено ${items.reduce((n, x) => n + x.chars, 0)}; по ответу API списано ${apiCost}.`);
  }
}

// ---------------------------------------------------------------- дубли низких строк
/**
 * --retake: замерить высоту всех строк, записанных скриптом текущим голосом и моделью (эталон без журнала не трогаем),
 * и для строк ниже --below Гц (снизу вверх) сделать до --takes дублей. Дубль, попавший в ±10 % от медианы набора
 * при нормальной длине (0,7–1,45 от исходной), останавливает перебор. Остаётся вариант (исходник или дубль),
 * ближайший к медиане при нормальной длине. Стоп по --max-credits до того, как сумма из ответов API превысит лимит.
 */
async function retake() {
  type Row = Item & { abs: string; before: Pitch };
  const all: Item[] = [];
  for (const lang of LANGS) {
    const log = readLog(lang);
    for (const x of source(lang)) {
      const e = log[x.id];
      if (!e || e.voiceId !== CFG.voiceId || e.modelId !== CFG.modelId || e.text !== x.text || !existsSync(join(ROOT, x.file))) continue;
      all.push({ lang, id: x.id, text: x.text, file: x.file, chars: chars(x.text) });
    }
  }
  const measured = await pitch(all.map((x) => join(ROOT, x.file)));
  const f0s = measured.map((m) => m.f0).filter(Number.isFinite).sort((a, b) => a - b);
  const median = f0s[f0s.length >> 1];
  const dist = (f: number) => (Number.isFinite(f) ? Math.abs(f - median) : Infinity);
  const rows: Row[] = all
    .map((x, i) => ({ ...x, abs: join(ROOT, x.file), before: measured[i] }))
    .filter((x) => !(x.before.f0 >= BELOW) && (!ONLY || ONLY.includes(x.id)))
    .sort((a, b) => (a.before.f0 || 0) - (b.before.f0 || 0));
  const est1 = rows.reduce((n, x) => n + Math.ceil(x.chars / 2), 0);
  console.log(`Высота (Praat): ${all.length} строк, медиана ${median.toFixed(0)} Гц. Ниже ${BELOW} Гц: ${rows.length} строк, ${rows.reduce((n, x) => n + x.chars, 0)} знаков (один дубль на каждую ≈ ${est1} кредитов).`);
  for (const x of rows) console.log(`  ${x.lang.padEnd(6)} ${x.id.padEnd(36)} ${x.before.f0.toFixed(0).padStart(4)} Гц  ${String(x.chars).padStart(3)} зн.  ${x.text.slice(0, 50)}`);
  if (!YES) return console.log(`Сухой прогон: ничего не отправлено. Для дублей добавьте --yes (до ${TAKES} на строку, лимит --max-credits ${MAX_CREDITS}).`);

  const tmp = mkdtempSync(join(tmpdir(), 'ms-retake-'));
  const report: Record<string, unknown>[] = [];
  const pairs: string[] = [];
  const touched = new Set<string>();
  let apiCost = 0;
  let sent = 0;
  const notReached: Row[] = []; // не хватило остатка кредитов — пропущены, перебор идёт дальше (короткие ещё влезают)
  try {
    for (const x of rows) {
      const lenOk = (s: number) => s >= 0.7 * x.before.speech && s <= 1.45 * x.before.speech;
      const cands = [{ file: x.abs, f0: x.before.f0, speech: x.before.speech, take: 0, lufs: NaN }];
      let budget = true;
      for (let k = 1; k <= TAKES; k++) {
        const rate = sent ? apiCost / sent : 0.5;
        if (apiCost + Math.ceil(x.chars * rate * 1.1) > MAX_CREDITS) {
          budget = false;
          break;
        }
        const { audio, cost } = await tts(x.text);
        apiCost += cost ?? x.chars;
        sent += x.chars;
        const rawFile = join(tmp, 'raw.mp3');
        writeFileSync(rawFile, audio);
        const file = join(tmp, `${x.lang}__${x.id}__${k}.mp3`);
        const lufs = await shape(rawFile, file, CFG);
        const [m] = await pitch([file]);
        cands.push({ file, f0: m.f0, speech: m.speech, take: k, lufs });
        console.log(`  ${x.id} дубль ${k}: ${Number.isFinite(m.f0) ? m.f0.toFixed(0) : '—'} Гц, речь ${m.speech.toFixed(2)} с (исходник ${x.before.speech.toFixed(2)} с)`);
        if (dist(m.f0) <= 0.1 * median && lenOk(m.speech)) break;
      }
      if (cands.length === 1) {
        notReached.push(x);
        continue;
      }
      const best = cands.filter((c) => lenOk(c.speech)).sort((a, b) => dist(a.f0) - dist(b.f0))[0];
      const takes = cands.length - 1;
      const allLow = cands.slice(1).every((c) => !(c.f0 >= BELOW));
      if (best.take > 0) {
        const old = join(tmp, `${x.lang}__${x.id}__old.mp3`);
        copyFileSync(x.abs, old);
        copyFileSync(best.file, x.abs);
        writeMouthTrack(x.abs);
        const log = readLog(x.lang);
        log[x.id] = { ...log[x.id], lufs: best.lufs, at: new Date().toISOString(), f0: Math.round(best.f0), take: `${best.take}/${takes}` };
        writeLog(x.lang, log);
        touched.add(x.lang);
        pairs.push(old, x.abs);
      }
      const row = { lang: x.lang, id: x.id, text: x.text, before: Math.round(x.before.f0), after: Math.round(best.f0), takes, kept: best.take ? `дубль ${best.take}` : 'исходник', allLow };
      report.push(row);
      console.log(`✓ ${x.id}: ${row.before} → ${row.after} Гц (${row.kept}, дублей ${takes}${allLow ? ', все дубли ниже порога' : ''})${budget ? '' : ' — следующий дубль не влез в лимит'}`);
    }
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    console.log(`\nОстановлено: ${e.message}`);
    process.exitCode = 1;
  } finally {
    if (pairs.length) await concatWithGaps(pairs, join(ROOT, 'docs/audio-preview/retake-do-posle.mp3'), CFG.previewGapSec);
    rmSync(tmp, { recursive: true, force: true });
    writeFileSync(join(import.meta.dirname, 'log', 'retake.json'), JSON.stringify({ at: new Date().toISOString(), median: Math.round(median), below: BELOW, apiCost, report, notReached: notReached.map((x) => ({ id: x.id, f0: Math.round(x.before.f0) })) }, null, 2) + '\n');
    console.log(`\nЗаменено ${pairs.length / 2} из ${report.length} обработанных; пропущено из-за лимита: ${notReached.length}${notReached.length ? ` (${notReached.map((x) => x.id).join(', ')})` : ''}. Знаков отправлено ${sent}, по ответу API списано ${apiCost}.`);
    if (pairs.length) console.log('Прослушка до/после: docs/audio-preview/retake-do-posle.mp3');
    for (const lang of touched) for (const p of await buildPreviews(lang)) console.log(`Прослушка: ${p}`);
  }
}

// ---------------------------------------------------------------- main
async function main() {
  if (PING) return ping();
  if (SAMPLE) return sample(SAMPLE);
  if (RETAKE) return retake();
  if (RESHAPE) return reshapeExisting(RESHAPE);
  console.log(`Голос Mo: ${CFG.voiceId} · ${CFG.modelId} · ${CFG.outputFormat}`);
  const all: Item[] = [];
  for (const lang of LANGS) {
    const { items, noText } = plan(lang);
    const sum = items.reduce((s, x) => s + x.chars, 0);
    console.log(`\n${lang}: озвучить ${items.length} строк, ${sum} знаков`);
    const w = Math.max(10, ...items.map((x) => x.id.length));
    for (const x of items) console.log(`  ${x.id.padEnd(w)}  ${String(x.chars).padStart(3)}  ${x.text}`);
    if (noText.length) console.log(`  без текста, пропущено: ${noText.length}${noText.length <= 6 ? ` (${noText.join(', ')})` : ''}`);
    all.push(...items);
  }
  const total = all.reduce((s, x) => s + x.chars, 0);
  console.log(`\nИтого: ${all.length} строк, ${total} знаков ≈ ${Math.ceil(total / 2)} кредитов (ElevenLabs списывает около 0,5 кредита за знак). Лимит --max-chars ${MAX}${Number.isFinite(MAX_CREDITS) ? `, --max-credits ${MAX_CREDITS}` : ''}.`);

  if (!YES) {
    console.log('Сухой прогон: ничего не отправлено и не потрачено. Для генерации добавьте --yes.');
    return;
  }
  if (!all.length) return console.log('Озвучивать нечего.');
  if (total > MAX) {
    console.log(`Стоп: ${total} знаков больше лимита ${MAX}. Ничего не сгенерировано (поднимите --max-chars, если так задумано).`);
    process.exitCode = 2;
    return;
  }

  let spent = 0;
  let apiCost = 0; // по ответам API; если заголовка нет — считаем знаки
  let done = 0;
  const touched = new Set<string>();
  const tmp = mkdtempSync(join(tmpdir(), 'ms-tts-'));
  try {
    for (const x of all) {
      if (apiCost + x.chars > MAX_CREDITS) throw new Stop(`дальше лимит кредитов: списано ${apiCost}, следующая строка до ${x.chars}, лимит --max-credits ${MAX_CREDITS}`);
      const { audio, cost } = await tts(x.text);
      spent += x.chars;
      apiCost += cost ?? x.chars;
      const raw = join(tmp, 'raw.mp3');
      writeFileSync(raw, audio);
      const final = join(ROOT, x.file);
      const part = final + '.part.mp3';
      mkdirSync(dirname(final), { recursive: true });
      const lufs = await shape(raw, part, CFG);
      renameSync(part, final);
      writeMouthTrack(final); // дорожка рта рядом с mp3
      const log = readLog(x.lang);
      log[x.id] = { text: x.text, chars: x.chars, voiceId: CFG.voiceId, modelId: CFG.modelId, lufs, at: new Date().toISOString() };
      writeLog(x.lang, log);
      touched.add(x.lang);
      done++;
      console.log(`  ✓ ${x.lang} ${x.id} (${x.chars} зн., ${lufs.toFixed(1)} LUFS)`);
    }
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    console.log(`\nОстановлено: ${e.message}`);
    process.exitCode = 1;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
    console.log(`\nСгенерировано файлов: ${done} из ${all.length}; знаков отправлено: ${spent}; по ответу API списано: ${apiCost}.`);
    for (const lang of touched) for (const p of await buildPreviews(lang)) console.log(`Прослушка: ${p}`);
    const packs = [...touched].filter((l) => l !== MYHOME);
    if (packs.length) {
      console.log('\nВалидатор:');
      try {
        console.log(execFileSync('node', [join(ROOT, 'scripts/validate-packs.ts'), ...packs], { encoding: 'utf8' }));
      } catch (e) {
        console.log((e as { stdout?: string }).stdout ?? String(e));
      }
    }
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

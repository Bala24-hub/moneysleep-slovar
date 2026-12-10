// Озвучка языковых пакетов голосом Mo (ElevenLabs). Офлайн-инструмент для ассетов — приложение ElevenLabs не вызывает.
//
//   npm run voice                                   сухой прогон: что озвучить, сколько знаков (ничего не тратит)
//   npm run voice -- --lang en-US,es-419 --yes      генерация (стоп, если знаков больше --max-chars, по умолчанию 2500)
//   npm run voice -- --only kitchen.cup --yes       только эти id
//   npm run voice -- --force mo.thank_you --yes     перезаписать эти id, даже если файл есть
//   npm run voice -- --lang myhome                  реплики двора (assets/myhome/audio, тексты из src/meta/myhome.ts)
//   npm run voice -- --ping                         проверка связи и ключа без кредитов (пустой текст)
//   npm run voice -- --balance                      остаток кредитов (без трат)
//   VOICE_PYTHON=.venv-voice/bin/python npm run voice -- --lang en-US,myhome --retake --below 150 --takes 3 --max-credits 300 --yes
//                                                   дубли для строк ниже 150 Гц (замер Praat), остаётся дубль ближе к медиане набора
//   npm run voice -- --lang hints                   подсказки экранов (content/hints.json, en-US) → assets/audio/en-US/hint.*.mp3
//   npm run voice -- --lang story-ru                русский перевод сказок по предложениям (content/stories/ru-RU) → assets/stories/<id>/ru-RU/
//   npm run voice -- --story mo-and-the-storm --level 1 --yes
//                                                   рассказчик сказки: реплики уровня + тайминги слов (/with-timestamps)
//   npm run voice -- --story mo-and-the-storm --level 1 --rate 0.85 --yes
//                                                   замедленные копии (atempo, высота голоса та же), тайминги × 1/0,85
//   npm run voice -- --sample docs/audio-preview/test-v4 --name A --model eleven_v4 --prefix "[warmly] " --texts "Hi!|Try again." --yes
//                                                   проба в тестовую папку (ассеты не трогает): <name>_1.mp3 …, <name>.json, <name>_all.mp3
//
// Ключа в коде нет: прокси среды подставляет заголовок xi-api-key для api.elevenlabs.io (сетевой секрет).
// NODE_USE_ENV_PROXY=1 (в npm-скрипте) — чтобы fetch в Node ходил через HTTPS_PROXY.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { formId } from '../../src/content/keys.ts';
import { voiceLines } from '../../src/meta/myhome.ts';
import { WORD, lineText, linesOf, type Level, type StoryCatalog, type StoryFile } from '../../src/stories/story.ts';
import type { Line, Pack } from '../../src/content/types.ts';
import { ROOT, loadCatalog, loadPack } from '../../scripts/packs-lib.ts';
import { writeMouthTrack } from '../../scripts/mouth-tracks.ts';
import { concatWithGaps, cut, decode, loudness, pitch, shape, type Pitch } from './audio.ts';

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
  /** Тишина в начале файла для отдельных id, с (приветствие на старте: iPhone не съедает начало «Hello»). */
  leadSilenceSec?: Record<string, number>;
  /** Голоса на языке родителя (подсказки экранов; это не Мо): ru → голос и модель. */
  parentVoices?: Record<string, { voiceId: string; modelId: string }>;
}
const CFG = JSON.parse(readFileSync(join(import.meta.dirname, 'config.json'), 'utf8')) as Config;
/** Обработка для строки id: общие настройки + своя тишина в начале, если задана. */
const shapeFor = (id: string) => ({ ...CFG, leadSec: CFG.leadSilenceSec?.[id] });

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
/** Подсказки экранов (content/hints.json): запись Мо на изучаемом языке, en-US. */
const HINTS = 'hints';
const HINTS_LANG = 'en-US';
/** Подсказки на языке родителя (ru): свой голос из parentVoices, без дорожки рта (это не голос Мо), assets/parent/ru/. */
const HINTS_RU = 'hints-ru';
/** Русский перевод сказок по предложениям (Доп-14): content/stories/ru-RU/<сказка>.l<уровень>.json ([{id, text}]) →
 *  assets/stories/<сказка>/ru-RU/<id>.mp3; голос родителя (parentVoices.ru), без дорожки рта. */
const STORY_RU = 'story-ru';
/** Голос родителя (не Мо): свой голос из parentVoices.ru, без дорожки рта, без прослушки по комнатам. */
const PARENT = new Set([HINTS_RU, STORY_RU]);
const LANGS = list('--lang') ?? [...loadCatalog().languages.map((l) => l.lang), MYHOME, HINTS, HINTS_RU, STORY_RU];
/** Голос и модель источника: подсказки и перевод сказки на языке родителя — свой голос, всё остальное — Мо. */
function voiceFor(lang: string): { voiceId: string; modelId: string } {
  if (!PARENT.has(lang)) return { voiceId: CFG.voiceId, modelId: CFG.modelId };
  const v = CFG.parentVoices?.ru;
  if (!v) throw new Error('нет parentVoices.ru в config.json');
  return v;
}
const PING = flag('--ping');
const BALANCE = flag('--balance');
/** Значение флага как есть (без разбиения по запятым): для --texts и --prefix. */
const raw = (n: string): string | null => {
  const i = argv.indexOf(n);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null;
};
const SAMPLE = raw('--sample');
/** --story <id> --level 1: рассказчик сказки с таймингами слов. */
const STORY = raw('--story');
const LEVEL = num('--level', 1) as Level;
/** --story <id> --level 1 --rate 0.85: замедлить готовые записи рассказчика (без ElevenLabs, без кредитов). */
const RATE = raw('--rate');
/** --sample --as <id>: обработать дубли как эту строку (тишина в начале из leadSilenceSec) и положить рядом дорожку рта — готово к замене. */
const AS = raw('--as');
/** --sample --voice <id>: проба другим голосом (только в тестовую папку; config.json и ассеты не меняются). */
const VOICE = raw('--voice') ?? CFG.voiceId;
if (VOICE !== CFG.voiceId && !SAMPLE) throw new Error('--voice только вместе с --sample (проба в docs/audio-preview/)');
const RETAKE = flag('--retake');
const BELOW = num('--below', 150);
const TAKES = num('--takes', 3);
const BATCH_TEST = raw('--batch-test');
const BATCH_FIX = flag('--batch-fix');
const MODEL = raw('--model') ?? CFG.modelId;
/** Только обработать уже лежащие файлы (обрезка + громкость), без ElevenLabs и без кредитов. */
const RESHAPE = list('--reshape');
const chars = (t: string) => [...t].length;

// ---------------------------------------------------------------- что озвучивать (порядок как в pack.json)
function entries(pack: Pack): [string, Line][] {
  const out: [string, Line][] = [];
  for (const [id, w] of Object.entries(pack.words)) out.push([id, w], [formId(id), w.form]);
  out.push(...Object.entries(pack.phrases), ...Object.entries(pack.actions ?? {}), ...Object.entries(pack.matrix ?? {}), ...Object.entries(pack.mo), ...Object.entries(pack.start ?? {}));
  if (pack.startGreet) out.push(['start.greet', pack.startGreet]);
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
  if (lang === HINTS) {
    const f = JSON.parse(readFileSync(join(ROOT, 'content/hints.json'), 'utf8')) as { hints: Record<string, Record<string, { text: string }>> };
    const dir = loadPack(HINTS_LANG)!.audioDir;
    return Object.entries(f.hints).map(([id, h]) => ({ id, text: h[HINTS_LANG]?.text?.trim() ?? '', file: join(dir, `${id}.mp3`) }));
  }
  if (lang === HINTS_RU) {
    const f = JSON.parse(readFileSync(join(ROOT, 'content/hints.json'), 'utf8')) as { hints: Record<string, Record<string, { text: string }>> };
    return Object.entries(f.hints).map(([id, h]) => ({ id, text: h.ru?.text?.trim() ?? '', file: `assets/parent/ru/${id}.mp3` }));
  }
  if (lang === STORY_RU) {
    const dir = join(ROOT, 'content/stories/ru-RU');
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((f) => /\.l\d\.json$/.test(f))
      .sort()
      .flatMap((f) => {
        const story = f.replace(/\.l\d\.json$/, '');
        const lines = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { id: string; text: string }[];
        return lines.map(({ id, text }) => ({ id, text: text.trim(), file: `assets/stories/${story}/ru-RU/${id}.mp3` }));
      });
  }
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
  // файл без записи в журнале: в пакетах — готовые ассеты (без --force не трогаем); во дворе и в подсказках — перезаписать
  if (!e) return lang === MYHOME || lang === HINTS || PARENT.has(lang);
  const v = voiceFor(lang);
  return e.voiceId !== v.voiceId || e.modelId !== v.modelId || e.text !== x.text;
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

/** POST к text-to-speech: повторы на 429/5xx, понятные ошибки сети и ключа. */
async function request(path: string, text: string, accept: string, model = CFG.modelId, voice = VOICE): Promise<Response> {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${voice}${path}?output_format=${CFG.outputFormat}`;
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: accept },
        body: JSON.stringify({ text, model_id: model }),
      });
    } catch (e) {
      throw new Stop(`нет связи с api.elevenlabs.io (${netCause(e)}).\n${CLOSED}`);
    }
    if (res.ok) return res;
    const body = (await res.text()).slice(0, 300);
    if (body.includes('quota_exceeded'))
      throw new Stop(`ElevenLabs ответил ${res.status}: ${body}\nКончилась квота: лимит кредитов самого API-ключа или аккаунта. Поднять лимит ключа — ElevenLabs → Developers → API Keys, или пополнить кредиты; потом запустить тот же прогон, он продолжится с места.`);
    if (res.status === 401 || res.status === 403)
      throw new Stop(`ElevenLabs ответил ${res.status}: ${body}\nКлюч не подставлен или не подходит: нужен «Сетевой секрет» среды для api.elevenlabs.io (заголовок xi-api-key).`);
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      const wait = 2000 * 2 ** (attempt - 1);
      console.log(`  … ${res.status}, повтор через ${wait / 1000} с`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    throw new Stop(`ElevenLabs ответил ${res.status}: ${body}`);
  }
}

const costOf = (res: Response) => {
  const c = Number(res.headers.get('character-cost') ?? res.headers.get('x-character-count') ?? NaN);
  return Number.isFinite(c) ? c : null;
};

async function tts(text: string, model = CFG.modelId, voice = VOICE): Promise<{ audio: Buffer; cost: number | null }> {
  const res = await request('', text, 'audio/mpeg', model, voice);
  return { audio: Buffer.from(await res.arrayBuffer()), cost: costOf(res) };
}

interface Alignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

/** /with-timestamps: звук и время каждого символа исходного текста. */
async function ttsTimed(text: string): Promise<{ audio: Buffer; align: Alignment; cost: number | null }> {
  const res = await request('/with-timestamps', text, 'application/json');
  const j = (await res.json()) as { audio_base64: string; alignment: Alignment };
  return { audio: Buffer.from(j.audio_base64, 'base64'), align: j.alignment, cost: costOf(res) };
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
  if (lang === HINTS || PARENT.has(lang)) return [];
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
        const after = await shape(src, part, shapeFor(id));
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
 * Голос — --voice (по умолчанию из config.json). Обработка обычная (обрезка, громкость); ассеты и журнал не трогаются. С --as <id> — обработка как у строки id
 * (тишина в начале из leadSilenceSec) и дорожка рта рядом с каждым дублем. Стоп, если по ответу API списано больше --max-chars.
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
  console.log(`Проба ${name}: голос ${VOICE} · модель ${MODEL} · префикс ${JSON.stringify(prefix)}${AS ? ` · как ${AS}` : ''} → ${dir}`);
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
      const lufs = await shape(rawFile, join(out, file), AS ? shapeFor(AS) : CFG);
      if (AS) writeMouthTrack(join(out, file));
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
      writeFileSync(join(out, `${name}.json`), JSON.stringify({ voiceId: VOICE, modelId: MODEL, prefix, apiCost, items }, null, 2) + '\n');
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

// ---------------------------------------------------------------- пачки
/**
 * Несколько строк в ОДНОЙ генерации (так сделан эталон): v4 читает одиночные короткие строки низко, а в ряду — живее.
 * Текст пачки — строки через пробел, каждая со своим знаком конца; режется по времени символов (/with-timestamps):
 * разрез — в самом тихом месте паузы между строками, дальше обычная обработка (обрезка тишины, громкость).
 */
type Kind = 'word' | 'form' | 'sentence';
const ROOMS = new Set(loadCatalog().rooms);
const kindOf = (lang: string, id: string): Kind =>
  lang === MYHOME ? 'sentence' : id.startsWith('form.') ? 'form' : ROOMS.has(id.split('.')[0]) && id.split('.').length === 2 ? 'word' : 'sentence';
/** Как строка звучит в пачке: слова и формы — с большой буквы и точкой, обрывок фразы («This is») — с многоточием. */
function spoken(kind: Kind, text: string): string {
  if (/[.!?…]$/.test(text)) return text;
  return kind === 'sentence' ? `${text}…` : `${text[0].toUpperCase()}${text.slice(1)}.`;
}

async function cutBatch(parts: string[], tmp: string, tag: string): Promise<{ files: string[]; cost: number | null; chars: number }> {
  const text = parts.join(' ');
  const { audio, align, cost } = await ttsTimed(text);
  if (align.characters.join('') !== text) throw new Stop(`выравнивание не совпало с текстом пачки: ${text}`);
  const rawFile = join(tmp, `${tag}.mp3`);
  writeFileSync(rawFile, audio);
  const x = await decode(rawFile, 16000);
  const dur = x.length / 16000;
  const fr = 160;
  const energy = (t: number) => {
    const i = Math.max(0, Math.round(t * 100)) * fr;
    let e = 0;
    for (let k = i; k < Math.min(x.length, i + fr); k++) e += x[k] * x[k];
    return e;
  };
  const spans: [number, number][] = [];
  let o = 0;
  for (const p of parts) {
    spans.push([align.character_start_times_seconds[o], align.character_end_times_seconds[o + p.length - 1]]);
    o += p.length + 1;
  }
  const bounds = [0];
  for (let i = 1; i < parts.length; i++) {
    const a = spans[i - 1][1] - 0.03;
    const b = spans[i][0] + 0.03;
    let best = (a + b) / 2;
    for (let t = a; t <= b; t += 0.01) if (energy(t) < energy(best)) best = t;
    bounds.push(best);
  }
  bounds.push(dur);
  const files: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const seg = join(tmp, `${tag}_${i + 1}.wav`);
    await cut(rawFile, bounds[i], bounds[i + 1], seg);
    const out = join(tmp, `${tag}_${i + 1}.mp3`);
    await shape(seg, out, CFG);
    files.push(out);
  }
  return { files, cost, chars: chars(text) };
}

const edgesOk = (p: Pitch) => p.edges[0] < -35 && p.edges[1] < -35;

/** --batch-test <папка> --texts "Oven.|Kitchen towel.|…": одна генерация, нарезка и замер в тестовую папку. */
async function batchTest(dir: string) {
  const out = join(ROOT, dir);
  if (!out.startsWith(join(ROOT, 'docs/audio-preview') + '/')) throw new Error('--batch-test пишет только в docs/audio-preview/<папка>');
  const parts = (raw('--texts') ?? '').split('|').map((t) => t.trim()).filter(Boolean);
  const text = parts.join(' ');
  console.log(`Пачка: «${text}» — ${chars(text)} знаков, модель ${CFG.modelId}. Лимит --max-chars ${MAX}.`);
  if (!YES) return console.log('Сухой прогон: ничего не отправлено. Для генерации добавьте --yes.');
  if (chars(text) > MAX) return console.log(`Стоп: больше лимита ${MAX}.`);
  mkdirSync(out, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), 'ms-batch-'));
  try {
    const { files, cost } = await cutBatch(parts, tmp, 'test');
    const names = parts.map((p, i) => `${i + 1}_${p.toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '')}.mp3`);
    files.forEach((f, i) => copyFileSync(f, join(out, names[i])));
    copyFileSync(join(tmp, 'test.mp3'), join(out, '0_pachka_celikom.mp3'));
    const m = await pitch(names.map((n) => join(out, n)));
    const rows = parts.map((p, i) => ({ file: names[i], text: p, f0: Math.round(m[i].f0), speech: m[i].speech, edges: m[i].edges }));
    for (const r of rows) console.log(`  ${r.file.padEnd(24)} ${String(r.f0).padStart(4)} Гц  речь ${r.speech.toFixed(2)} с  края ${r.edges.join(' / ')} дБ${edgesOk(m[rows.indexOf(r)]) ? '' : '  ОБРЕЗАНО?'}`);
    const above = rows.filter((r) => r.f0 > 160).length;
    console.log(`Выше 160 Гц: ${above} из ${rows.length}. По ответу API списано ${cost ?? '?'}.`);
    writeFileSync(join(out, 'test.json'), JSON.stringify({ text, modelId: CFG.modelId, cost, rows }, null, 2) + '\n');
    await concatWithGaps(names.map((n) => join(out, n)), join(out, 'all.mp3'), CFG.previewGapSec);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Детерминированное перемешивание (mulberry32). */
function shuffled<T>(a: T[], seed: number): T[] {
  const r = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

/**
 * --batch-fix: все строки ниже --below Гц (замер Praat), кроме очень длинных (>200 знаков), переозвучиваются пачками:
 * слова по 6, формы по 6, предложения по 3–4; в пачку строки раскладываются по кругу от самой низкой, порядок перемешан.
 * Файл заменяется, только если края не обрезаны, длина речи в 0,6–1,6 от прежней и новая высота выше старой.
 */
async function batchFix() {
  type Row = Item & { abs: string; before: Pitch; kind: Kind };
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
  const lowAll: Row[] = all
    .map((x, i) => ({ ...x, abs: join(ROOT, x.file), before: measured[i], kind: kindOf(x.lang, x.id) }))
    .filter((x) => !(x.before.f0 >= BELOW) && (!ONLY || ONLY.includes(x.id)));
  const tooLong = lowAll.filter((x) => x.chars > 200);
  const low = lowAll.filter((x) => x.chars <= 200);
  const batches: Row[][] = [];
  for (const [kind, size] of [['word', 6], ['form', 6], ['sentence', 4]] as const) {
    const g = low.filter((x) => x.kind === kind).sort((a, b) => (a.before.f0 || 0) - (b.before.f0 || 0));
    const nb = Math.ceil(g.length / size);
    for (let b = 0; b < nb; b++) batches.push(shuffled(g.filter((_, i) => i % nb === b), batches.length + 1));
  }
  const textOf = (b: Row[]) => b.map((x) => spoken(x.kind, x.text)).join(' ');
  const totalChars = batches.reduce((n, b) => n + chars(textOf(b)), 0);
  console.log(`Высота (Praat): ${all.length} строк. Ниже ${BELOW} Гц: ${lowAll.length}; в пачки: ${low.length}${tooLong.length ? `, слишком длинные (не пачкой): ${tooLong.map((x) => x.id).join(', ')}` : ''}.`);
  console.log(`Пачек ${batches.length}, ${totalChars} знаков (≈ ${Math.ceil(totalChars / 2)} кредитов). Лимит --max-credits ${MAX_CREDITS}.`);
  for (const b of batches) console.log(`  [${b.map((x) => x.before.f0.toFixed(0)).join(' ')}] ${textOf(b)}`);
  if (!YES) return console.log('Сухой прогон: ничего не отправлено. Для генерации добавьте --yes.');

  const tmp = mkdtempSync(join(tmpdir(), 'ms-batchfix-'));
  const report: Record<string, unknown>[] = [];
  const pairs: string[] = [];
  const touched = new Set<string>();
  const skipped: string[] = [];
  let apiCost = 0;
  let sent = 0;
  try {
    for (const [bi, b] of batches.entries()) {
      const text = textOf(b);
      const rate = sent ? apiCost / sent : 0.5;
      if (apiCost + Math.ceil(chars(text) * rate * 1.1) > MAX_CREDITS) {
        skipped.push(...b.map((x) => x.id));
        continue;
      }
      const { files, cost, chars: n } = await cutBatch(b.map((x) => spoken(x.kind, x.text)), tmp, `b${bi + 1}`);
      apiCost += cost ?? n;
      sent += n;
      const m = await pitch(files);
      for (const [i, x] of b.entries()) {
        const p = m[i];
        const lenOk = p.speech >= 0.6 * x.before.speech && p.speech <= 1.6 * x.before.speech;
        const why = !edgesOk(p) ? `край обрезан (${p.edges.join(' / ')} дБ)` : !lenOk ? `длина ${p.speech.toFixed(2)} с при прежней ${x.before.speech.toFixed(2)} с` : !(p.f0 > x.before.f0) ? 'не выше прежней' : '';
        if (!why) {
          const old = join(tmp, `${x.lang}__${x.id}__old.mp3`);
          copyFileSync(x.abs, old);
          copyFileSync(files[i], x.abs);
          writeMouthTrack(x.abs);
          const log = readLog(x.lang);
          log[x.id] = { ...log[x.id], lufs: await loudness(x.abs), at: new Date().toISOString(), f0: Math.round(p.f0), take: 'batch' };
          writeLog(x.lang, log);
          touched.add(x.lang);
          pairs.push(old, x.abs);
        }
        report.push({ lang: x.lang, id: x.id, text: x.text, before: Math.round(x.before.f0), after: Math.round(p.f0), replaced: !why, why: why || undefined });
        console.log(`  ${why ? '·' : '✓'} ${x.id}: ${x.before.f0.toFixed(0)} → ${Number.isFinite(p.f0) ? p.f0.toFixed(0) : '—'} Гц${why ? ` — оставлен прежний: ${why}` : ''}`);
      }
      console.log(`пачка ${bi + 1}/${batches.length}: по API ${cost ?? '?'}, всего ${apiCost}`);
    }
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    console.log(`\nОстановлено: ${e.message}`);
    process.exitCode = 1;
  } finally {
    if (pairs.length) await concatWithGaps(pairs, join(ROOT, 'docs/audio-preview/batch-do-posle.mp3'), CFG.previewGapSec);
    rmSync(tmp, { recursive: true, force: true });
    const after = await pitch(all.map((x) => join(ROOT, x.file)));
    const left = all.filter((_, i) => !(after[i].f0 >= BELOW)).map((x, i) => x.id);
    writeFileSync(join(import.meta.dirname, 'log', 'batch.json'), JSON.stringify({ at: new Date().toISOString(), below: BELOW, wasBelow: lowAll.length, leftBelow: left.length, apiCost, report, skipped, tooLong: tooLong.map((x) => x.id), left }, null, 2) + '\n');
    console.log(`\nБыло ниже ${BELOW} Гц: ${lowAll.length}; заменено ${pairs.length / 2}; осталось ниже: ${left.length}. Пропущено из-за лимита: ${skipped.length}. Знаков отправлено ${sent}, по ответу API списано ${apiCost}.`);
    if (pairs.length) console.log('Прослушка до/после: docs/audio-preview/batch-do-posle.mp3');
    for (const lang of touched) for (const p of await buildPreviews(lang)) console.log(`Прослушка: ${p}`);
  }
}

// ---------------------------------------------------------------- рассказчик сказки
/** Тишина перед голосом в файле реплики сказки, с: старт сразу, без щелчка. */
const STORY_LEAD = 0.1;

interface StoryVoiceLine {
  text: string;
  /** Длина файла, с. */
  dur: number;
  /** Слова реплики по порядку (как WORD в src/stories/story.ts): [начало, конец], с от начала файла. */
  wt: [number, number][];
}
interface StoryVoice {
  voiceId: string;
  modelId: string;
  /** l1 / l2 → номер реплики «01» … → запись. */
  [level: string]: string | Record<string, StoryVoiceLine>;
}

/**
 * --story <id> --level 1: реплики уровня голосом Mo через /with-timestamps. Файл — assets/stories/<id>/<lang>/l<уровень>_NN.mp3,
 * тайминги слов — content/stories/<lang>/<id>.voice.json (по ним экран подсвечивает слова). Текст — реплика целиком
 * (у реплик с пропуском — a + слово + b, без «…»). Переозвучивается реплика, у которой поменялись текст, голос или модель.
 * Тайминги из ответа сдвигаются на срезанную тишину в начале (после обработки голос начинается ровно через STORY_LEAD).
 */
/**
 * --rate 0.85: замедлить записи рассказчика уровня без смены высоты голоса (ffmpeg atempo), без запросов к ElevenLabs.
 * Оригиналы (1,0) остаются; копии — assets/stories/<id>/<lang>/<rate>/l<уровень>_NN.mp3; тайминги и длительности × 1/rate
 * → voice.json: rates[rate].l<уровень>; rate по умолчанию для приложения — voice.json → rate (решение Герхарда 10.12.2026: 0,85).
 */
async function storyRate(id: string, level: Level, rate: string) {
  const k = Number(rate);
  if (!(k > 0.5 && k < 2)) throw new Error(`--rate ${rate}: нужна скорость от 0,5 до 2`);
  const cat = JSON.parse(readFileSync(join(ROOT, 'content/stories/catalog.json'), 'utf8')) as StoryCatalog;
  const meta = cat.stories.find((x) => x.id === id);
  if (!meta) throw new Error(`нет сказки ${id} в content/stories/catalog.json`);
  const vPath = join(ROOT, `content/stories/${meta.lang}/${id}.voice.json`);
  if (!existsSync(vPath)) throw new Error(`нет ${relative(ROOT, vPath)}: сначала записать рассказчика (--story … --yes)`);
  const voice = JSON.parse(readFileSync(vPath, 'utf8')) as StoryVoice & { rates?: Record<string, Record<string, Record<string, StoryVoiceLine>>>; rate?: string };
  const lk = `l${level}`;
  const src = (voice[lk] ?? {}) as Record<string, StoryVoiceLine>;
  const nos = Object.keys(src).sort();
  console.log(`Замедление «${id}», уровень ${level}: ${nos.length} реплик × ${rate} (atempo, без ElevenLabs) → ${meta.images}/${meta.lang}/${rate}/`);
  if (!YES) return console.log('Сухой прогон: ничего не сделано. Для обработки добавьте --yes.');
  const out: Record<string, StoryVoiceLine> = {};
  for (const no of nos) {
    const from = join(ROOT, `${meta.images}/${meta.lang}/${lk}_${no}.mp3`);
    const to = join(ROOT, `${meta.images}/${meta.lang}/${rate}/${lk}_${no}.mp3`);
    mkdirSync(dirname(to), { recursive: true });
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', from, '-af', `atempo=${rate}`, '-ar', '44100', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '128k', to]);
    const e = src[no];
    const r2 = (t: number) => Math.round((t / k) * 100) / 100;
    const dur = Math.round(((await decode(to, 16000)).length / 16000) * 100) / 100;
    out[no] = { text: e.text, dur, wt: e.wt.map(([a, b]) => [r2(a), r2(b)]) };
    console.log(`  ✓ ${lk}_${no}: ${e.dur} → ${dur} с`);
  }
  voice.rates = { ...(voice.rates ?? {}), [rate]: { ...(voice.rates?.[rate] ?? {}), [lk]: out } };
  voice.rate = rate;
  writeFileSync(vPath, JSON.stringify(voice, null, 1) + '\n');
  console.log(`Готово: ${nos.length} файлов, кредиты не тратились. Скорость по умолчанию в ${relative(ROOT, vPath)}: ${rate}.`);
}

async function story(id: string, level: Level) {
  const cat = JSON.parse(readFileSync(join(ROOT, 'content/stories/catalog.json'), 'utf8')) as StoryCatalog;
  const meta = cat.stories.find((x) => x.id === id);
  if (!meta) throw new Error(`нет сказки ${id} в content/stories/catalog.json`);
  const file = JSON.parse(readFileSync(join(ROOT, `content/stories/${meta.lang}/${id}.json`), 'utf8')) as StoryFile;
  const vPath = join(ROOT, `content/stories/${meta.lang}/${id}.voice.json`);
  const voice: StoryVoice = existsSync(vPath) ? JSON.parse(readFileSync(vPath, 'utf8')) : { voiceId: CFG.voiceId, modelId: CFG.modelId };
  const lk = `l${level}`;
  const sameVoice = voice.voiceId === CFG.voiceId && voice.modelId === CFG.modelId;
  const done = (sameVoice ? (voice[lk] as Record<string, StoryVoiceLine> | undefined) : undefined) ?? {};
  const audioOf = (no: string) => `${meta.images}/${meta.lang}/${lk}_${no}.mp3`;
  const items = linesOf(file, level)
    .map((l, i) => ({ no: String(i + 1).padStart(2, '0'), text: lineText(l) }))
    .filter((x) => (!ONLY || ONLY.includes(x.no)) && (FORCE.has(x.no) || done[x.no]?.text !== x.text || !existsSync(join(ROOT, audioOf(x.no)))));
  const total = items.reduce((n, x) => n + chars(x.text), 0);
  console.log(`Рассказчик «${id}», уровень ${level}: голос ${CFG.voiceId} · ${CFG.modelId} → ${meta.images}/${meta.lang}/`);
  for (const x of items) console.log(`  ${lk}_${x.no}  ${String(chars(x.text)).padStart(4)}  ${x.text}`);
  console.log(`Итого: ${items.length} реплик, ${total} знаков ≈ ${Math.ceil(total / 2)} кредитов. Лимит --max-chars ${MAX}${Number.isFinite(MAX_CREDITS) ? `, --max-credits ${MAX_CREDITS}` : ''}.`);
  if (!YES) return console.log('Сухой прогон: ничего не отправлено. Для генерации добавьте --yes.');
  if (!items.length) return console.log('Озвучивать нечего.');
  if (total > MAX) {
    process.exitCode = 2;
    return console.log(`Стоп: ${total} знаков больше лимита ${MAX}.`);
  }
  const out: StoryVoice = sameVoice ? voice : { voiceId: CFG.voiceId, modelId: CFG.modelId };
  const lines: Record<string, StoryVoiceLine> = { ...done };
  let apiCost = 0;
  const tmp = mkdtempSync(join(tmpdir(), 'ms-story-'));
  try {
    for (const x of items) {
      if (apiCost + chars(x.text) > MAX_CREDITS) throw new Stop(`дальше лимит кредитов: списано ${apiCost}, лимит --max-credits ${MAX_CREDITS}`);
      const { audio, align, cost } = await ttsTimed(x.text);
      apiCost += cost ?? chars(x.text);
      if (align.characters.join('') !== x.text) throw new Stop(`${lk}_${x.no}: выравнивание не совпало с текстом`);
      const rawFile = join(tmp, 'raw.mp3');
      writeFileSync(rawFile, audio);
      // где в сыром файле начинается голос (тот же порог, что у обрезки тишины)
      const pcm = await decode(rawFile, 44100);
      const thr = 10 ** (CFG.silenceThresholdDb / 20);
      let first = 0;
      while (first < pcm.length && Math.abs(pcm[first]) <= thr) first++;
      const shift = first / 44100 - STORY_LEAD;
      const final = join(ROOT, audioOf(x.no));
      mkdirSync(dirname(final), { recursive: true });
      const lufs = await shape(rawFile, final + '.part.mp3', { ...CFG, leadSec: STORY_LEAD });
      renameSync(final + '.part.mp3', final);
      const st = align.character_start_times_seconds, en = align.character_end_times_seconds;
      const r2 = (t: number) => Math.round(Math.max(0, t - shift) * 100) / 100;
      const wt = [...x.text.matchAll(WORD)].map((m): [number, number] => [r2(st[m.index!]), r2(en[m.index! + m[0].length - 1])]);
      const dur = Math.round(((await decode(final, 16000)).length / 16000) * 100) / 100;
      lines[x.no] = { text: x.text, dur, wt };
      out[lk] = Object.fromEntries(Object.entries(lines).sort(([a], [b]) => a.localeCompare(b)));
      // замедленные копии этой реплики устарели: убрать (приложение играет 1,0), заново — --rate
      for (const r of Object.values((out.rates ?? {}) as unknown as Record<string, Record<string, Record<string, unknown>>>)) delete r[lk]?.[x.no];
      writeFileSync(vPath, JSON.stringify(out, null, 1) + '\n');
      console.log(`  ✓ ${lk}_${x.no} (${chars(x.text)} зн., по API ${cost ?? '?'}, ${lufs.toFixed(1)} LUFS, ${dur} с, слов ${wt.length})`);
    }
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    console.log(`\nОстановлено: ${e.message}`);
    process.exitCode = 1;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
    console.log(`\nПо ответу API списано ${apiCost}. Тайминги: ${relative(ROOT, vPath)}`);
  }
}

/** --balance: остаток кредитов (GET /v1/user/subscription), кредиты не тратит. Ключ подставляет прокси среды. */
async function balance() {
  let res: Response;
  try {
    res = await fetch('https://api.elevenlabs.io/v1/user/subscription');
  } catch (e) {
    throw new Stop(`нет связи с api.elevenlabs.io (${netCause(e)}).\n${CLOSED}`);
  }
  if (!res.ok) {
    console.log(`ElevenLabs ответил ${res.status}: ${(await res.text()).slice(0, 300)}`);
    if (res.status === 401 || res.status === 403) console.log('Остаток отсюда не виден: у ключа нет права user_read (или ключ не подставлен). Остаток — в кабинете ElevenLabs или дать ключу право user_read.');
    process.exitCode = 1;
    return;
  }
  const j = (await res.json()) as { character_count: number; character_limit: number; next_character_count_reset_unix?: number; tier?: string };
  const reset = j.next_character_count_reset_unix ? new Date(j.next_character_count_reset_unix * 1000).toISOString().slice(0, 10) : '?';
  console.log(`Кредиты ElevenLabs${j.tier ? ` (${j.tier})` : ''}: израсходовано ${j.character_count} из ${j.character_limit}, осталось ${j.character_limit - j.character_count}. Сброс ${reset}.`);
}

// ---------------------------------------------------------------- main
async function main() {
  if (PING) return ping();
  if (BALANCE) return balance();
  if (STORY && RATE) return storyRate(STORY, LEVEL, RATE);
  if (STORY) return story(STORY, LEVEL);
  if (SAMPLE) return sample(SAMPLE);
  if (RETAKE) return retake();
  if (BATCH_TEST) return batchTest(BATCH_TEST);
  if (BATCH_FIX) return batchFix();
  if (RESHAPE) return reshapeExisting(RESHAPE);
  console.log(`Голос Mo: ${CFG.voiceId} · ${CFG.modelId} · ${CFG.outputFormat}${LANGS.some((l) => PARENT.has(l)) ? ` · голос родителя ru: ${voiceFor(HINTS_RU).voiceId} · ${voiceFor(HINTS_RU).modelId}` : ''}`);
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
      const v = voiceFor(x.lang);
      const { audio, cost } = await tts(x.text, v.modelId, v.voiceId);
      spent += x.chars;
      apiCost += cost ?? x.chars;
      const raw = join(tmp, 'raw.mp3');
      writeFileSync(raw, audio);
      const final = join(ROOT, x.file);
      const part = final + '.part.mp3';
      mkdirSync(dirname(final), { recursive: true });
      const lufs = await shape(raw, part, shapeFor(x.id));
      renameSync(part, final);
      if (!PARENT.has(x.lang)) writeMouthTrack(final); // дорожка рта рядом с mp3 (не у голоса родителя: рот Мо под него не двигается)
      const log = readLog(x.lang);
      log[x.id] = { text: x.text, chars: x.chars, voiceId: v.voiceId, modelId: v.modelId, lufs, at: new Date().toISOString() };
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
    const packs = [...touched].filter((l) => l !== MYHOME && l !== HINTS && !PARENT.has(l));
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

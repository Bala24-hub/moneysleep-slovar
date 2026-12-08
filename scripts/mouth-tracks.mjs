// Дорожки рта Мо: для каждого mp3 с голосом Мо рядом кладём <имя>.mouth.json (считается заранее, не в приложении —
// одинаково на всех устройствах и проверяется тестом). Нужен ffmpeg.
//   node scripts/mouth-tracks.mjs            — пересчитать всё в assets/myhome/audio (mo_*.mp3)
//   node scripts/mouth-tracks.mjs --check    — только проверить: дорожки есть и сделаны по нынешним mp3
//   node scripts/mouth-tracks.mjs <папка>…   — другие папки
// Правило (лист «Рот Мо», проба Mo-govorit-proba.mp4): громкость RMS по кадрам 40 мс, за 100 % — 90-й перцентиль
// громкости фразы; ниже 6 % — рот закрыт (0), 6–30 % — small (1), 30–62 % — medium (2) и o (3) по очереди от отрезка
// к отрезку, выше 62 % — a (4). Рот держится не меньше двух кадров: одиночные скачки сглаживаются.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const RATE = 16000;
const MS = 40;
const LOW = 0.06, MID = 0.3, HIGH = 0.62;

export function trackOf(samples) {
  const n = Math.ceil(samples.length / ((RATE * MS) / 1000));
  const step = (RATE * MS) / 1000;
  const rms = [];
  for (let i = 0; i < n; i++) {
    let s = 0, c = 0;
    for (let j = i * step; j < Math.min(samples.length, (i + 1) * step); j++, c++) s += samples[j] * samples[j];
    rms.push(c ? Math.sqrt(s / c) : 0);
  }
  const sorted = [...rms].sort((a, b) => a - b);
  const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))] || 1;
  // полосы: 0 закрыт, 1 small, 'm' середина, 4 a
  let band = rms.map((r) => (r / p90 < LOW ? 0 : r / p90 < MID ? 1 : r / p90 < HIGH ? 'm' : 4));
  // одиночный кадр — к соседу (сначала к предыдущему), пока одиночных не останется
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < band.length; i++) {
      const prev = band[i - 1], next = band[i + 1];
      if (band[i] !== prev && band[i] !== next && band.length > 1) {
        band[i] = prev ?? next;
        changed = true;
      }
    }
  }
  // середина: medium и o по очереди, от отрезка к отрезку
  let alt = 0;
  return band
    .map((b, i) => {
      if (b !== 'm') return b;
      if (band[i - 1] !== 'm') alt++;
      return alt % 2 ? 2 : 3;
    })
    .join('');
}

function decode(file) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

const sha1 = (file) => createHash('sha1').update(readFileSync(file)).digest('hex');

const args = process.argv.slice(2);
const check = args.includes('--check');
const dirs = args.filter((a) => !a.startsWith('--'));
if (!dirs.length) dirs.push('assets/myhome/audio');

let bad = 0, made = 0;
for (const d of dirs) {
  const dir = join(ROOT, d);
  for (const f of readdirSync(dir).filter((n) => /^mo_.*\.(mp3|m4a)$/.test(n)).sort()) {
    const mp3 = join(dir, f);
    const out = mp3.replace(/\.(mp3|m4a)$/, '.mouth.json');
    const hash = sha1(mp3);
    if (check) {
      const ok = existsSync(out) && JSON.parse(readFileSync(out, 'utf8')).sha1 === hash;
      if (!ok) {
        bad++;
        console.log('✗', relative(ROOT, out), existsSync(out) ? 'сделана по старому mp3' : 'нет');
      }
      continue;
    }
    const samples = decode(mp3);
    const m = trackOf(samples);
    const track = { v: 1, ms: MS, dur: Math.round((samples.length / RATE) * 1000) / 1000, sha1: hash, m };
    writeFileSync(out, JSON.stringify(track) + '\n');
    made++;
    const open = [...m].filter((c) => c !== '0').length;
    console.log('✓', relative(ROOT, out), `${m.length} кадров, рот открыт ${Math.round((open / m.length) * 100)} %`);
  }
}
if (check) {
  console.log(bad ? `дорожек не хватает или устарели: ${bad}` : 'все дорожки на месте');
  process.exit(bad ? 1 : 0);
}
console.log(`готово: ${made}`);

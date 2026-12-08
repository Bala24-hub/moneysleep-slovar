// Дорожки рта Мо: для каждого mp3 с голосом Мо рядом кладём <имя>.mouth.json (считается заранее, не в приложении —
// одинаково на всех устройствах и проверяется тестом). Нужен ffmpeg.
//   npm run mouth                — пересчитать всё: assets/audio/<язык>/*.mp3 (занятия) и assets/myhome/audio/mo_*.mp3
//   npm run mouth -- --check     — только проверить: дорожки есть и сделаны по нынешним mp3
// tools/voice сам пересчитывает дорожку для каждого нового или переделанного файла.
// Правило (лист «Рот Мо», проба Mo-govorit-proba.mp4): громкость RMS по кадрам 40 мс, за 100 % — 90-й перцентиль
// громкости фразы; ниже 6 % — рот закрыт (0), 6–30 % — small (1), 30–62 % — medium (2) и o (3) по очереди от отрезка
// к отрезку, выше 62 % — a (4). Рот держится не меньше двух кадров: одиночные скачки сглаживаются.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..');
const RATE = 16000;
const MS = 40;
const LOW = 0.06, MID = 0.3, HIGH = 0.62;

/** Голос Мо: всё в assets/audio (озвучка занятий) и mo_* в assets/myhome/audio (звуки двора — не голос). */
export function voiceFiles(): string[] {
  const out: string[] = [];
  const lessons = join(ROOT, 'assets/audio');
  if (existsSync(lessons))
    for (const lang of readdirSync(lessons).filter((d) => statSync(join(lessons, d)).isDirectory()))
      for (const f of readdirSync(join(lessons, lang)).filter((n) => /\.(mp3|m4a)$/.test(n))) out.push(join(lessons, lang, f));
  const myhome = join(ROOT, 'assets/myhome/audio');
  for (const f of readdirSync(myhome).filter((n) => /^mo_.*\.(mp3|m4a)$/.test(n))) out.push(join(myhome, f));
  return out.sort();
}

export const trackPath = (audio: string) => audio.replace(/\.(mp3|m4a)$/, '.mouth.json');
export const sha1 = (file: string) => createHash('sha1').update(readFileSync(file)).digest('hex');

export function trackOf(samples: Float32Array | number[]): string {
  const step = (RATE * MS) / 1000;
  const n = Math.ceil(samples.length / step);
  const rms: number[] = [];
  for (let i = 0; i < n; i++) {
    let s = 0, c = 0;
    for (let j = i * step; j < Math.min(samples.length, (i + 1) * step); j++, c++) s += samples[j] * samples[j];
    rms.push(c ? Math.sqrt(s / c) : 0);
  }
  const sorted = [...rms].sort((a, b) => a - b);
  const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))] || 1;
  // полосы: 0 закрыт, 1 small, 'm' середина, 4 a
  const band: (number | 'm')[] = rms.map((r) => (r / p90 < LOW ? 0 : r / p90 < MID ? 1 : r / p90 < HIGH ? 'm' : 4));
  // одиночный кадр — к соседу (сначала к предыдущему), пока одиночных не останется
  for (let changed = band.length > 1; changed; ) {
    changed = false;
    for (let i = 0; i < band.length; i++) {
      const prev = band[i - 1], next = band[i + 1];
      if (band[i] !== prev && band[i] !== next) {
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

function decode(file: string): Float32Array {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

/** Посчитать и положить дорожку рядом с mp3. Возвращает дорожку (строка рта). */
export function writeMouthTrack(audio: string): string {
  const samples = decode(audio);
  const m = trackOf(samples);
  const track = { v: 1, ms: MS, dur: Math.round((samples.length / RATE) * 1000) / 1000, sha1: sha1(audio), m };
  writeFileSync(trackPath(audio), JSON.stringify(track) + '\n');
  return m;
}

/** Дорожки, которых нет или которые сделаны по другому mp3. */
export function staleTracks(): string[] {
  return voiceFiles().filter((f) => !existsSync(trackPath(f)) || JSON.parse(readFileSync(trackPath(f), 'utf8')).sha1 !== sha1(f));
}

function main() {
  if (process.argv.includes('--check')) {
    const bad = staleTracks();
    for (const f of bad) console.log('✗', relative(ROOT, trackPath(f)), existsSync(trackPath(f)) ? 'сделана по старому mp3' : 'нет');
    console.log(bad.length ? `дорожек не хватает или устарели: ${bad.length}` : 'все дорожки на месте');
    process.exit(bad.length ? 1 : 0);
  }
  const files = voiceFiles();
  for (const f of files) {
    const m = writeMouthTrack(f);
    const open = [...m].filter((c) => c !== '0').length;
    console.log('✓', relative(ROOT, trackPath(f)), `${m.length} кадров, рот открыт ${Math.round((open / m.length) * 100)} %`);
  }
  console.log(`готово: ${files.length}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();

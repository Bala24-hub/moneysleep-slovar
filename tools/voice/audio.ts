// Обработка звука через ffmpeg: обрезка тишины по краям, громкость, склейка прослушки.
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

async function ffmpeg(args: string[]): Promise<string> {
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostdin', '-y', ...args], { maxBuffer: 32 << 20 });
  return stderr;
}

/** Интегральная громкость (LUFS) по EBU R128. */
export async function loudness(file: string): Promise<number> {
  const err = await ffmpeg(['-i', file, '-af', 'ebur128', '-f', 'null', '-']);
  const m = [...err.matchAll(/^\s+I:\s+(-?[\d.]+) LUFS/gm)].pop();
  if (!m) throw new Error(`не удалось измерить громкость: ${file}`);
  return Number(m[1]);
}

export interface Shape {
  targetLufs: number;
  peakLimit: number;
  keepSilenceSec: number;
  silenceThresholdDb: number;
  /** Тишина в начале файла, с (если больше keepSilenceSec): первая реплика не теряет начало, пока iPhone включает звук. */
  leadSec?: number;
}

/**
 * raw (mp3 от API) → out (mp3 44.1 кГц, моно, 128 кбит/с):
 * тишина по краям обрезается до keepSilenceSec (в начале — до leadSec, если задано), громкость → targetLufs
 * (усиление + лимитер пиков).
 */
export async function shape(raw: string, out: string, o: Shape): Promise<number> {
  const dir = mkdtempSync(join(tmpdir(), 'ms-voice-'));
  try {
    const trimmed = join(dir, 'trim.wav');
    const sr = (keep: number) => `silenceremove=start_periods=1:start_threshold=${o.silenceThresholdDb}dB:start_silence=${keep}:detection=peak`;
    // с leadSec: тишина в начале срезается вся и ставится ровно leadSec — голос начинается в заданный момент
    const head = o.leadSec ? `${sr(0)},adelay=${Math.round(o.leadSec * 1000)}:all=1` : sr(o.keepSilenceSec);
    await ffmpeg(['-i', raw, '-af', `${head},areverse,${sr(o.keepSilenceSec)},areverse`, '-ar', '44100', '-ac', '1', trimmed]);
    let gain = o.targetLufs - (await loudness(trimmed));
    let got = NaN;
    for (let pass = 0; pass < 3; pass++) {
      await ffmpeg(['-i', trimmed, '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=${o.peakLimit}:attack=3:release=40:level=false`, '-ar', '44100', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '128k', out]);
      got = await loudness(out);
      if (Math.abs(got - o.targetLufs) <= 0.3) break;
      gain += o.targetLufs - got;
    }
    return got;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Прослушка: файлы подряд с паузой gapSec. */
export async function concatWithGaps(files: string[], out: string, gapSec: number): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'ms-preview-'));
  try {
    const gap = join(dir, 'gap.wav');
    await ffmpeg(['-f', 'lavfi', '-i', `anullsrc=r=44100:cl=mono`, '-t', String(gapSec), gap]);
    const parts: string[] = [];
    for (const [i, f] of files.entries()) {
      const w = join(dir, `${i}.wav`);
      await ffmpeg(['-i', f, '-ar', '44100', '-ac', '1', w]);
      parts.push(w, gap);
    }
    const list = join(dir, 'list.txt');
    writeFileSync(list, parts.map((p) => `file '${p}'`).join('\n'));
    await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c:a', 'libmp3lame', '-b:a', '128k', out]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}


export interface Pitch {
  file: string;
  /** Медиана основного тона, Гц (Praat To Pitch (ac), 75–500 Гц); NaN — голоса не найдено. */
  f0: number;
  /** От первого до последнего громкого кадра (−35 дБ от пика), с. */
  speech: number;
  /** Громкость первых и последних 20 мс относительно пика, дБ: громкий край — слово обрезано. */
  edges: [number, number];
}

/**
 * Высота голоса и длина речи через Praat (tools/voice/pitch.py, пакет praat-parselmouth).
 * Python берётся из VOICE_PYTHON (например, venv с parselmouth), иначе python3.
 */
export async function pitch(files: string[]): Promise<Pitch[]> {
  const py = process.env.VOICE_PYTHON || 'python3';
  try {
    const { stdout } = await run(py, ['-I', join(import.meta.dirname, 'pitch.py'), ...files], { maxBuffer: 64 << 20 });
    return (JSON.parse(stdout) as Pitch[]).map((p) => ({ ...p, f0: p.f0 ?? NaN }));
  } catch (e) {
    throw new Error(`замер высоты не запустился (${py} tools/voice/pitch.py): ${(e as Error).message.split('\n')[0]}\nНужен Python с пакетом praat-parselmouth: python3 -m venv .venv-voice && .venv-voice/bin/pip install praat-parselmouth, затем VOICE_PYTHON=.venv-voice/bin/python`);
  }
}

/** Звук моно с частотой sr, float. */
export async function decode(file: string, sr = 16000): Promise<Float32Array> {
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-ac', '1', '-ar', String(sr), '-f', 'f32le', '-'], {
    encoding: 'buffer',
    maxBuffer: 256 << 20,
  });
  const b = stdout as unknown as Buffer;
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

/** Кусок [from, to) секунд в wav 44,1 кГц моно (без пережатия mp3 до обработки). */
export async function cut(src: string, from: number, to: number, out: string): Promise<void> {
  await ffmpeg(['-i', src, '-ss', from.toFixed(3), '-to', to.toFixed(3), '-ar', '44100', '-ac', '1', out]);
}

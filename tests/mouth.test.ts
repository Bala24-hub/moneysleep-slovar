// Рот Мо: дорожки рта рядом с каждым голосом Мо, позы по ступням, накладка рта внутри картинки.
import { existsSync, readFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { staleTracks, trackOf, trackPath, voiceFiles } from '../scripts/mouth-tracks.ts';
import { CHAPTER1, HOUSE_PARTS, LINES, YARD, coinLine, gestureOf } from '../src/meta/myhome.ts';
import { POSE, feetOf, mouthFrame, placeByFeet, poseOfSrc, type PoseId } from '../src/ui/mo-figure.ts';
import { mouthAt, type MouthTrack } from '../src/ui/mo-talk.ts';

const ROOT = join(import.meta.dirname, '..');
const files = voiceFiles();
const voices = files.map((f) => basename(f));
const track = (f: string) => JSON.parse(readFileSync(trackPath(f), 'utf8')) as MouthTrack;
const runs = (m: string) => m.match(/(.)\1*/g) ?? [];

describe('дорожки рта', () => {
  it('у каждого голоса Мо (двор, карта, занятия) есть дорожка, сделанная по этому же mp3', () => {
    expect(voices.length).toBeGreaterThan(50);
    expect(files.some((f) => f.includes('/assets/audio/')), 'голос занятий').toBe(true);
    expect(voices.some((f) => f.startsWith('sfx_')), 'звуки двора — не голос').toBe(false);
    expect(staleTracks().map((f) => relative(ROOT, f)), 'пересчитать: npm run mouth').toEqual([]);
  });

  it('реплики двора и карты — все с голосом и дорожкой', () => {
    const lines = [LINES.hello, LINES.wellDone, LINES.notYet(3), ...YARD.map((id) => LINES.my(id)), ...YARD.map((id) => LINES.bought(id))];
    for (const l of lines) {
      expect(voices, l.text).toContain(l.audio.split('/').pop()!);
    }
    expect(voices).toContain(CHAPTER1.pointAudio.split('/').pop());
  });

  it('формат: кадры 40 мс по всей длине, рты 0–4, каждый держится не меньше двух кадров', () => {
    for (const f of files) {
      const t = track(f);
      expect([t.v, t.ms], f).toEqual([1, 40]);
      expect(t.m, f).toMatch(/^[0-4]+$/);
      expect(Math.abs(t.m.length - Math.ceil((t.dur * 1000) / t.ms)), f).toBeLessThanOrEqual(1);
      expect(runs(t.m).filter((r) => r.length < 2), f).toEqual([]);
      expect(t.m, `${f}: рот ни разу не открылся`).toMatch(/[1-4]/);
    }
  });

  it('сглаживание: одиночный кадр уходит к соседу, середина — medium и o по очереди', () => {
    const fr = (lvl: number) => Array.from({ length: 640 }, (_, i) => (i % 2 ? lvl : -lvl));
    const sig = (lv: number[]) => lv.flatMap(fr);
    // громкость по кадрам: 100 % = 90-й перцентиль; 0.45 — середина, 1 — широкий рот
    expect(trackOf(sig([0, 0, 1, 1, 1, 1, 1, 1, 1, 1]))).toBe('0044444444');
    expect(trackOf(sig([0, 0, 0.45, 0.45, 0, 0, 0.45, 0.45, 1, 1]))).toBe('0022003344');
    expect(trackOf(sig([0, 0, 1, 0, 0, 1, 1, 1, 1, 1]))).toBe('0000044444');
  });

  it('рот по времени', () => {
    const t: MouthTrack = { v: 1, ms: 40, dur: 0.2, sha1: '', m: '00144' };
    expect([mouthAt(t, -0.01), mouthAt(t, 0), mouthAt(t, 0.085), mouthAt(t, 0.199), mouthAt(t, 0.2), mouthAt(t, 5)]).toEqual([0, 0, 1, 4, 0, 0]);
  });
});

describe('позы Мо', () => {
  it('ступни и рост внутри картинки, картинки на месте', () => {
    for (const [id, d] of Object.entries(POSE)) {
      expect(existsSync(join(ROOT, d.src)), id).toBe(true);
      expect(d.feet[0] > 0 && d.feet[0] < d.w && d.feet[1] > d.h * 0.95 && d.feet[1] <= d.h, id).toBe(true);
      expect(d.height > d.h * 0.9 && d.height <= d.h, id).toBe(true);
    }
  });

  it('рты: у стоящего Мо и у поз занятий, накладка внутри картинки, на лице', () => {
    const want: Partial<Record<PoseId, string[]>> = {
      stand: ['small', 'medium', 'o', 'a'], think: ['small', 'medium', 'o'], oops: ['small', 'medium', 'o', 'a'],
      thanks: ['small', 'medium', 'o'], coin: ['small', 'medium', 'o', 'a'],
    };
    for (const [id, frames] of Object.entries(want)) {
      const d = POSE[id as PoseId];
      const m = d.mouth!;
      expect(m.frames, id).toEqual(frames);
      expect(existsSync(join(ROOT, m.src)), id).toBe(true);
      expect(m.x >= 0 && m.y >= 0 && m.x + m.w <= d.w && m.y + m.h <= d.h, id).toBe(true);
      expect(m.y / d.h, id).toBeGreaterThan(0.38);
      expect((m.y + m.h) / d.h, id).toBeLessThan(0.66);
    }
    expect(POSE.wave.mouth).toBeUndefined();
  });

  it('рот → кадр: нет широкого — medium; 0 — свой рот позы', () => {
    const think = POSE.think.mouth!.frames, oops = POSE.oops.mouth!.frames;
    expect([0, 1, 2, 3, 4].map((k) => mouthFrame(think, k))).toEqual([-1, 0, 1, 2, 1]);
    expect([0, 1, 2, 3, 4].map((k) => mouthFrame(oops, k))).toEqual([-1, 0, 1, 2, 3]);
  });

  it('стоящий Мо встаёт на ступни позы в покое и того же роста', () => {
    for (const id of ['wave', 'happy'] as PoseId[]) {
      const rest = { left: 140, top: 370, width: 62 };
      const f = feetOf(POSE[id], rest);
      const b = placeByFeet(POSE.stand, f.x, f.y, f.body);
      const s = feetOf(POSE.stand, b);
      expect(s.x).toBeCloseTo(f.x, 6);
      expect(s.y).toBeCloseTo(f.y, 6);
      expect(s.body).toBeCloseTo(f.body, 6);
    }
  });

  it('поза по картинке', () => {
    expect(poseOfSrc('/assets/myhome/mo_wave.webp')).toBe('wave');
    expect(poseOfSrc('assets/myhome/mo_happy.webp?x')).toBe('happy');
    expect(poseOfSrc('assets/myhome/mo_sit.webp')).toBe(null);
  });
});

describe('жесты Мо во дворе и на карте', () => {
  it('приветствие и похвала — up, «My X.» по тапу — point, монета и покупка — open, остальное без жеста', () => {
    expect([LINES.hello, LINES.wellDone, LINES.halfway].map((l) => gestureOf(l))).toEqual(['up', 'up', 'up']);
    expect([...YARD, ...HOUSE_PARTS].map((id) => gestureOf(LINES.my(id))).every((g) => g === 'point')).toBe(true);
    expect(gestureOf(LINES.house)).toBe('point');
    expect([...YARD, ...HOUSE_PARTS].map((id) => gestureOf(LINES.bought(id), true)).every((g) => g === 'open')).toBe(true);
    expect(gestureOf(LINES.bought('car'))).toBe('open');
    expect(gestureOf(LINES.oneMoreCoin)).toBe('open');
    expect(gestureOf(coinLine(1, 2))).toBe('open');
    expect([LINES.notYet(3), LINES.choose('puppy'), LINES.oneMoreToGo].map((l) => gestureOf(l))).toEqual([null, null, null]);
  });

  it('жесты — позы стоящего Мо: тот же рост, рот на том же месте лица, кадры small, medium, o, a', () => {
    const st = POSE.stand;
    for (const id of ['gest_up', 'gest_point', 'gest_open'] as PoseId[]) {
      const d = POSE[id];
      expect(existsSync(join(ROOT, d.src)), id).toBe(true);
      expect(d.h, id).toBe(st.h);
      expect(Math.abs(d.height - st.height), id).toBeLessThanOrEqual(1);
      // рот относительно ступней — как у стоящего Мо (жест меняет только руки)
      const m = d.mouth!;
      expect(m.frames, id).toEqual(st.mouth!.frames);
      expect(Math.abs(m.x - d.feet[0] - (st.mouth!.x - st.feet[0])), id).toBeLessThanOrEqual(1.5);
      expect(Math.abs(m.y - st.mouth!.y), id).toBeLessThanOrEqual(1);
    }
  });
});

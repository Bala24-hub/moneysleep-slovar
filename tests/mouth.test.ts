// Рот Мо: дорожки рта рядом с каждым голосом Мо, позы по ступням, накладка рта внутри картинки.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHAPTER1, LINES, YARD } from '../src/meta/myhome.ts';
import { POSE, feetOf, placeByFeet, poseOfSrc, type PoseId } from '../src/ui/mo-figure.ts';
import { mouthAt, trackUrl, type MouthTrack } from '../src/ui/mo-talk.ts';

const ROOT = join(import.meta.dirname, '..');
const AUDIO = join(ROOT, 'assets/myhome/audio');
const voices = readdirSync(AUDIO).filter((f) => /^mo_.*\.mp3$/.test(f)).sort();
const track = (mp3: string) => JSON.parse(readFileSync(join(AUDIO, trackUrl(mp3)), 'utf8')) as MouthTrack;
const runs = (m: string) => m.match(/(.)\1*/g) ?? [];

describe('дорожки рта', () => {
  it('у каждого голоса Мо есть дорожка, сделанная по этому же mp3', () => {
    expect(voices.length).toBeGreaterThan(40);
    const missing = voices.filter((f) => !existsSync(join(AUDIO, trackUrl(f))));
    expect(missing).toEqual([]);
    const stale = voices.filter((f) => track(f).sha1 !== createHash('sha1').update(readFileSync(join(AUDIO, f))).digest('hex'));
    expect(stale, 'пересчитать: node scripts/mouth-tracks.mjs').toEqual([]);
  });

  it('реплики двора и карты — все с голосом и дорожкой', () => {
    const lines = [LINES.hello, LINES.wellDone, LINES.notYet(3), ...YARD.map((id) => LINES.my(id)), ...YARD.map((id) => LINES.bought(id))];
    for (const l of lines) {
      const f = l.audio.split('/').pop()!;
      expect(voices, l.text).toContain(f);
    }
    expect(voices).toContain(CHAPTER1.pointAudio.split('/').pop());
  });

  it('формат: кадры 40 мс по всей длине, рты 0–4, каждый держится не меньше двух кадров', () => {
    for (const f of voices) {
      const t = track(f);
      expect([t.v, t.ms], f).toEqual([1, 40]);
      expect(t.m, f).toMatch(/^[0-4]+$/);
      expect(Math.abs(t.m.length - Math.ceil((t.dur * 1000) / t.ms)), f).toBeLessThanOrEqual(1);
      expect(runs(t.m).filter((r) => r.length < 2), f).toEqual([]);
      expect(t.m, `${f}: рот ни разу не открылся`).toMatch(/[1-4]/);
    }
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

  it('рот стоящего Мо: накладка внутри картинки, кадры small, medium, o, a', () => {
    const m = POSE.stand.mouth!;
    expect(m.frames).toEqual(['small', 'medium', 'o', 'a']);
    expect(existsSync(join(ROOT, m.src))).toBe(true);
    expect(m.x >= 0 && m.y >= 0 && m.x + m.w <= POSE.stand.w && m.y + m.h <= POSE.stand.h).toBe(true);
    // рот — в середине лица: по высоте между 40 и 55 % роста
    expect(m.y / POSE.stand.h).toBeGreaterThan(0.4);
    expect((m.y + m.h) / POSE.stand.h).toBeLessThan(0.6);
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

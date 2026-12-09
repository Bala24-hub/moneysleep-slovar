import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../content/packs/en-US/pack.json';
import scene from '../content/start/scene.json';
import type { Pack } from '../src/content/types.ts';
import type { StartSceneDef } from '../src/ui/start-scene.ts';

const ROOT = join(import.meta.dirname, '..');
const S = scene as unknown as StartSceneDef;
const P = en as unknown as Pack;

describe('первый экран: поляна (Доп-3)', () => {
  it('пять зверей и Мо в слоях; порядок снизу вверх как в пробе', () => {
    expect(S.layers).toEqual(['bird', 'frog', 'rabbit', 'mo', 'hedgehog', 'butterfly']);
    expect(Object.keys(S.animals).sort()).toEqual(['bird', 'butterfly', 'frog', 'hedgehog', 'rabbit']);
    expect(S.mo).toEqual({ feet: [0.737, 0.983], height: 0.755, shadow: 0.32 });
  });
  it('картинки на месте, места и размеры — доли карточки', () => {
    expect(existsSync(join(ROOT, S.background))).toBe(true);
    for (const a of Object.values(S.animals)) {
      expect(existsSync(join(ROOT, a.img)), a.img).toBe(true);
      for (const v of [a.x, a.bottom, a.h]) expect(v > 0 && v <= 1).toBe(true);
      expect(a.jump >= 0.07 && a.jump <= 0.1).toBe(true);
    }
  });
  it('слова и подписи — в пакете en-US; запись голосом Мо и дорожка рта на месте', () => {
    for (const [id, a] of Object.entries(S.animals)) {
      const l = P.start?.[a.word];
      expect(l, a.word).toBeDefined();
      expect(l!.text).toBe(`A ${id}!`);
      expect(l!.label).toBe(`a ${id}`);
      const f = join(ROOT, P.audioDir, l!.audio);
      expect(existsSync(f)).toBe(true);
      expect(existsSync(f.replace(/\.mp3$/, '.mouth.json'))).toBe(true);
    }
    expect(P.startHello).toBe("Hello! I'm Mo.");
  });
});

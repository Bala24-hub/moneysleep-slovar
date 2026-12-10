import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../content/packs/en-US/pack.json';
import scene from '../content/start/scene.json';
import land from '../content/start/scene-land.json';
import type { Pack } from '../src/content/types.ts';
import { t } from '../src/i18n.ts';
import { POSE } from '../src/ui/mo-figure.ts';
import type { StartSceneDef } from '../src/ui/start-scene.ts';

const ROOT = join(import.meta.dirname, '..');
const S = scene as unknown as StartSceneDef;
const L = land as unknown as StartSceneDef;
const P = en as unknown as Pack;
const ANIMALS = ['bird', 'butterfly', 'frog', 'hedgehog', 'rabbit'];

/** Слово и подпись в пакете en-US, запись голосом Мо и дорожка рта на месте. */
function voiced(word: string, text: string, label: string) {
  const l = P.start?.[word];
  expect(l, word).toBeDefined();
  expect(l!.text).toBe(text);
  expect(l!.label).toBe(label);
  const f = join(ROOT, P.audioDir, l!.audio);
  expect(existsSync(f), f).toBe(true);
  expect(existsSync(f.replace(/\.mp3$/, '.mouth.json')), f).toBe(true);
}

describe('первый экран телефона (Доп-12)', () => {
  it('поляна на весь экран: пять зверей, солнце, два облака, дерево и Мо в слоях', () => {
    expect(S.screen).toEqual({ canvas: [393, 852], top: 56, bottom: 830 });
    expect(Object.keys(S.items).sort()).toEqual([...ANIMALS, 'cloud', 'cloud2', 'sun', 'tree'].sort());
    expect([...S.layers].sort()).toEqual([...Object.keys(S.items), 'mo'].sort());
    // ёж и Мо сверху (как в макете), небо внизу
    expect(S.layers.slice(-2)).toEqual(['mo', 'hedgehog']);
    expect(S.layers.slice(0, 3)).toEqual(['sun', 'cloud', 'cloud2']);
  });
  it('картинки на месте, места и размеры — доли макета; небо держится верха', () => {
    expect(existsSync(join(ROOT, S.background))).toBe(true);
    for (const [id, a] of Object.entries(S.items)) {
      expect(existsSync(join(ROOT, a.img)), a.img).toBe(true);
      for (const v of [a.x, a.bottom, a.h]) expect(v > 0 && v <= 1, id).toBe(true);
      expect(a.anchor === 'top', id).toBe(['sun', 'cloud', 'cloud2'].includes(id));
    }
  });
  it('Мо — поза front: смотрит на ребёнка, рот есть; не закрывает зверей', () => {
    expect(S.mo.poses).toEqual(['front']);
    expect(POSE.front.mouth?.frames).toEqual(['small', 'medium', 'o', 'a']);
    expect(existsSync(join(ROOT, POSE.front.src))).toBe(true);
    // Мо правее всех зверей (в макете звери слева, Мо показывает на них)
    const moLeft = S.mo.feet[0] - (S.mo.height * 852 * 0.45) / 393;
    for (const id of ANIMALS) expect(S.items[id].x, id).toBeLessThan(moLeft);
  });
  it('слова: звери как раньше, солнце, облако и дерево — новые; оба облака — «a cloud»', () => {
    for (const id of ANIMALS) {
      expect(S.items[id].word).toBe(`start.${id}`);
      voiced(`start.${id}`, `A ${id}!`, `a ${id}`);
    }
    voiced('start.sun', 'The sun!', 'the sun');
    voiced('start.cloud', 'A cloud!', 'a cloud');
    voiced('start.tree', 'A tree!', 'a tree');
    expect(S.items.cloud.word).toBe('start.cloud');
    expect(S.items.cloud2.word).toBe('start.cloud');
  });
  it('приветствие голосом Мо, облачко над ним', () => {
    expect(P.startGreet?.text).toBe("Hello! I'm Mo. Tap an animal or an object!");
    const f = join(ROOT, P.audioDir, P.startGreet!.audio);
    expect(existsSync(f)).toBe(true);
    expect(existsSync(f.replace(/\.mp3$/, '.mouth.json'))).toBe(true);
    expect(S.hello!.bottom).toBeLessThan(S.mo.feet[1] - S.mo.height);
  });
  it('плитки — цифры 1 и 2; подпись «Для всей семьи»', () => {
    for (const f of ['tile_one', 'tile_two', 'tile_dictionary']) expect(existsSync(join(ROOT, `assets/home/${f}.webp`)), f).toBe(true);
    expect(t('first.sub')).toBe('Для всей семьи');
  });
});

describe('iPad в ландшафте: прежняя карточка-поляна (Доп-3)', () => {
  it('пять зверей и Мо в слоях; порядок снизу вверх как в пробе', () => {
    expect(L.screen).toBeUndefined();
    expect(L.layers).toEqual(['bird', 'frog', 'rabbit', 'mo', 'hedgehog', 'butterfly']);
    expect(Object.keys(L.items).sort()).toEqual(ANIMALS);
    expect(L.mo).toEqual({ feet: [0.737, 0.983], height: 0.755, shadow: 0.32 });
  });
  it('картинки на месте, места и размеры — доли карточки', () => {
    expect(existsSync(join(ROOT, L.background))).toBe(true);
    for (const a of Object.values(L.items)) {
      expect(existsSync(join(ROOT, a.img)), a.img).toBe(true);
      for (const v of [a.x, a.bottom, a.h]) expect(v > 0 && v <= 1).toBe(true);
      expect(a.jump >= 0.07 && a.jump <= 0.1).toBe(true);
    }
    expect(P.startHello).toBe("Hello! I'm Mo.");
  });
});

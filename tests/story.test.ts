import { describe, expect, it } from 'vitest';
import catalog from '../content/stories/catalog.json';
import storm from '../content/stories/en-US/mo-and-the-storm.json';
import {
  START, WORD, alignTr, lineText, linesOf, lookup, nextPos, pictureUrl, prepare, prevPos, sentencesEn, sentencesTr, validPos,
  type StoryCatalog, type StoryFile,
} from '../src/stories/story.ts';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const F = storm as unknown as StoryFile;
const C = catalog as StoryCatalog;
const ROOT = join(import.meta.dirname, '..');

describe('данные сказок', () => {
  it('каталог: у каждой сказки есть текст и все картинки', () => {
    for (const m of C.stories) {
      expect(existsSync(join(ROOT, `content/stories/${m.lang}/${m.id}.json`))).toBe(true);
      for (let p = 1; p <= m.pictures; p++) expect(existsSync(join(ROOT, pictureUrl(m, p))), pictureUrl(m, p)).toBe(true);
    }
  });
  it('оба уровня: картинки 1…13 по порядку, все использованы; у каждой реплики есть перевод', () => {
    for (const level of [1, 2] as const) {
      const ls = linesOf(F, level);
      const ps = ls.map((l) => l.p);
      expect(ps).toEqual([...ps].sort((a, b) => a - b));
      expect(new Set(ps)).toEqual(new Set(Array.from({ length: 13 }, (_, i) => i + 1)));
      for (const l of ls) expect(typeof l.ru === 'string' && l.ru.length > 0).toBe(true);
    }
    expect(F.l1).toHaveLength(19);
    expect(F.l2).toHaveLength(28);
  });
  it('словарь покрывает все слова обоих уровней', () => {
    for (const level of [1, 2] as const)
      for (const l of linesOf(F, level)) for (const w of lineText(l).match(WORD) ?? []) expect(lookup(F.dict, w), w).not.toBeNull();
  });
});

describe('текст реплики', () => {
  it('реплика с пропуском показывается целиком, без «…»', () => {
    const l = F.l1[5];
    expect(l.en).toContain('…');
    expect(lineText(l)).toBe('Mo stops. “I can help,” he says. Now Mo and the beaver are building the dam again. They are using sticks, bark and mud.');
    expect(lineText(F.l1[7])).toBe('Then Mo sees an owl. She is sitting in the rain. Her feathers are wet, so she cannot fly.');
    expect(lineText(F.l1[9])).toBe('Mo is taking the owl to her nest up in a tree, so that she can get dry.');
    for (const level of [1, 2] as const) for (const l of linesOf(F, level)) expect(lineText(l)).not.toContain('…');
  });
  it('предложения: прямая речь и «Mo said» не режутся посередине', () => {
    expect(sentencesEn(lineText(F.l1[0]))).toEqual(['Mo is walking in the forest.', 'The sun is peeking through the trees.', 'He has berries and nuts in his bag.']);
    expect(sentencesEn('“Ouch, mind those claws!” Mo said. “Sorry!” she replied.')).toEqual(['“Ouch, mind those claws!” Mo said.', '“Sorry!” she replied.']);
    expect(sentencesEn('Mo stops. “I can help,” he says.')).toEqual(['Mo stops.', '“I can help,” he says.']);
  });
  it('перевод: перед тире не режем', () => {
    expect(sentencesTr('«Мой поезд! — воскликнул он. — Я опоздал!» Мо бежит.')).toEqual(['«Мой поезд! — воскликнул он. — Я опоздал!»', 'Мо бежит.']);
  });
});

describe('перевод под предложением', () => {
  it('поровну — один к одному', () => {
    expect(alignTr(['A.', 'B.'], ['А.', 'Б.'])).toEqual(['А.', 'Б.']);
  });
  it('l1 №11: два английских предложения слиты в одно русское — под обоими одна строка', () => {
    const l = prepare(F.l1, 'ru')[10];
    expect(l.sentences).toHaveLength(4);
    expect(l.tr[0]).toBe('Теперь дождь стал слабее, и перья совы высохли.');
    expect(l.tr[2]).toBe(l.tr[3]);
    expect(l.tr[2]).toContain('Мой поезд!');
  });
  it('l2: у каждого предложения есть перевод, ни одно русское предложение не потеряно', () => {
    for (const [i, l] of prepare(F.l2, 'ru').entries()) {
      expect(l.tr.every(Boolean), `l2 №${i + 1}`).toBe(true);
      expect([...new Set(l.tr)].join(' ')).toBe(sentencesTr(F.l2[i].ru as string).join(' '));
    }
  });
  it('нет перевода — пустые строки', () => {
    expect(alignTr(['A.', 'B.'], [])).toEqual(['', '']);
  });
});

describe('листание', () => {
  const L = prepare(F.l1, 'ru');
  it('вперёд по предложениям, через реплики, в конце null', () => {
    expect(nextPos(L, START)).toEqual({ r: 0, s: 1 });
    expect(nextPos(L, { r: 0, s: 2 })).toEqual({ r: 1, s: 0 });
    const last = { r: L.length - 1, s: L[L.length - 1].sentences.length - 1 };
    expect(nextPos(L, last)).toBeNull();
    let p: typeof START | null = START;
    let n = 0;
    while (p) {
      n++;
      p = nextPos(L, p);
    }
    expect(n).toBe(L.reduce((a, l) => a + l.sentences.length, 0));
  });
  it('назад: на прошлую реплику — на её последнее предложение; в начале null', () => {
    expect(prevPos(L, START)).toBeNull();
    expect(prevPos(L, { r: 1, s: 0 })).toEqual({ r: 0, s: 2 });
  });
  it('сохранённое место проверяется: чужое или битое — начало', () => {
    expect(validPos(L, { r: 3, s: 1 })).toEqual({ r: 3, s: 1 });
    expect(validPos(L, { r: 99, s: 0 })).toEqual(START);
    expect(validPos(L, { r: 0, s: 9 })).toEqual(START);
    expect(validPos(L, null)).toEqual(START);
  });
});

describe('словарь', () => {
  it('регистр, апостроф ’ и притяжательное ’s', () => {
    expect(lookup(F.dict, 'Peeking')?.[1]).toBeTruthy();
    expect(lookup(F.dict, 'beaver’s')).not.toBeNull();
    expect(lookup(F.dict, 'zzzz')).toBeNull();
  });
});

import voice from '../content/stories/en-US/mo-and-the-storm.voice.json';
import { firstWordOf, narration, narrationUrl, sentenceOfWord, wordAt, wordCounts, type StoryVoice } from '../src/stories/story.ts';

describe('рассказчик l1', () => {
  const V = voice as unknown as StoryVoice;
  const M = C.stories[0];
  it('у каждой реплики l1 есть запись по нынешнему тексту и тайминг каждого слова', () => {
    F.l1.forEach((l, r) => {
      const e = narration(V, 1, r, lineText(l));
      expect(e, `l1 №${r + 1}`).not.toBeNull();
      expect(e!.wt).toHaveLength((lineText(l).match(WORD) ?? []).length);
      expect(existsSync(join(ROOT, narrationUrl(M, 1, r)))).toBe(true);
    });
  });
  it('l2 не озвучен (текст не подтверждён)', () => {
    expect(narration(V, 2, 0, lineText(F.l2[0]))).toBeNull();
  });
  it('поменялся текст — запись не считается', () => {
    expect(narration(V, 1, 0, 'Another text.')).toBeNull();
  });
  it('слово по времени и предложение по слову', () => {
    const wt: [number, number][] = [[0.1, 0.3], [0.35, 0.6], [0.7, 0.9]];
    expect(wordAt(wt, 0)).toBe(-1);
    expect(wordAt(wt, 0.08)).toBe(0);
    expect(wordAt(wt, 0.65)).toBe(1);
    expect(wordAt(wt, 5)).toBe(2);
    const counts = wordCounts(['Mo stops.', '“I can help,” he says.']);
    expect(counts).toEqual([2, 5]);
    expect(sentenceOfWord(counts, 1)).toBe(0);
    expect(sentenceOfWord(counts, 2)).toBe(1);
    expect(firstWordOf(counts, 1)).toBe(2);
  });
});

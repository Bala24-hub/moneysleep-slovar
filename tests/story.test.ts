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
      expect(e!.line.wt).toHaveLength((lineText(l).match(WORD) ?? []).length);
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

import shotsJson from '../content/stories/en-US/mo-and-the-storm.shots.json';
import { AUTHOR_TAG, frameOf, frameRect, glueAuthorTags, type StoryShots } from '../src/stories/story.ts';

describe('кадры и биты (Дополнение 2)', () => {
  const S = shotsJson as unknown as StoryShots;
  it('биты сходятся с текстом: l1 48, l2 73 (после склейки слов автора — 72); предложения экрана = биты, у каждого свой кадр', () => {
    const l1 = prepare(F.l1, 'ru', S, 1), l2 = prepare(F.l2, 'ru', S, 2);
    expect(l1.reduce((n, l) => n + l.sentences.length, 0)).toBe(48);
    expect(S.levels.l2!.reduce((n, r) => n + r.beats.length, 0)).toBe(73);
    expect(l2.reduce((n, l) => n + l.sentences.length, 0)).toBe(72);
    for (const [lv, ls] of [['l1', l1], ['l2', l2]] as const)
      ls.forEach((l, r) => {
        expect(l.sentences).toEqual(glueAuthorTags(S.levels[lv]![r].beats.map((b) => b.text), S.levels[lv]![r].beats.map((b) => b.shot)).sentences);
        for (const name of l.shots) expect(S.frames[String(l.p)][name], `${lv} №${r + 1} ${name}`).toBeDefined();
        expect(l.tr.every(Boolean)).toBe(true);
      });
  });
  it('реплика автора склеена с цитатой в один бит', () => {
    const l = prepare(F.l1, 'ru', S, 1)[10];
    expect(l.sentences).toContain('“My train!” says Mo.');
  });
  it('номер первого слова бита по таймингам (WORD) совпадает с началом бита на l1', () => {
    prepare(F.l1, 'ru', S, 1).forEach((l, r) => {
      const counts = wordCounts(l.sentences);
      S.levels.l1![r].beats.forEach((b, i) => expect(firstWordOf(counts, i)).toBe(b.firstWord));
    });
  });
  it('нет разметки — своя разбивка и общий план', () => {
    const l = prepare(F.l1, 'ru', null, 1)[0];
    expect(l.shots).toEqual(['wide', 'wide', 'wide']);
    expect(frameOf(null, 1, 'x')).toEqual([0.5, 0.5, 1]);
  });
  it('кадр заполняет рамку: общий план — во всю ширину, лишнее сверху и снизу обрезается', () => {
    const f = frameRect([0.5, 0.5, 1], 800, 1200, 361 / 470);
    expect(f.w).toBe(800);
    expect(f.h).toBeCloseTo(800 / (361 / 470));
    expect(f.y).toBeCloseTo((1200 - f.h) / 2);
  });
  it('рамка шире разметки (0,8): высота кадра не меньше размеченной, кадр шире — объект не режется сверху и снизу', () => {
    const f = frameRect([0.5, 0.5, 0.4], 800, 1200, 1.5);
    expect(f.h).toBeCloseTo((0.4 * 800) / 0.8);
    expect(f.w).toBeCloseTo(f.h * 1.5);
    const wide = frameRect([0.5, 0.5, 1], 800, 1200, 1.5);
    expect(wide.w).toBe(800);
    expect(wide.h).toBeCloseTo(800 / 1.5);
  });
  it('кадр у края прижимается внутрь; не помещается по высоте — уже', () => {
    const edge = frameRect([0.05, 0.98, 0.4], 800, 1200, 0.75);
    expect(edge.x).toBe(0);
    expect(edge.y + edge.h).toBeCloseTo(1200);
    const tall = frameRect([0.5, 0.5, 1], 800, 1200, 0.5);
    expect(tall.h).toBe(1200);
    expect(tall.w).toBe(600);
  });
});

describe('рассказчик 0,85 (Дополнение 2)', () => {
  const V = voice as unknown as StoryVoice;
  it('по умолчанию 0,85: замедленные копии есть, тайминги и длительности × 1/0,85, оригиналы 1,0 на месте', () => {
    expect(V.rate).toBe('0.85');
    F.l1.forEach((l, r) => {
      const slow = narration(V, 1, r, lineText(l))!, orig = narration(V, 1, r, lineText(l), '1')!;
      expect(slow.rate).toBe('0.85');
      expect(orig.rate).toBe('1');
      expect(existsSync(join(ROOT, narrationUrl(M0, 1, r, '0.85')))).toBe(true);
      expect(existsSync(join(ROOT, narrationUrl(M0, 1, r)))).toBe(true);
      expect(slow.line.dur).toBeCloseTo(orig.line.dur / 0.85, 1);
      slow.line.wt.forEach(([a], i) => expect(a).toBeCloseTo(orig.line.wt[i][0] / 0.85, 1));
    });
  });
  it('нет замедленной копии реплики — звучит оригинал', () => {
    const v = { ...V, rates: { '0.85': { l1: {} } } } as StoryVoice;
    expect(narration(v, 1, 0, lineText(F.l1[0]))?.rate).toBe('1');
  });
});
const M0 = C.stories[0];

describe('слова автора после прямой речи (Доп-5)', () => {
  const S = shotsJson as unknown as StoryShots;
  it('правило: подлежащее + глагол речи (+ наречие), с большой или маленькой буквы', () => {
    for (const t of ['Mo said.', 'she shouted loudly.', 'the beaver cried.', 'said the owl.', 'Says Mo.', 'he whispered.'])
      expect(AUTHOR_TAG.test(t), t).toBe(true);
    for (const t of ['Mo scrambled onto his back.', 'Mo said, and then he ran.', '“It is warm in here,” says the owl.', 'The owl nestled inside.'])
      expect(AUTHOR_TAG.test(t), t).toBe(false);
  });
  it('l2 №14: «“Ouch, mind those claws!” Mo said.» — один кусок, один кадр (кадр цитаты), один перевод', () => {
    const l = prepare(F.l2, 'ru', S, 2)[13];
    expect(l.sentences[1]).toBe('“Ouch, mind those claws!” Mo said.');
    expect(l.sentences).toHaveLength(3);
    expect(l.shots[1]).toBe(S.levels.l2![13].beats[1].shot);
    expect(l.tr[1]).toBe('«Ай, осторожнее с когтями!» — сказал Мо.');
    expect(new Set(l.tr).size).toBe(3);
  });
  it('оба уровня целиком: после цитаты нигде не остаётся отдельного куска со словами автора', () => {
    for (const lv of [1, 2] as const)
      for (const l of prepare(linesOf(F, lv), 'ru', S, lv))
        l.sentences.forEach((s, i) => {
          if (i > 0 && /[”"’»]\s*$/.test(l.sentences[i - 1])) expect(AUTHOR_TAG.test(s), s).toBe(false);
        });
  });
  it('склейка не трогает тайминги: номера слов сквозные по реплике, начало склеенного куска = начало цитаты', () => {
    const l = prepare(F.l2, 'ru', S, 2)[13];
    const counts = wordCounts(l.sentences);
    expect(firstWordOf(counts, 1)).toBe(S.levels.l2![13].beats[1].firstWord);
    expect(counts.reduce((a, b) => a + b, 0)).toBe((lineText(F.l2[13]).match(WORD) ?? []).length);
  });
});

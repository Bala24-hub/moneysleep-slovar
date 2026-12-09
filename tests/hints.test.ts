import { describe, expect, it } from 'vitest';
import file from '../content/hints.json';
import { HINT_KEYS, planHint, type HintsFile } from '../src/content/hints.ts';
import { parentKeys, t } from '../src/i18n.ts';

const F = file as unknown as HintsFile;
const rec = (audio: string | null) => ({ text: 'x', audio });
const withAudio = (en: string | null, ru: string | null): HintsFile => ({ parentPlays: 3, hints: { 'hint.story': { 'en-US': rec(en), ru: rec(ru) } } });

describe('подсказки', () => {
  it('у каждого экрана есть тексты и записи: EN — Мо (Dan), RU — голос родителя', () => {
    for (const k of HINT_KEYS) {
      expect(F.hints[k]['en-US'].text).toBeTruthy();
      expect(F.hints[k].ru.text).toBeTruthy();
      expect(F.hints[k]['en-US'].audio).toBe(`assets/audio/en-US/${k}.mp3`);
      expect(F.hints[k].ru.audio).toBe(`assets/parent/ru/${k}.mp3`);
    }
    expect(F.parentPlays).toBe(3);
  });
  it('без записей — тишина (ни пауз, ни счёта)', () => {
    expect(planHint(withAudio(null, null), 'hint.story', 'en-US', 'ru', 0)).toEqual({ segs: [], parent: false });
    // сейчас: первые три захода — Мо, сразу за ним русская запись; с четвёртого — только Мо
    expect(planHint(F, 'hint.story', 'en-US', 'ru', 0)).toMatchObject({ parent: true, segs: [{ text: 'Listen to the story. Tap a word to hear it.' }, { text: 'Слушай сказку. Нажми на слово, и услышишь перевод.' }] });
    expect(planHint(F, 'hint.story', 'en-US', 'ru', 3).segs.map((s) => s.text)).toEqual(['Listen to the story. Tap a word to hear it.']);
  });
  it('сначала Мо по-английски, потом русский голос — первые 3 захода, дальше только английский', () => {
    const f = withAudio('a/en.mp3', 'a/ru.mp3');
    const first = planHint(f, 'hint.story', 'en-US', 'ru', 0);
    expect(first.segs.map((s) => s.url?.split('/').pop())).toEqual(['en.mp3', 'ru.mp3']);
    expect(first.parent).toBe(true);
    expect(planHint(f, 'hint.story', 'en-US', 'ru', 2).parent).toBe(true);
    const fourth = planHint(f, 'hint.story', 'en-US', 'ru', 3);
    expect(fourth.segs.map((s) => s.url?.split('/').pop())).toEqual(['en.mp3']);
    expect(fourth.parent).toBe(false);
  });
  it('есть только русская запись — звучит она одна и считается', () => {
    const p = planHint(withAudio(null, 'a/ru.mp3'), 'hint.story', 'en-US', 'ru', 0);
    expect(p.segs).toHaveLength(1);
    expect(p.parent).toBe(true);
  });
});

describe('строки на языке родителя', () => {
  it('немецкий заложен: те же ключи, что и русский', () => {
    expect(parentKeys('de')).toEqual(parentKeys('ru'));
  });
  it('счётчик картинок', () => {
    expect(t('story.count', { n: 1, m: 13 })).toBe('1 из 13');
    expect(t('story.count', { n: 1, m: 13 }, 'de')).toBe('1 von 13');
  });
  it('первый экран — как в макете v3', () => {
    expect(t('first.title')).toBe('Английский через сказки');
    expect([t('tile.easy'), t('tile.easy.sub'), t('tile.hard.sub'), t('tile.dict'), t('tile.dict.sub')]).toEqual(['Сказки', 'лёгкий уровень', 'сложный уровень', 'Живой словарь', 'для всех']);
  });
});

describe('файлы подсказок', () => {
  it('записи на месте; у Мо есть дорожка рта, у русского голоса — нет (рот Мо под него не двигается)', async () => {
    const { existsSync } = await import('node:fs');
    const { join } = await import('node:path');
    const root = join(import.meta.dirname, '..');
    for (const k of HINT_KEYS) {
      const en = F.hints[k]['en-US'].audio!, ru = F.hints[k].ru.audio!;
      expect(existsSync(join(root, en))).toBe(true);
      expect(existsSync(join(root, en.replace('.mp3', '.mouth.json')))).toBe(true);
      expect(existsSync(join(root, ru))).toBe(true);
      expect(existsSync(join(root, ru.replace('.mp3', '.mouth.json')))).toBe(false);
    }
  });
});

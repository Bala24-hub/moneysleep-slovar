import { describe, expect, it } from 'vitest';
import { matchAnswer, normalize, TARGETS } from '../src/stt/match.ts';

const t = (id: string) => TARGETS.find((x) => x.id === id)!;

describe('мягкое сравнение ответа (тикет 08)', () => {
  it('без регистра и знаков', () => {
    expect(normalize('The Beaver!')).toBe('the beaver');
    expect(normalize("Best friend's.")).toBe('best friends');
    expect(normalize('  A,  cap?? ')).toBe('a cap');
  });

  it('ключевое слово засчитано в любой фразе', () => {
    expect(matchAnswer('The beaver.', t('beaver'))).toMatchObject({ ok: true, how: 'exact', via: 'beaver' });
    expect(matchAnswer('um, a cap', t('cap'))).toMatchObject({ ok: true, how: 'exact' });
    expect(matchAnswer('Best friend!', t('friend'))).toMatchObject({ ok: true, how: 'exact' });
  });

  it('детские варианты и типичные ошибки сервиса', () => {
    expect(matchAnswer('the Bieber', t('beaver'))).toMatchObject({ ok: true, how: 'variant' });
    expect(matchAnswer('bee ver', t('beaver'))).toMatchObject({ ok: true, via: 'beever' });
    expect(matchAnswer('best fwend', t('friend'))).toMatchObject({ ok: true, how: 'variant' });
    expect(matchAnswer('bestfriend', t('friend'))).toMatchObject({ ok: true });
    expect(matchAnswer('a kap', t('cap'))).toMatchObject({ ok: true, how: 'variant' });
  });

  it('одна ошибка в букве — только для длинных слов', () => {
    expect(matchAnswer('the beavr', t('beaver'))).toMatchObject({ ok: true, how: 'fuzzy' });
    expect(matchAnswer('best frind', t('friend'))).toMatchObject({ ok: true, how: 'fuzzy' });
    expect(matchAnswer('a map', t('cap')).ok).toBe(false);
  });

  it('мягкие допуски отмечены отдельно', () => {
    expect(matchAnswer('a cat', t('cap'))).toMatchObject({ ok: true, how: 'loose', via: 'cat' });
  });

  it('чужое слово и тишина — не засчитано', () => {
    expect(matchAnswer('the owl', t('beaver')).ok).toBe(false);
    expect(matchAnswer('', t('friend')).ok).toBe(false);
    expect(matchAnswer('sandwich', t('cap')).ok).toBe(false);
  });
});

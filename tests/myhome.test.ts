import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDbForTests } from '../src/progress/db.ts';
import {
  HOUSE_STATES, MyHome, addCoin, allDone, buy, choose, houseImage, initialState, isComplete, offer, wishNumber,
  type MyHomeState,
} from '../src/meta/myhome.ts';

const times = (s: MyHomeState, n: number) => Array.from({ length: n }).reduce<MyHomeState>((x) => addCoin(x), s);

describe('глава 1 «My Home»', () => {
  it('первое желание у всех — дом за 5 монет', () => {
    const s = initialState();
    expect([s.wish, s.coins, wishNumber(s)]).toEqual(['house', 0, 1]);
  });

  it('дом строится по частям: одна часть на монету', () => {
    let s = initialState();
    expect(houseImage(s)).toBe(HOUSE_STATES[0]);
    s = times(s, 3);
    expect(houseImage(s)).toMatch(/house_35\.webp$/); // стены, дверь, окно
    expect(isComplete(s)).toBe(false);
    s = times(s, 2);
    expect([isComplete(s), houseImage(s)]).toEqual([true, HOUSE_STATES[5]]);
  });

  it('после 5 монет: Next → дом куплен, в шапке 0, выбор из трёх (два по 5 и одно за 10)', () => {
    let s = buy(times(initialState(), 5), 1000);
    expect([s.wish, s.coins, s.bought.map((b) => b.id)]).toEqual([null, 0, ['house']]);
    expect(offer(s)).toEqual(['puppy', 'telescope', 'car']);
    s = choose(s, 'puppy');
    expect([s.wish, s.coins, wishNumber(s)]).toEqual(['puppy', 0, 2]);
    // невыбранные возвращаются в следующий выбор, добавляется забор
    expect(offer(s)).toEqual(['telescope', 'fence', 'car']);
  });

  it('монеты никогда не исчезают: заработанное до выбора уходит в следующее желание', () => {
    let s = buy(times(initialState(), 5), 1);
    s = times(s, 2); // занятия, пока ребёнок не выбрал
    expect([s.coins, s.bank, s.earned]).toEqual([0, 2, 7]);
    s = choose(s, 'car');
    expect([s.wish, s.coins, s.bank]).toEqual(['car', 2, 0]);
  });

  it('лишняя монета сверх цены не теряется', () => {
    const s = times(initialState(), 6);
    expect([s.coins, s.bank, s.earned]).toEqual([5, 1, 6]);
  });

  it('нельзя выбрать купленное или выбрать, пока есть текущее желание', () => {
    const s = choose(buy(times(initialState(), 5), 1), 'puppy');
    expect(choose(s, 'car')).toBe(s);
    expect(choose(buy(times(s, 5), 2), 'puppy').wish).toBe(null);
  });

  it('вся глава: дом и 4 желания (5+5+5+10) → всё куплено', () => {
    let s = buy(times(initialState(), 5), 1);
    for (const id of ['puppy', 'telescope', 'fence', 'car']) {
      expect(offer(s)).toContain(id);
      s = choose(s, id);
      s = buy(times(s, id === 'car' ? 10 : 5), 2);
    }
    expect([allDone(s), offer(s), s.bought.length, s.earned]).toEqual([true, [], 5, 30]);
  });
});

describe('хранение на устройстве', () => {
  beforeEach(async () => {
    await resetDbForTests();
    indexedDB.deleteDatabase('moneysleep');
  });

  it('после перезапуска: монеты, текущее желание и купленное с порядком', async () => {
    const a = await MyHome.load();
    for (let i = 0; i < 5; i++) await a.addCoin();
    await a.buy();
    await a.choose('telescope');
    await a.addCoin();
    await resetDbForTests();
    const b = await MyHome.load();
    expect([b.state.wish, b.coins, b.state.bought.map((x) => x.id), b.state.earned]).toEqual(['telescope', 1, ['house'], 6]);
  });
});

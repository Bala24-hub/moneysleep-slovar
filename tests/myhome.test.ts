import 'fake-indexeddb/auto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDbForTests } from '../src/progress/db.ts';
import {
  HOUSE_STATES, LINES, MyHome, THINGS, TOTAL_COINS, TOTAL_THINGS, addCoin, allDone, choose, coinLine, houseImage,
  initialState, lowerTitle, needsChoice, offer, sfx, SFX_IDS, voiceLines, type MyHomeState,
} from '../src/meta/myhome.ts';

const coins = (s: MyHomeState, n: number) => Array.from({ length: n }).reduce<MyHomeState>((x) => addCoin(x, 1), s);
const ids = (s: MyHomeState) => s.bought.map((b) => b.id);
const evs = (s: MyHomeState) => (s.pending?.events ?? []).map(({ ev }) => ('id' in ev ? `${ev.type}:${ev.id}${ev.type === 'coin' ? ` ${ev.coins}/${ev.price}` : ''}` : ev.type));
const house = () => coins(initialState(), 5);

describe('16 вещей, 41 монета', () => {
  it('состав главы', () => {
    expect([TOTAL_THINGS, TOTAL_COINS]).toEqual([16, 41]);
  });

  it('в начале строим стены, Мо говорит «Walls! We need one coin.»', () => {
    const s = initialState();
    expect([s.wish, s.coins]).toEqual(['walls', 0]);
    expect(evs(s)).toEqual(['next:walls']);
    expect(houseImage(ids(s))).toBe(HOUSE_STATES[0]);
  });

  it('части дома строго по порядку, по одной монете, без выбора', () => {
    let s = initialState();
    const order: string[] = [];
    for (let i = 0; i < 5; i++) {
      order.push(s.wish!);
      s = addCoin({ ...s, pending: null }, 1);
    }
    expect(order).toEqual(['walls', 'door', 'window', 'roof', 'chimney']);
    expect(ids(s)).toEqual(['walls', 'door', 'window', 'roof', 'chimney']);
    expect(houseImage(ids(s))).toBe(HOUSE_STATES[5]);
  });

  it('монета на часть дома: монета → куплено → следующая часть становится желанием', () => {
    const s = addCoin({ ...initialState(), pending: null }, 1);
    expect(evs(s)).toEqual(['coin:walls 1/1', 'bought:walls', 'next:door']);
    expect([s.wish, s.coins]).toEqual(['door', 0]);
  });

  it('после трубы — выбор из первых трёх вещей двора', () => {
    const s = house();
    expect([s.wish, needsChoice(s)]).toEqual([null, true]);
    expect(offer(s)).toEqual(['flowers', 'mailbox', 'fence']);
  });

  it('правило трёх: невыбранные остаются, после яблони — скамейка, фонарь, телескоп (эталон 2 с поправкой)', () => {
    let s = house();
    for (const id of ['flowers', 'mailbox', 'fence', 'doghouse', 'puppy']) {
      s = choose(s, id, 1);
      s = coins(s, THINGS[id].price);
    }
    expect(offer(s)).toEqual(['bench', 'lamp', 'apple_tree']);
    s = choose(s, 'apple_tree', 1);
    s = coins(s, 2);
    expect([s.wish, s.coins]).toEqual(['apple_tree', 2]);
    expect(offer(s)).toEqual(['bench', 'lamp', 'telescope']);
  });

  it('нельзя выбрать то, чего нет в тройке, и нельзя выбирать, пока есть желание', () => {
    const s = house();
    expect(choose(s, 'car', 1)).toBe(s);
    const t = choose(s, 'mailbox', 1);
    expect(choose(t, 'flowers', 1)).toBe(t);
  });

  it('конец списка: осталось две — выбор из двух; одна — становится желанием сразу', () => {
    let s = house();
    for (const id of ['flowers', 'mailbox', 'fence', 'doghouse', 'puppy', 'bench', 'lamp', 'apple_tree', 'telescope']) {
      s = coins(choose(s, id, 1), THINGS[id].price);
    }
    expect([needsChoice(s), offer(s)]).toEqual([true, ['bike', 'car']]);
    s = choose({ ...s, pending: null }, 'bike', 1);
    s = coins({ ...s, pending: null }, 5);
    // последняя вещь — без экрана выбора
    expect([s.wish, needsChoice(s), offer(s)]).toEqual(['car', false, []]);
    expect(evs(s).slice(-3)).toEqual(['coin:bike 5/5', 'bought:bike', 'next:car']);
  });

  it('полный путь от стен до машины — 41 монета, 16 вещей, глава закончена', () => {
    let s = initialState();
    let n = 0;
    while (!allDone(s)) {
      if (!s.wish) s = choose(s, offer(s)[0], 1);
      s = addCoin(s, 1);
      n++;
      expect(n).toBeLessThanOrEqual(41);
    }
    expect([n, s.earned, s.bought.length]).toEqual([41, 41, 16]);
    expect(evs(s).at(-1)).toBe('chapterDone');
    expect(evs(s).slice(-3, -1)).toEqual(['coin:car 10/10', 'bought:car']);
  });

  it('монеты никогда не исчезают: пришедшие до выбора уходят в выбранное (и могут его купить)', () => {
    let s = coins(house(), 3); // занятия, пока ребёнок не выбрал
    expect([s.wish, s.bank, s.earned]).toEqual([null, 3, 8]);
    s = choose({ ...s, pending: null }, 'flowers', 1);
    expect(evs(s)).toEqual(['next:flowers', 'coin:flowers 1/2', 'coin:flowers 2/2', 'bought:flowers']);
    expect([s.bank, ids(s).includes('flowers'), needsChoice(s)]).toEqual([1, true, true]);
  });

  it('снимки «до» и «после» для показа событий по очереди', () => {
    const s = addCoin({ ...initialState(), pending: null }, 1);
    expect(s.pending!.base).toEqual({ wish: 'walls', coins: 0, bought: [] });
    expect(s.pending!.events.map((e) => e.after)).toEqual([
      { wish: 'walls', coins: 1, bought: [] },
      { wish: null, coins: 0, bought: ['walls'] },
      { wish: 'door', coins: 0, bought: ['walls'] },
    ]);
  });
});

describe('реплики Мо', () => {
  it('монета: половина только для 10, «ещё одна» для 3+, иначе «One more coin!»', () => {
    expect(coinLine(5, 10)).toBe(LINES.halfway);
    expect(coinLine(9, 10)).toBe(LINES.oneMoreToGo);
    expect(coinLine(2, 3)).toBe(LINES.oneMoreToGo);
    expect(coinLine(4, 5)).toBe(LINES.oneMoreToGo);
    expect(coinLine(1, 2)).toBe(LINES.oneMoreCoin);
    expect(coinLine(3, 10)).toBe(LINES.oneMoreCoin);
  });

  it('тексты совпадают с ответом Герхарда', () => {
    expect(LINES.choose('walls').text).toBe("Walls! We need one coin. Let's play!");
    expect(LINES.choose('apple_tree').text).toBe("An apple tree! We need three coins. Let's play!");
    expect(LINES.choose('car').text).toBe("A car! We need ten coins. Let's play!");
    expect(LINES.choose('flowers').text).toBe("Flowers! We need two coins. Let's play!");
    expect(LINES.notYet(1).text).toBe('Not yet. One more coin.');
    expect(LINES.notYet(10).text).toBe('Not yet. Ten more coins.');
    expect([LINES.bought('puppy').text, LINES.my('puppy').text]).toEqual(['My puppy!', 'My puppy.']);
    expect([LINES.my('apple_tree').text, LINES.bought('car').text, LINES.bought('car').audio]).toEqual(['My apple tree.', 'My car!', 'assets/myhome/audio/mo_my_car_bought.mp3']);
    expect([lowerTitle('door'), lowerTitle('flowers'), lowerTitle('apple_tree')]).toEqual(['a door', 'flowers', 'an apple tree']);
  });

  it('у каждой реплики есть файл', () => {
    const all = [
      ...Object.keys(THINGS).flatMap((id) => [LINES.choose(id), LINES.bought(id), LINES.my(id)]),
      ...Array.from({ length: 10 }, (_, i) => LINES.notYet(i + 1)),
      LINES.house, LINES.oneMoreCoin, LINES.halfway, LINES.oneMoreToGo, LINES.wellDone, LINES.hello,
    ];
    const missing = all.filter((l) => !existsSync(join(import.meta.dirname, '..', l.audio))).map((l) => l.audio);
    expect(missing).toEqual([]);
  });

  it('озвучка (tools/voice): 50 реплик двора и точка карты, по одной на файл, файлы есть, «My X.» с точкой', () => {
    const v = voiceLines();
    expect(v.length).toBe(51);
    expect(new Set(v.map((l) => l.audio)).size).toBe(51);
    expect(v.filter((l) => !existsSync(join(import.meta.dirname, '..', l.audio)))).toEqual([]);
    const byFile = new Map(v.map((l) => [l.audio, l.text]));
    expect(byFile.get(LINES.my('puppy').audio)).toBe('My puppy.');
    expect(byFile.get(LINES.bought('car').audio)).toBe('My car!');
    expect(byFile.get('assets/myhome/audio/mo_a_coin.mp3')).toBe('A coin!');
    expect(byFile.get('assets/myhome/audio/mo_point1_we_are_here.mp3')).toBe('We are here!');
    // каждая реплика, которую говорит приложение, озвучена тем же текстом (кроме «My X!» при покупке — тот же файл)
    for (const id of Object.keys(THINGS)) {
      expect(byFile.get(LINES.choose(id).audio)).toBe(LINES.choose(id).text);
      expect(byFile.get(LINES.my(id).audio)).toBe(LINES.my(id).text);
    }
  });

  it('звуки двора: 17 файлов, у всех вещей кроме стен, плюс монета и покупка', () => {
    expect(SFX_IDS.length).toBe(17);
    expect(sfx('walls')).toBeUndefined();
    expect(Object.keys(THINGS).filter((id) => !sfx(id))).toEqual(['walls']);
    expect([sfx('coin'), sfx('buy')]).toEqual(['assets/myhome/audio/sfx_coin.mp3', 'assets/myhome/audio/sfx_buy.mp3']);
    const missing = SFX_IDS.map((id) => sfx(id)!).filter((f) => !existsSync(join(import.meta.dirname, '..', f)));
    expect(missing).toEqual([]);
  });
});

describe('хранение на устройстве', () => {
  beforeEach(async () => {
    await resetDbForTests();
    indexedDB.deleteDatabase('moneysleep');
  });

  it('после перезапуска: монеты, купленное и текущее желание', async () => {
    const a = await MyHome.load();
    for (let i = 0; i < 6; i++) await a.addCoin();
    await a.choose('mailbox');
    await resetDbForTests();
    const b = await MyHome.load();
    expect([b.state.wish, b.coins, b.state.bought.map((x) => x.id), b.state.bank, b.state.earned]).toEqual(['mailbox', 1, ['walls', 'door', 'window', 'roof', 'chimney'], 0, 6]);
  });
});

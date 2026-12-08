// Мета-игра Мо, глава 1 «My Home», версия 2 (тикет 07, Герхард 08.12.2026): двор из 16 вещей.
// Монета за пройденное занятие сразу идёт в текущее желание; монеты никогда не исчезают.
// Части дома покупаются строго по порядку (по 1 монете), двор — выбор из первых трёх не купленных.
// Реплики о монетах звучат не в занятии, а при возвращении на экран желания: события копятся в очереди.
import type { TalkGesture } from '../ui/mo-talk.ts';
import { getKv, setKv } from '../progress/db.ts';

export type Kind = 'house' | 'yard';

export interface ThingDef {
  id: string;
  kind: Kind;
  price: number;
  /** Заголовок экрана желания: «A door», «Flowers», «An apple tree». */
  title: string;
  /** Место во дворе (только yard): left, bottom, width в кадре 393×760 — таблица POS из gen25.py. */
  pos?: [number, number, number];
}

const A = 'assets/myhome/';
const AU = `${A}audio/`;

export const HOUSE_PARTS = ['walls', 'door', 'window', 'roof', 'chimney'] as const;
export const YARD = ['flowers', 'mailbox', 'fence', 'doghouse', 'puppy', 'bench', 'lamp', 'apple_tree', 'telescope', 'bike', 'car'] as const;

const T = (id: string, kind: Kind, price: number, title: string, pos?: [number, number, number]): ThingDef => ({ id, kind, price, title, pos });

export const THINGS: Record<string, ThingDef> = Object.fromEntries([
  T('walls', 'house', 1, 'Walls'),
  T('door', 'house', 1, 'A door'),
  T('window', 'house', 1, 'A window'),
  T('roof', 'house', 1, 'A roof'),
  T('chimney', 'house', 1, 'A chimney'),
  T('flowers', 'yard', 2, 'Flowers', [150, 372, 62]),
  T('mailbox', 'yard', 2, 'A mailbox', [336, 392, 34]),
  T('fence', 'yard', 2, 'A fence', [282, 346, 84]),
  T('doghouse', 'yard', 2, 'A doghouse', [60, 366, 64]),
  T('puppy', 'yard', 3, 'A puppy', [100, 386, 38]),
  T('bench', 'yard', 2, 'A bench', [4, 392, 62]),
  T('lamp', 'yard', 2, 'A lamp', [322, 312, 42]),
  T('apple_tree', 'yard', 3, 'An apple tree', [10, 322, 96]),
  T('telescope', 'yard', 3, 'A telescope', [62, 426, 46]),
  T('bike', 'yard', 5, 'A bike', [302, 420, 54]),
  T('car', 'yard', 10, 'A car', [206, 428, 92]),
].map((t) => [t.id, t]));

/** Дом и Мо в кадре двора (POS из gen25.py). */
export const HOUSE_POS: [number, number, number] = [118, 352, 168];
export const MO_POS: [number, number, number] = [140, 438, 62];
/** Дом по числу купленных частей: 0 — всё бледное … 5 — готов. */
export const HOUSE_STATES = ['house_0', 'house_1', 'house_2', 'house_35', 'house_4', 'house_done'].map((n) => `${A}${n}.webp`);
export const TOTAL_THINGS = HOUSE_PARTS.length + YARD.length; // 16
export const TOTAL_COINS = Object.values(THINGS).reduce((s, t) => s + t.price, 0); // 41

export const CHAPTER1 = {
  number: 1,
  title: 'My Home',
  mapSub: 'Learn, play and build with Mo.',
  /** Голос Мо на точке карты; для следующих точек меняется только этот файл. */
  pointAudio: `${AU}mo_point1_we_are_here.mp3`,
  /** Текст этой реплики (Герхард, 08.12.2026) — для озвучки. */
  pointText: 'We are here!',
  next: 'My Farm',
};

// ---------------------------------------------------------------- тексты и файлы реплик (ответ Герхарда, 08.12.2026)
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
/** «a door», «flowers», «an apple tree» — для «Next: a door». */
export const lowerTitle = (id: string) => THINGS[id].title[0].toLowerCase() + THINGS[id].title.slice(1);
/** Слово без артикля: «door», «apple tree». */
const bare = (id: string) => THINGS[id].title.replace(/^(A|An) /, '').toLowerCase();

export interface Line {
  text: string;
  audio: string;
}

export const LINES = {
  /** Желание выбрано / часть дома стала текущей. */
  choose: (id: string): Line => {
    const p = THINGS[id].price;
    return { text: `${THINGS[id].title}! We need ${WORDS[p]} coin${p === 1 ? '' : 's'}. Let's play!`, audio: `${AU}mo_choose_${id}.mp3` };
  },
  /** Вещь куплена: «My puppy!»; для машины свой дубль. */
  bought: (id: string): Line => ({ text: `My ${bare(id)}!`, audio: `${AU}${id === 'car' ? 'mo_my_car_bought' : `mo_my_${id}`}.mp3` }),
  /** Тап по купленной вещи: «My puppy.» */
  my: (id: string): Line => ({ text: `My ${bare(id)}.`, audio: `${AU}mo_my_${id}.mp3` }),
  house: { text: 'My house.', audio: `${AU}mo_my_house.mp3` } as Line,
  /** Тап по бледной вещи: «Not yet. Three more coins.» */
  notYet: (left: number): Line => ({ text: `Not yet. ${cap(WORDS[left])} more coin${left === 1 ? '' : 's'}.`, audio: `${AU}mo_not_yet_${WORDS[left]}_more.mp3` }),
  oneMoreCoin: { text: 'One more coin!', audio: `${AU}mo_one_more_coin.mp3` } as Line,
  halfway: { text: 'Halfway there!', audio: `${AU}mo_halfway.mp3` } as Line,
  oneMoreToGo: { text: 'One more to go!', audio: `${AU}mo_one_more_to_go.mp3` } as Line,
  wellDone: { text: 'Well done! My home is ready.', audio: `${AU}mo_well_done_home.mp3` } as Line,
  hello: { text: "Hello! Let's play.", audio: `${AU}mo_hello_lets_play.mp3` } as Line,
  /** Запас, в приложении пока не звучит (ответ Герхарда, 08.12.2026). */
  aCoin: { text: 'A coin!', audio: `${AU}mo_a_coin.mp3` } as Line,
};

/**
 * Все реплики Мо главы для озвучки (tools/voice, источник myhome): 50 реплик двора и точка карты, по одной на файл.
 * «My X.» и «My X!» при покупке — один файл, он озвучен с точкой; у машины покупка — свой файл «My car!».
 */
export function voiceLines(): Line[] {
  const ids = Object.keys(THINGS);
  return [
    ...ids.map((id) => LINES.choose(id)),
    ...ids.map((id) => LINES.my(id)),
    LINES.bought('car'),
    LINES.house,
    ...WORDS.slice(1).map((_, i) => LINES.notYet(i + 1)),
    LINES.oneMoreCoin,
    LINES.halfway,
    LINES.oneMoreToGo,
    LINES.wellDone,
    LINES.hello,
    LINES.aCoin,
    { text: CHAPTER1.pointText, audio: CHAPTER1.pointAudio },
  ];
}

/** Жест стоящего Мо во время реплики (одобрено 08.12, лист Mo-zhesty). */
export type Gesture = TalkGesture;
const GEST_UP = ['mo_hello_lets_play', 'mo_well_done_home', 'mo_halfway'];
const GEST_OPEN = ['mo_one_more_coin', 'mo_a_coin', 'mo_my_car_bought'];
/**
 * Приветствие и похвала — up; «My X.» по тапу — point; монета и покупка («My X!») — open;
 * «Not yet», «Choose…» и «One more to go» — без жеста. bought: реплика при покупке (тот же mp3, что «My X.» по тапу).
 */
export function gestureOf(line: Line, bought = false): Gesture | null {
  const id = line.audio.split('/').pop()!.replace(/\.(mp3|m4a)$/, '');
  if (bought || GEST_OPEN.includes(id)) return 'open';
  if (GEST_UP.includes(id)) return 'up';
  if (id.startsWith('mo_my_')) return 'point';
  return null;
}

/** Реплика на пришедшую монету: половина для цены 10, «ещё одна» для цены 3+, иначе «One more coin!». */
export function coinLine(coins: number, price: number): Line {
  if (price === 10 && coins === 5) return LINES.halfway;
  if (price >= 3 && price - coins === 1) return LINES.oneMoreToGo;
  return LINES.oneMoreCoin;
}

/** Звуковые эффекты (утверждены 08.12.2026): у всех вещей, кроме стен, и общие coin, buy. */
export const SFX_IDS: readonly string[] = [...HOUSE_PARTS.filter((p) => p !== 'walls'), ...YARD, 'coin', 'buy'];
/** Файл эффекта или undefined, если у вещи его нет. Играет перед репликой Мо, не одновременно с ней. */
export const sfx = (id: string): string | undefined => (SFX_IDS.includes(id) ? `${AU}sfx_${id}.mp3` : undefined);

// ---------------------------------------------------------------- состояние
/** Что видно на экране желания в данный момент. */
export interface Snapshot {
  wish: string | null;
  coins: number;
  bought: string[];
}

export type MetaEvent =
  | { type: 'coin'; id: string; coins: number; price: number }
  | { type: 'bought'; id: string }
  | { type: 'next'; id: string }
  | { type: 'chapterDone' };

export interface MyHomeState {
  v: 2;
  /** Текущее желание; null — ждём выбора во дворе (или всё куплено). */
  wish: string | null;
  /** Монеты на текущее желание (это число и в шапке). */
  coins: number;
  /** Монеты, пришедшие, пока желания не было (до выбора), — уходят в следующее. */
  bank: number;
  bought: { id: string; at: number }[];
  /** Всего заработано (никогда не уменьшается). */
  earned: number;
  /** События для показа при возвращении на экран желания: снимок до и после каждого события. */
  pending: { base: Snapshot; events: { ev: MetaEvent; after: Snapshot }[] } | null;
  /** День последнего «Hello! Let's play.» на карте. */
  helloDay: string | null;
}

export const snapshot = (s: MyHomeState): Snapshot => ({ wish: s.wish, coins: s.coins, bought: s.bought.map((b) => b.id) });

export function initialState(): MyHomeState {
  const s: MyHomeState = { v: 2, wish: 'walls', coins: 0, bank: 0, bought: [], earned: 0, pending: null, helloDay: null };
  // в самом начале Мо говорит, что строим стены
  return push(s, { type: 'next', id: 'walls' });
}

const boughtSet = (s: MyHomeState) => new Set(s.bought.map((b) => b.id));
export const isBought = (s: MyHomeState, id: string) => boughtSet(s).has(id);
export const housePartsBought = (bought: string[]) => HOUSE_PARTS.filter((p) => bought.includes(p)).length;
export const houseImage = (bought: string[]) => HOUSE_STATES[housePartsBought(bought)];

/** Не купленные вещи двора по порядку (без текущего желания). */
export function yardLeft(s: Pick<MyHomeState, 'wish'> & { bought: { id: string }[] | string[] }): string[] {
  const b = new Set((s.bought as ({ id: string } | string)[]).map((x) => (typeof x === 'string' ? x : x.id)));
  return YARD.filter((id) => !b.has(id) && id !== s.wish);
}

/** Выбор: первые три ещё не купленные вещи двора по порядку. */
export const offer = (s: MyHomeState): string[] => yardLeft(s).slice(0, 3);
/** Нужен экран выбора: желания нет, а во дворе осталось хотя бы две вещи. */
export const needsChoice = (s: MyHomeState) => !s.wish && yardLeft(s).length >= 2;
export const allDone = (s: MyHomeState) => s.bought.length === TOTAL_THINGS;

/** Начать запись событий: снимок «до» — состояние перед первым ещё не показанным событием. */
const begin = (s: MyHomeState): MyHomeState => (s.pending ? s : { ...s, pending: { base: snapshot(s), events: [] } });

function push(s: MyHomeState, ev: MetaEvent): MyHomeState {
  const p = s.pending ?? { base: snapshot(s), events: [] };
  return { ...s, pending: { base: p.base, events: [...p.events, { ev, after: snapshot(s) }] } };
}

/** После покупки: следующая часть дома сама, во дворе — одна оставшаяся сама, иначе ждём выбора. */
function advance(s: MyHomeState, now: number): MyHomeState {
  const b = boughtSet(s);
  const nextPart = HOUSE_PARTS.find((p) => !b.has(p));
  const left = yardLeft(s);
  let next: string | null = null;
  if (nextPart) next = nextPart;
  else if (left.length === 1) next = left[0];
  if (!next) return allDone(s) ? push(s, { type: 'chapterDone' }) : s;
  return applyBank(push({ ...s, wish: next, coins: 0 }, { type: 'next', id: next }), now);
}

/** Запасные монеты сразу идут в текущее желание (и могут его купить). */
function applyBank(s: MyHomeState, now: number): MyHomeState {
  while (s.wish && s.bank > 0 && s.coins < THINGS[s.wish].price) {
    s = { ...s, bank: s.bank - 1, coins: s.coins + 1 };
    s = push(s, { type: 'coin', id: s.wish!, coins: s.coins, price: THINGS[s.wish!].price });
    if (s.coins >= THINGS[s.wish!].price) return buyNow(s, now);
  }
  return s;
}

function buyNow(s: MyHomeState, now: number): MyHomeState {
  const id = s.wish!;
  const after = { ...s, bought: [...s.bought, { id, at: now }], wish: null, coins: 0 };
  return advance(push(after, { type: 'bought', id }), now);
}

/** Одна монета за пройденное занятие. */
export function addCoin(s: MyHomeState, now = Date.now()): MyHomeState {
  const id = s.wish;
  if (!id) return { ...s, earned: s.earned + 1, bank: s.bank + 1 };
  s = begin({ ...s, earned: s.earned + 1 });
  s = { ...s, coins: s.coins + 1 };
  s = push(s, { type: 'coin', id, coins: s.coins, price: THINGS[id].price });
  return s.coins >= THINGS[id].price ? buyNow(s, now) : s;
}

/** Ребёнок нажал Choose. */
export function choose(s: MyHomeState, id: string, now = Date.now()): MyHomeState {
  if (s.wish || !offer(s).includes(id)) return s;
  return applyBank(push({ ...begin(s), wish: id, coins: 0 }, { type: 'next', id }), now);
}

/** События показаны. */
export const clearPending = (s: MyHomeState): MyHomeState => ({ ...s, pending: null });

/** «Hello! Let's play.» — первый вход за день на карте. */
export function helloToday(s: MyHomeState, day: string): { s: MyHomeState; say: boolean } {
  if (s.helloDay === day) return { s, say: false };
  return { s: { ...s, helloDay: day }, say: true };
}

// ---------------------------------------------------------------- хранение (только на устройстве)
/** Новый ключ: состояние первой версии главы не переносится (запуска ещё не было). */
const KEY = 'myhome.ch1.v2';

export class MyHome {
  state: MyHomeState;
  // без parameter properties: модуль читает и Node (tools/voice) без сборки
  private constructor(state: MyHomeState) {
    this.state = state;
  }

  static async load(): Promise<MyHome> {
    const s = await getKv<MyHomeState | null>(KEY, null);
    return new MyHome(s && s.v === 2 ? s : initialState());
  }

  async set(s: MyHomeState) {
    this.state = s;
    await setKv(KEY, s);
  }

  /** Вызывает логика курса, когда занятие пройдено (конец круга; первое прохождение «Слов»). */
  async addCoin(): Promise<void> {
    await this.set(addCoin(this.state));
  }

  async choose(id: string): Promise<void> {
    await this.set(choose(this.state, id));
  }

  /** Число в шапке: монеты на текущее желание. */
  get coins(): number {
    return this.state.coins;
  }
}

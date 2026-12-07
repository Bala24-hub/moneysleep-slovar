// Мета-игра Мо, глава 1 «My Home» (тикет от 07.12.2026, экраны утверждены).
// Монета за пройденное занятие сразу идёт в текущее желание. Монеты никогда не исчезают:
// ни штрафов, ни серий, ни напоминаний. Первое желание у всех одно — дом за 5 монет,
// он строится по частям (стены, дверь, окно, крыша, труба). Дальше ребёнок выбирает из трёх.
import { getKv, setKv } from '../progress/db.ts';

export interface Slot {
  left: number;
  top: number;
  width: number;
  /** Слой: 0 — за домом, 2 — перед домом (по умолчанию), Мо всегда спереди. */
  z?: number;
}

export interface WishDef {
  id: string;
  price: number;
  /** Заголовок экрана желания: «1. My Home», «2. A puppy». */
  title: string;
  /** Подзаголовок, пока копим. */
  sub: string;
  /** Подзаголовок, когда накоплено. */
  doneSub: string;
  /** Название на карточке выбора. */
  name: string;
  image: string;
  pale: string;
  /** Фиксированное место в сцене у дома (координаты экрана 393×760). */
  slot: Slot;
  /** Что говорит Мо при нажатии на купленный предмет; аудио может прийти позже. */
  phrase: { text: string; audio?: string };
  /** Реплика Мо, когда накоплено. */
  doneBubble?: string;
}

const A = 'assets/myhome/';

/** Дом по монетам: 0 — всё бледное … 5 — готов (стены, дверь, окно, крыша, труба). */
export const HOUSE_STATES = ['house_0', 'house_1', 'house_2', 'house_35', 'house_4', 'house_done'].map((n) => `${A}${n}.webp`);

export const CHAPTER1 = {
  id: 'myhome',
  number: 1,
  title: 'My Home',
  mapSub: 'Learn, play and build with Mo.',
  /** Голос Мо на точке карты; для следующих точек меняется только этот файл. */
  pointAudio: `${A}audio/mo_point1_we_are_here.mp3`,
  first: 'house',
  /** Пул главы в порядке показа; невыбранные возвращаются в следующий выбор. */
  pool: ['puppy', 'telescope', 'fence', 'car'],
  wishes: {
    house: {
      id: 'house', price: 5, title: 'My Home', sub: 'Build the first home for Mo.', doneSub: 'Well done! The house is ready.',
      name: 'A house', image: `${A}house_done.webp`, pale: `${A}house_0.webp`,
      slot: { left: 152, top: 179, width: 204 },
      phrase: { text: 'My house.', audio: `${A}audio/mo_my_house.mp3` }, doneBubble: 'My house!',
    },
    puppy: {
      id: 'puppy', price: 5, title: 'A puppy', sub: 'Get a puppy for Mo.', doneSub: 'Well done! The puppy is here.',
      name: 'A puppy', image: `${A}puppy.webp`, pale: `${A}puppy_pale.webp`,
      slot: { left: 136, top: 330, width: 54 },
      phrase: { text: 'My puppy.', audio: `${A}audio/mo_my_puppy.mp3` },
    },
    // места телескопа, забора и машины — предложение, ждёт согласования скриншотом
    telescope: {
      id: 'telescope', price: 5, title: 'A telescope', sub: 'Get a telescope for Mo.', doneSub: 'Well done! The telescope is here.',
      name: 'A telescope', image: `${A}telescope.webp`, pale: `${A}telescope_pale.webp`,
      slot: { left: 8, top: 302, width: 46, z: 0 },
      phrase: { text: 'My telescope.', audio: `${A}audio/mo_my_telescope.mp3` },
    },
    fence: {
      id: 'fence', price: 5, title: 'A fence', sub: 'Get a fence for Mo.', doneSub: 'Well done! The fence is here.',
      name: 'A fence', image: `${A}fence.webp`, pale: `${A}fence_pale.webp`,
      slot: { left: 318, top: 330, width: 74 },
      phrase: { text: 'My fence.', audio: `${A}audio/mo_my_fence.mp3` },
    },
    car: {
      id: 'car', price: 10, title: 'A car', sub: 'Get a car for Mo.', doneSub: 'Well done! The car is here.',
      name: 'A car', image: `${A}car.webp`, pale: `${A}car_pale.webp`,
      slot: { left: 196, top: 338, width: 84 },
      phrase: { text: 'My car.', audio: `${A}audio/mo_my_car.mp3` },
    },
  } as Record<string, WishDef>,
};

export type Chapter = typeof CHAPTER1;

export interface MyHomeState {
  v: 1;
  /** Текущее желание; null — желание накоплено и куплено, ждём выбора (или всё куплено). */
  wish: string | null;
  /** Монеты, собранные на текущее желание (это число и в шапке). */
  coins: number;
  /** Монеты, заработанные, пока желания не было (после покупки до выбора), — уходят в следующее. */
  bank: number;
  /** Купленное по порядку. */
  bought: { id: string; at: number }[];
  /** Всего заработано за всё время (никогда не уменьшается). */
  earned: number;
}

export const initialState = (ch: Chapter = CHAPTER1): MyHomeState => ({ v: 1, wish: ch.first, coins: 0, bank: 0, bought: [], earned: 0 });

export const wishDef = (id: string, ch: Chapter = CHAPTER1): WishDef => ch.wishes[id];
export const price = (s: MyHomeState, ch: Chapter = CHAPTER1) => (s.wish ? wishDef(s.wish, ch).price : 0);
export const isComplete = (s: MyHomeState, ch: Chapter = CHAPTER1) => !!s.wish && s.coins >= price(s, ch);
/** Номер желания в заголовке: дом — 1, первое выбранное — 2 … */
export const wishNumber = (s: MyHomeState) => s.bought.length + (s.wish ? 1 : 0);

/** Одна монета за пройденное занятие: сразу в текущее желание (лишняя — в запас). */
export function addCoin(s: MyHomeState, ch: Chapter = CHAPTER1): MyHomeState {
  const earned = s.earned + 1;
  if (s.wish && s.coins < price(s, ch)) return { ...s, coins: s.coins + 1, earned };
  return { ...s, bank: s.bank + 1, earned };
}

/** Желание накоплено → «Next»: оно куплено, в шапке 0, дальше выбор. */
export function buy(s: MyHomeState, now = Date.now(), ch: Chapter = CHAPTER1): MyHomeState {
  if (!isComplete(s, ch)) return s;
  return { ...s, bought: [...s.bought, { id: s.wish!, at: now }], wish: null, coins: 0 };
}

/** Что ещё можно выбрать (пул главы без купленного и текущего), в порядке пула. */
export function remaining(s: MyHomeState, ch: Chapter = CHAPTER1): string[] {
  const taken = new Set([...s.bought.map((b) => b.id), ...(s.wish ? [s.wish] : [])]);
  return ch.pool.filter((id) => !taken.has(id));
}

/** До трёх на выбор: два маленьких и одно большое, если есть; иначе добираем по порядку пула. */
export function offer(s: MyHomeState, ch: Chapter = CHAPTER1): string[] {
  const rest = remaining(s, ch);
  const small = rest.filter((id) => wishDef(id, ch).price <= 5);
  const big = rest.filter((id) => wishDef(id, ch).price > 5);
  const pick = [...small.slice(0, 2), ...big.slice(0, 1)];
  for (const id of rest) if (pick.length < 3 && !pick.includes(id)) pick.push(id);
  return pick.sort((a, b) => wishDef(a, ch).price - wishDef(b, ch).price || rest.indexOf(a) - rest.indexOf(b));
}

/** Выбор следующего желания; запасные монеты сразу идут в него. */
export function choose(s: MyHomeState, id: string, ch: Chapter = CHAPTER1): MyHomeState {
  if (s.wish || !remaining(s, ch).includes(id)) return s;
  const take = Math.min(s.bank, wishDef(id, ch).price);
  return { ...s, wish: id, coins: take, bank: s.bank - take };
}

/** Всё в главе куплено. */
export const allDone = (s: MyHomeState, ch: Chapter = CHAPTER1) => !s.wish && remaining(s, ch).length === 0;

/** Картинка дома в сцене: по частям, пока дом — текущее желание; иначе готовый. */
export function houseImage(s: MyHomeState): string {
  if (s.wish === 'house') return HOUSE_STATES[Math.min(5, s.coins)];
  return HOUSE_STATES[5];
}

// ---------------------------------------------------------------- хранение (только на устройстве)
const KEY = 'myhome.ch1';

export class MyHome {
  private constructor(public state: MyHomeState, readonly ch: Chapter) {}

  static async load(ch: Chapter = CHAPTER1): Promise<MyHome> {
    const s = await getKv<MyHomeState | null>(KEY, null);
    return new MyHome(s && s.v === 1 ? s : initialState(ch), ch);
  }

  private async set(s: MyHomeState) {
    this.state = s;
    await setKv(KEY, s);
  }

  /** Вызывает логика курса, когда занятие пройдено (конец круга; первое прохождение «Слов»). */
  async addCoin(): Promise<void> {
    await this.set(addCoin(this.state, this.ch));
  }

  async buy(): Promise<void> {
    await this.set(buy(this.state, Date.now(), this.ch));
  }

  async choose(id: string): Promise<void> {
    await this.set(choose(this.state, id, this.ch));
  }

  /** Число в шапке: собрано на текущее желание. */
  get coins(): number {
    return this.state.coins;
  }
}

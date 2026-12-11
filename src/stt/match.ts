// Мягкое сравнение ответа ребёнка с ключевым словом (тикет 08): без регистра и знаков; засчитано, если в тексте
// распознавания есть ключевое слово или его детский вариант. Ребёнку «неправильно» не говорим никогда, поэтому
// допуски щедрые: лишнее «засчитано» безвредно, лишний повтор — неприятен.

export interface SpeechTarget {
  id: 'friend' | 'beaver' | 'cap';
  /** Что ребёнок повторяет за Мо. */
  phrase: string;
  /** Ключевое слово, которое должно прозвучать. */
  keyword: string;
  /** Детское произношение и типичные ошибки распознавания — засчитываем. */
  variants: string[];
  /** Мягкие допуски: другие реальные слова, на которые сервис часто «слышит» ключевое. Тоже засчитываем, но показываем отдельно. */
  loose: string[];
  /** Для длинных слов: засчитать и при одной ошибке в букве (beavr, frind). */
  fuzzy: boolean;
}

export const TARGETS: SpeechTarget[] = [
  {
    id: 'friend',
    phrase: 'best friend',
    keyword: 'friend',
    variants: ['friends', 'frend', 'frends', 'fren', 'frens', 'frien', 'fwend', 'fwends', 'fwen', 'fwiend', 'bestfriend', 'bestfriends'],
    loose: ['fred', 'fran'],
    fuzzy: true,
  },
  {
    id: 'beaver',
    phrase: 'the beaver',
    keyword: 'beaver',
    variants: ['beavers', 'beava', 'beever', 'bever', 'biver', 'beber', 'beeber', 'bieber', 'biber', 'beebah'],
    loose: ['weaver', 'fever', 'believer'],
    fuzzy: true,
  },
  {
    id: 'cap',
    phrase: 'a cap',
    keyword: 'cap',
    variants: ['caps', 'kap', 'kep', 'capp', 'cappy'],
    loose: ['cab', 'cop', 'cup', 'cat', 'kat', 'gap', 'tap'],
    fuzzy: false,
  },
];

export interface MatchResult {
  ok: boolean;
  /** Какое слово из распознанного засчитано (или null). */
  via: string | null;
  /** exact — ключевое слово; variant — детский вариант; loose — мягкий допуск; fuzzy — одна буква. */
  how: 'exact' | 'variant' | 'loose' | 'fuzzy' | null;
}

/** Нижний регистр, без знаков и апострофов, пробелы схлопнуты. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Расстояние Левенштейна не больше 1 (одна буква заменена, вставлена или пропущена). */
function oneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

export function matchAnswer(text: string, target: SpeechTarget): MatchResult {
  const words = normalize(text).split(' ').filter(Boolean);
  // ещё и слитно соседние пары: «bee ver» → beever, «best friend» → bestfriend
  const tokens = [...words, ...words.slice(1).map((w, i) => words[i] + w)];
  const exact = tokens.find((t) => t === target.keyword);
  if (exact) return { ok: true, via: exact, how: 'exact' };
  const variant = tokens.find((t) => target.variants.includes(t));
  if (variant) return { ok: true, via: variant, how: 'variant' };
  if (target.fuzzy) {
    const near = tokens.find((t) => t.length >= target.keyword.length - 1 && oneEdit(t, target.keyword));
    if (near) return { ok: true, via: near, how: 'fuzzy' };
  }
  const loose = tokens.find((t) => target.loose.includes(t));
  if (loose) return { ok: true, via: loose, how: 'loose' };
  return { ok: false, via: null, how: null };
}

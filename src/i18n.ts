// Строки на языке родителя (первый экран, сказка). Ребёнок их не читает: это подписи для взрослого.
// Сейчас всегда русский (решение Герхарда 09.12.2026); немецкий заложен — черновик, ждёт проверки,
// включать потом настройкой во взрослой зоне.

export type ParentLang = 'ru' | 'de';
export const PARENT_LANG: ParentLang = 'ru';

const STR = {
  ru: {
    'first.title': 'Английский через сказки',
    'first.sub': 'Для детей от 3 до 9 лет',
    'first.hello': 'Привет! Я Мо.',
    'first.start': 'Начать бесплатно',
    'tile.easy': 'Сказки',
    'tile.easy.sub': 'лёгкий уровень',
    'tile.hard': 'Сказки',
    'tile.hard.sub': 'сложный уровень',
    'tile.dict': 'Живой словарь',
    'tile.dict.sub': 'для всех',
    'adult': 'Для взрослых',
    'story.count': '{n} из {m}',
    'story.close': 'Закрыть',
    'story.shelf': 'Все сказки',
    'story.tr': 'Перевод',
    'story.prev': 'Назад',
    'story.play': 'Слушать',
    'story.next': 'Дальше',
    'story.speed': 'Скорость',
    'story.coin': 'Монета',
    'back': 'Назад',
  },
  de: {
    'first.title': 'Englisch mit Märchen',
    'first.sub': 'Für Kinder von 3 bis 9 Jahren',
    'first.hello': 'Hallo! Ich bin Mo.',
    'first.start': 'Kostenlos starten',
    'tile.easy': 'Märchen',
    'tile.easy.sub': 'leichte Stufe',
    'tile.hard': 'Märchen',
    'tile.hard.sub': 'schwere Stufe',
    'tile.dict': 'Lebendiges Wörterbuch',
    'tile.dict.sub': 'für alle',
    'adult': 'Für Erwachsene',
    'story.count': '{n} von {m}',
    'story.close': 'Schließen',
    'story.shelf': 'Alle Märchen',
    'story.tr': 'Übersetzung',
    'story.prev': 'Zurück',
    'story.play': 'Anhören',
    'story.next': 'Weiter',
    'story.speed': 'Tempo',
    'story.coin': 'Münze',
    'back': 'Zurück',
  },
} as const satisfies Record<ParentLang, Record<string, string>>;

export type StrKey = keyof (typeof STR)['ru'];

export function t(key: StrKey, vars: Record<string, string | number> = {}, lang: ParentLang = PARENT_LANG): string {
  return STR[lang][key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
}

export const parentKeys = (lang: ParentLang) => Object.keys(STR[lang]).sort();

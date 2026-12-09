// Сказки: формат данных и чистая логика экрана (предложения, перевод под предложением, листание, словарь).
// Данные: content/stories/catalog.json (список сказок) и content/stories/<язык>/<id>.json — как прислал Герхард:
// l1 и l2 (реплики уровней), dict (слово → [форма, перевод]). Реплика: en, перевод на языке родителя (ru…),
// p — номер картинки 1…N; у части реплик l1 есть a / word / b — место «твоя очередь» (пока без рассказчика
// фраза показывается целиком, механику вернём вместе со звуком).

export type Level = 1 | 2;
export const LEVELS: readonly Level[] = [1, 2];

export interface StoryLine {
  en: string;
  p: number;
  a?: string;
  word?: string;
  b?: string;
  /** Перевод на языке родителя: ru, позже de. */
  [parent: string]: string | number | undefined;
}

export interface StoryFile {
  l1: StoryLine[];
  l2: StoryLine[];
  /** Слово (строчными, апостроф ') → [начальная форма, перевод на языке родителя]. */
  dict: Record<string, [string, string]>;
  note?: string;
}

export interface StoryMeta {
  id: string;
  /** Изучаемый язык текста, например en-US. */
  lang: string;
  /** Сколько картинок (счётчик «1 из N» считает картинки, не реплики). */
  pictures: number;
  /** Папка с картинками 01.webp … NN.webp. */
  images: string;
}

export interface StoryCatalog {
  stories: StoryMeta[];
}

export const linesOf = (f: StoryFile, level: Level): StoryLine[] => (level === 1 ? f.l1 : f.l2);
export const pictureUrl = (m: StoryMeta, p: number) => `${m.images}/${String(p).padStart(2, '0')}.webp`;

/** Текст реплики целиком: у реплик с пропуском — a + слово + b (без «…»). */
export function lineText(l: StoryLine): string {
  if (l.word == null || l.a == null) return l.en;
  const b = l.b ?? '';
  return `${l.a} ${l.word}${b && !/^[,.;:!?]/.test(b) ? ' ' : ''}${b}`.trim();
}

/** Реплика тега после прямой речи: «“…!” Mo said.» — не новое предложение. */
const TAG = /^[A-Z][a-z]+ (?:said|says|cried|cries|shouted|shouts|replied|replies|called|calls|asked|asks|added|adds|whispered|whispers|laughed|laughs)\b/;

/** Английский текст → предложения. Режем после . ! ? … (и закрывающей кавычки), если дальше заглавная или открывающая кавычка. */
export function sentencesEn(text: string): string[] {
  const out: string[] = [];
  const re = /[.!?…]["”’]?(?=\s+["“A-Z])/g;
  let start = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const end = m.index + m[0].length;
    if (TAG.test(text.slice(end).trimStart())) continue;
    out.push(text.slice(start, end).trim());
    start = end;
  }
  const rest = text.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}

/** Перевод → предложения. Перед тире («— сказал он») не режем: это продолжение реплики. */
export function sentencesTr(text: string): string[] {
  return text.split(/(?<=[.!?…][»”"]?)\s+(?=[«“"A-ZА-ЯЁ])/).map((s) => s.trim()).filter(Boolean);
}

/**
 * Перевод под каждым английским предложением. Предложения перевода выравниваются по длине (монотонно,
 * группы 1–1, 2–1, 1–2): где в переводе два предложения слиты в одно, под обоими английскими стоит одна строка.
 */
export function alignTr(en: string[], tr: string[]): string[] {
  if (!en.length) return [];
  if (!tr.length) return en.map(() => '');
  if (en.length === tr.length) return tr.slice();
  const le = en.map((s) => s.length), lt = tr.map((s) => s.length);
  const k = lt.reduce((a, b) => a + b, 0) / le.reduce((a, b) => a + b, 0);
  const n = en.length, m = tr.length;
  const INF = Number.POSITIVE_INFINITY;
  const cost: number[][] = Array.from({ length: n + 1 }, () => Array(m + 1).fill(INF));
  const from: [number, number][][] = Array.from({ length: n + 1 }, () => Array(m + 1).fill([0, 0]));
  cost[0][0] = 0;
  const steps: [number, number, number][] = [[1, 1, 0], [2, 1, 0.15], [1, 2, 0.15]];
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= m; j++) {
      if (cost[i][j] === INF) continue;
      for (const [di, dj, pen] of steps) {
        if (i + di > n || j + dj > m) continue;
        const a = le.slice(i, i + di).reduce((x, y) => x + y, 0) * k;
        const b = lt.slice(j, j + dj).reduce((x, y) => x + y, 0);
        const c = cost[i][j] + Math.abs(a - b) / Math.max(a, b) + pen;
        if (c < cost[i + di][j + dj]) {
          cost[i + di][j + dj] = c;
          from[i + di][j + dj] = [i, j];
        }
      }
    }
  if (cost[n][m] === INF) return en.map(() => tr.join(' '));
  const out = Array<string>(n).fill('');
  for (let i = n, j = m; i > 0 || j > 0; ) {
    const [pi, pj] = from[i][j];
    const text = tr.slice(pj, j).join(' ');
    for (let x = pi; x < i; x++) out[x] = text;
    [i, j] = [pi, pj];
  }
  return out;
}

/** Реплика, готовая к показу: предложения и перевод под каждым. */
export interface ShownLine {
  p: number;
  sentences: string[];
  tr: string[];
}

export function prepare(lines: StoryLine[], parent: string): ShownLine[] {
  return lines.map((l) => {
    const sentences = sentencesEn(lineText(l));
    const t = typeof l[parent] === 'string' ? (l[parent] as string) : '';
    return { p: l.p, sentences, tr: alignTr(sentences, sentencesTr(t)) };
  });
}

/** Место в сказке: реплика r, предложение s. */
export interface Pos {
  r: number;
  s: number;
}
export const START: Pos = { r: 0, s: 0 };

export function nextPos(lines: ShownLine[], p: Pos): Pos | null {
  if (p.s + 1 < lines[p.r].sentences.length) return { r: p.r, s: p.s + 1 };
  return p.r + 1 < lines.length ? { r: p.r + 1, s: 0 } : null;
}

export function prevPos(lines: ShownLine[], p: Pos): Pos | null {
  if (p.s > 0) return { r: p.r, s: p.s - 1 };
  return p.r > 0 ? { r: p.r - 1, s: lines[p.r - 1].sentences.length - 1 } : null;
}

/** Сохранённое место, если оно ещё есть в сказке (текст мог поменяться), иначе начало. */
export function validPos(lines: ShownLine[], p: Pos | null | undefined): Pos {
  if (!p || !Number.isInteger(p.r) || !Number.isInteger(p.s)) return START;
  const l = lines[p.r];
  return l && p.s >= 0 && p.s < l.sentences.length ? { r: p.r, s: p.s } : START;
}

/** Слова для нажатия: латиница с апострофом внутри (it’s, beaver’s). */
export const WORD = /[A-Za-z]+(?:['’][A-Za-z]+)*/g;

/** Сколько слов (WORD) в каждом предложении: слово i реплики → предложение. */
export const wordCounts = (sentences: string[]) => sentences.map((s) => (s.match(WORD) ?? []).length);

export function sentenceOfWord(counts: number[], i: number): number {
  let n = 0;
  for (let s = 0; s < counts.length; s++) {
    n += counts[s];
    if (i < n) return s;
  }
  return counts.length - 1;
}

export const firstWordOf = (counts: number[], s: number) => counts.slice(0, s).reduce((a, b) => a + b, 0);

/** Какое слово звучит в момент t (с): последнее, чьё начало уже наступило (как в прототипе 29.11, −0,03 с). */
export function wordAt(wt: [number, number][], t: number): number {
  let i = -1;
  for (let j = 0; j < wt.length && t >= wt[j][0] - 0.03; j++) i = j;
  return i;
}

/** Рассказчик: content/stories/<lang>/<id>.voice.json (пишет tools/voice --story). */
export interface StoryVoiceLine {
  text: string;
  dur: number;
  /** Слова реплики по порядку WORD: [начало, конец], с от начала файла. */
  wt: [number, number][];
}
export interface StoryVoice {
  voiceId: string;
  modelId: string;
  l1?: Record<string, StoryVoiceLine>;
  l2?: Record<string, StoryVoiceLine>;
}
/** Файл реплики рассказчика: assets/stories/<id>/<lang>/l1_01.mp3. */
export const narrationUrl = (m: StoryMeta, level: Level, r: number) => `${m.images}/${m.lang}/l${level}_${String(r + 1).padStart(2, '0')}.mp3`;
/** Запись реплики, если она сделана по нынешнему тексту. */
export function narration(v: StoryVoice | null, level: Level, r: number, text: string): StoryVoiceLine | null {
  const e = v?.[`l${level}`]?.[String(r + 1).padStart(2, '0')];
  return e && e.text === text ? e : null;
}

/** Перевод слова из словаря сказки; притяжательное ’s и формы — по самому слову, потом без ’s. */
export function lookup(dict: StoryFile['dict'], word: string): [string, string] | null {
  const k = word.toLowerCase().replace(/’/g, "'");
  return dict[k] ?? (k.endsWith("'s") ? dict[k.slice(0, -2)] ?? null : null);
}

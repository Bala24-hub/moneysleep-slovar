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
  /** Размер картинки, px (кадры заданы в долях); по умолчанию 800×1200. */
  size?: [number, number];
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

/** Реплика, готовая к показу: предложения (биты) с кадром и перевод под каждым. */
export interface ShownLine {
  p: number;
  sentences: string[];
  /** Имя кадра картинки для каждого предложения (shots.json; без разметки — общий план wide). */
  shots: string[];
  tr: string[];
}

// ---------------------------------------------------------------- кадры (Дополнение 2, 10.12.2026)
/** Кадр: центр и ширина в долях картинки [cx, cy, w]. */
export type Frame = [number, number, number];
/** Бит — одно предложение реплики: слова считаются по пробелам (без «…»), авторская реплика склеена с цитатой. */
export interface Beat {
  firstWord: number;
  words: number;
  text: string;
  shot: string;
}
export interface StoryShots {
  /** Номер картинки → имя кадра → [cx, cy, w]. */
  frames: Record<string, Record<string, Frame>>;
  levels: Partial<Record<'l1' | 'l2', { replica: number; picture: number; beats: Beat[] }[]>>;
  effects?: {
    rain?: { heavy?: number[]; light?: number[] };
    /** Номер картинки → моргание: цвет век и глаза [cx, cy, rx, ry] в долях картинки. */
    blink?: Record<string, { lid: string; eyes: [number, number, number, number][] }>;
  };
}

/** Биты реплики, если они сходятся с текстом (иначе — своя разбивка, кадр wide). */
function beatsOf(shots: StoryShots | null | undefined, level: Level, r: number, text: string): Beat[] | null {
  const bs = shots?.levels[`l${level}`]?.[r]?.beats;
  return bs && bs.map((b) => b.text).join(' ') === text ? bs : null;
}

/**
 * Слова автора после прямой речи (Доп-5, решение Герхарда 10.12.2026): подлежащее и глагол речи, с возможным наречием —
 * «Mo said.», «she shouted loudly.», «said the owl.» — с большой или маленькой буквы. Такой кусок всегда остаётся с цитатой.
 */
const SPEECH = 'said|says|asked|asks|cried|cries|shouted|shouts|whispered|whispers|replied|replies|called|calls|added|adds|answered|answers|yelled|yells|exclaimed|exclaims|laughed|laughs|sighed|sighs|giggled|giggles';
const SUBJECT = "(?:the\\s+)?[a-z]+(?:['’]s)?";
export const AUTHOR_TAG = new RegExp(`^(?:${SUBJECT}\\s+(?:${SPEECH})|(?:${SPEECH})\\s+${SUBJECT})(?:\\s+[a-z]+ly)?[.!?…]?$`, 'i');
const endsWithQuote = (s: string) => /[”"’»]\s*$/.test(s);

/** Склеить слова автора с цитатой перед ними: один кусок, один кадр (кадр цитаты). */
export function glueAuthorTags(sentences: string[], shots: string[]): { sentences: string[]; shots: string[] } {
  const ss: string[] = [], sh: string[] = [];
  sentences.forEach((s, i) => {
    if (ss.length && endsWithQuote(ss[ss.length - 1]) && AUTHOR_TAG.test(s.trim())) ss[ss.length - 1] += ` ${s}`;
    else {
      ss.push(s);
      sh.push(shots[i]);
    }
  });
  return { sentences: ss, shots: sh };
}

export function prepare(lines: StoryLine[], parent: string, shots?: StoryShots | null, level: Level = 1): ShownLine[] {
  return lines.map((l, r) => {
    const text = lineText(l);
    const bs = beatsOf(shots, level, r, text);
    const raw = bs ? bs.map((b) => b.text) : sentencesEn(text);
    const { sentences, shots: sh } = glueAuthorTags(raw, bs ? bs.map((b) => b.shot) : raw.map(() => 'wide'));
    const t = typeof l[parent] === 'string' ? (l[parent] as string) : '';
    return { p: l.p, sentences, shots: sh, tr: alignTr(sentences, sentencesTr(t)) };
  });
}

/** Кадр картинки p по имени; нет такого — общий план. */
export function frameOf(shots: StoryShots | null | undefined, p: number, name: string): Frame {
  return shots?.frames[String(p)]?.[name] ?? [0.5, 0.5, 1];
}

/** Пропорция рамки, под которую размечены кадры shots.json (проба Доп-2: 672×840). */
export const SHOT_ASPECT = 0.8;

/**
 * Прямоугольник кадра в пикселях картинки (iw×ih) для рамки с пропорцией aspect (ширина/высота):
 * кадр всегда заполняет рамку. Рамка уже разметочной (0,8) — ширина кадра как задана, высота = ширина / пропорция;
 * рамка шире — высота кадра не меньше размеченной (главный объект не режется сверху и снизу), кадр шире заданного.
 * Не помещается в картинку — уменьшить; вылезает за край — прижать внутрь.
 */
export function frameRect(f: Frame, iw: number, ih: number, aspect: number): { x: number; y: number; w: number; h: number } {
  let w = Math.min(1, f[2]) * iw;
  let h = w / aspect;
  if (aspect > SHOT_ASPECT) {
    h = Math.min(ih, w / SHOT_ASPECT);
    w = h * aspect;
  }
  if (h > ih) {
    h = ih;
    w = h * aspect;
  }
  if (w > iw) {
    w = iw;
    h = w / aspect;
  }
  const x = Math.max(0, Math.min(iw - w, f[0] * iw - w / 2));
  const y = Math.max(0, Math.min(ih - h, f[1] * ih - h / 2));
  return { x, y, w, h };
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

/** Рассказчик: content/stories/<lang>/<id>.voice.json (пишет tools/voice --story, замедление — --rate). */
export interface StoryVoiceLine {
  text: string;
  dur: number;
  /** Слова реплики по порядку WORD: [начало, конец], с от начала файла. */
  wt: [number, number][];
}
type VoiceLevels = { l1?: Record<string, StoryVoiceLine>; l2?: Record<string, StoryVoiceLine> };
export interface StoryVoice extends VoiceLevels {
  voiceId: string;
  modelId: string;
  /** Замедленные копии (без смены высоты голоса): «0.85» → уровни; файлы — в папке <lang>/0.85/. */
  rates?: Record<string, VoiceLevels>;
  /** Скорость по умолчанию (Герхард 10.12.2026: 0,85); нет — 1,0. */
  rate?: string;
}
const no2 = (r: number) => String(r + 1).padStart(2, '0');

/** Файл реплики рассказчика: assets/stories/<id>/<lang>/l1_01.mp3, замедленный — …/<lang>/0.85/l1_01.mp3. */
export const narrationUrl = (m: StoryMeta, level: Level, r: number, rate = '1') =>
  `${m.images}/${m.lang}/${rate === '1' ? '' : `${rate}/`}l${level}_${no2(r)}.mp3`;
/** Запись реплики на скорости rate (по умолчанию — rate из файла), если она сделана по нынешнему тексту. */
export function narration(v: StoryVoice | null, level: Level, r: number, text: string, rate = v?.rate): { line: StoryVoiceLine; rate: string } | null {
  const base = v?.[`l${level}`]?.[no2(r)];
  if (!base || base.text !== text) return null;
  // замедленной копии нет (или она по старому тексту) — звучит исходная запись 1,0
  const slow = rate && rate !== '1' ? v?.rates?.[rate]?.[`l${level}`]?.[no2(r)] : undefined;
  return slow && slow.text === text ? { line: slow, rate: rate! } : { line: base, rate: '1' };
}

/** Перевод слова из словаря сказки; притяжательное ’s и формы — по самому слову, потом без ’s. */
export function lookup(dict: StoryFile['dict'], word: string): [string, string] | null {
  const k = word.toLowerCase().replace(/’/g, "'");
  return dict[k] ?? (k.endsWith("'s") ? dict[k.slice(0, -2)] ?? null : null);
}

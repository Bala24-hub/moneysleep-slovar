// Типы контента. Комнаты (content/rooms/*.json) общие для всех языков,
// пакеты (content/packs/<lang>/pack.json) — только тексты и аудио изучаемого языка.

export type Point = [number, number];
export type Poly = Point[];
export type Rect = [number, number, number, number]; // x, y, w, h в пикселях сцены

/** 1 — предметы (малыши 3+), 2 — детали предметов (дети постарше). */
export type Level = 1 | 2;

export interface SceneDef {
  image: string;
  /** Тот же кадр без предметов-слоёв (для этапа «Фразы»). */
  empty?: string;
  width: number;
  height: number;
  /** Крупный план: из какой сцены и из какого прямоугольника на неё «наезжаем». Глубина любая: кухня → холодильник → полка. */
  parent?: string;
  zoomFrom?: Rect;
  /**
   * Предмет родительской сцены, который открывает этот крупный план (на нём значок «есть детали»),
   * например kitchen.fridge → сцена kitchen.fridge.inside. Без opener крупный план открывается
   * нажатием на свои мелкие предметы (как «кухня → стол»).
   */
  opener?: string;
  /** С какого уровня сцена доступна (по умолчанию 1). */
  level?: Level;
}

export interface SpriteDef {
  scene: string;
  image: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WordDef {
  /** Постоянный id слова, например kitchen.fridge. Он же имя аудиофайла. */
  id: string;
  /** Основная сцена слова (там его спрашивают в «Проверке»). */
  scene: string;
  /** Уровень слова (по умолчанию 1). Детали — 2: freezer, shelf, burner, knob… */
  level?: Level;
  /** Зоны нажатия по сценам (полигоны в пикселях сцены). */
  zones: Record<string, Poly>;
  /** Виды фраз этапа «Фразы», например ["i_want"]. */
  phrases?: string[];
  /** Отдельный слой предмета (для полёта к Mo). */
  sprite?: SpriteDef;
}

/** Картинка-состояние предмета: слой поверх сцены (как вырезка чашки) или целый кадр сцены. */
export interface StateLayer {
  scene: string;
  image: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

/** Состояния предмета: холодильник closed/open, стол set/cleared… Смена состояния = смена картинки + звук. */
export interface ObjectStates {
  initial: string;
  values: string[];
  /** Картинки состояний; начальное обычно уже нарисовано на сцене. Пусто — картинку ещё ждём. */
  layers?: Record<string, StateLayer>;
  /** Звук смены состояния: assets/sfx/<имя>.mp3 */
  sfx?: Record<string, string>;
}

/** Предмет, который можно нажимать в действиях, но это не слово словаря (тряпка, кран). */
export interface PropDef {
  id: string;
  zones: Record<string, Poly>;
}

/**
 * Фраза-действие (метод TPR: команда → действие): «Open the fridge.»
 * id — постоянный (kitchen.open_fridge); текст и аудио — в пакете: action.<id>.
 */
export interface ActionDef {
  id: string;
  /** Слова, которые «используются во фразе» (второй значок в отчёте). */
  objects: string[];
  /** Что нажать: шаги по порядку, в шаге — любой из вариантов. [["plate"],["placemat"]] — два нажатия. */
  taps: string[][];
  /** Где выполняется (если не указано — сцена первого предмета). */
  scene?: string;
  /** Состояния до действия (иначе фраза сейчас не к месту). */
  requires?: Record<string, string>;
  /** Состояния после действия. */
  sets?: Record<string, string>;
  /** Парная фраза с тем же предметом — для шага «Сам» (проверяется глагол). */
  pair?: string;
  /** Фраза запускает цепочку (Time to clean up!). */
  chain?: string;
}

/**
 * Предложение текста-матрицы комнаты (рассказ Mo от первого лица со всеми словами и фразами комнаты).
 * Связи с словами/действиями не зависят от языка: по ним подсвечиваем предмет в наградном ролике,
 * выбираем пропуск (на слух — kid, пропущенное слово — reader).
 */
export interface MatrixSentence {
  /** matrix.<комната>.NN — id текста и аудио в пакете; целиком — matrix.<комната>.full */
  id: string;
  words: string[];
  actions?: string[];
}

/** Цепочка действий: «Time to clean up!» → clear → scrape → load → wipe → trash. */
export interface ChainDef {
  id: string;
  steps: string[];
}

export interface RoomDef {
  id: string;
  order: number;
  /** Иконка комнаты для отчёта родителям. */
  icon: string;
  start: string;
  scenes: Record<string, SceneDef>;
  /** Виды вопросов этапа «Проверка», например ["show_me", "where"]. */
  checkTypes: string[];
  words: WordDef[];
  stages: { phrases: { scene: string; choices: number } };
  states?: Record<string, ObjectStates>;
  props?: PropDef[];
  actions?: ActionDef[];
  chains?: ChainDef[];
  matrix?: MatrixSentence[];
}

export interface Line {
  text: string;
  /** Имя файла в audioDir (mp3 или m4a). Пусто — ещё не озвучено. */
  audio: string;
}

export interface PackWord extends Line {
  /** Форма для рамки «это …»: EN «a cup», DE «die Tasse», ES «la taza». */
  form: Line;
}

export interface Pack {
  lang: string;
  version: number;
  audioDir: string;
  /** Слово всегда пишется с артиклем (de-DE: der/die/das, es-419: el/la). Проверяет валидатор. */
  articles: string[];
  /** Артикли формы «это …» (es-419: un/una — «Esto es una taza»). Пусто — не проверяется. */
  formArticles: string[];
  words: Record<string, PackWord>;
  /** Целые фразы этапов «Проверка» и «Фразы»: check.<вид>.<id>, phrase.<вид>.<id>. */
  phrases: Record<string, Line>;
  /** Реплики Mo и куски ответа на ошибку. */
  mo: Record<string, Line>;
  /** Фразы-действия целиком: action.<id> → «Open the fridge.» */
  actions?: Record<string, Line>;
  /** Текст-матрица: по предложениям (matrix.<комната>.NN) и целиком (matrix.<комната>.full). */
  matrix?: Record<string, Line>;
  /** Ложные плитки для сборки предложений (reader): EN in/on/up/out. Не озвучиваются. */
  particles?: string[];
  /** Первый экран (content/start/scene.json, scene-land.json): слово зверя или предмета — голос Мо («A rabbit!», «The sun!») и подпись («a rabbit»). */
  start?: Record<string, Line & { label: string }>;
  /** Облачко Мо на карточке-поляне (iPad в ландшафте, «Hello! I'm Mo.»), без звука. */
  startHello?: string;
  /** Приветствие Мо на первом экране телефона (Доп-12): облачко и голос, один раз за запуск. */
  startGreet?: Line;
}

export interface LanguageDef {
  lang: string;
  /** Код флажка для выбора языка без слов. */
  flag: string;
}

export interface FreeRule {
  lang: string; // '*' = любой
  room: string; // '*' = любая
}

export interface Catalog {
  defaultLang: string;
  languages: LanguageDef[];
  rooms: string[];
  /** Сколько слов обещано всего (для отчёта «47 / 130»). */
  plannedWords: number;
  /** Что открыто без покупки. */
  free: FreeRule[];
}

// Загрузка сказок и место, где ребёнок остановился (IndexedDB, отдельно для каждой сказки и уровня).
import { json } from '../content/loader.ts';
import { getKv, setKv } from '../progress/db.ts';
import type { Level, Pos, StoryCatalog, StoryFile, StoryMeta, StoryShots, StoryVoice } from './story.ts';

let catalog: Promise<StoryCatalog> | null = null;
const files = new Map<string, Promise<StoryFile>>();

export function storyCatalog(): Promise<StoryCatalog> {
  return (catalog ??= json<StoryCatalog>('content/stories/catalog.json'));
}

export function storyFile(m: StoryMeta): Promise<StoryFile> {
  const k = `${m.lang}/${m.id}`;
  if (!files.has(k)) files.set(k, json<StoryFile>(`content/stories/${k}.json`));
  return files.get(k)!;
}

const voices = new Map<string, Promise<StoryVoice | null>>();

/** Тайминги рассказчика (если записан); нет файла — null: сказка без звука, листание по нажатию. */
export function storyVoice(m: StoryMeta): Promise<StoryVoice | null> {
  const k = `${m.lang}/${m.id}`;
  if (!voices.has(k)) voices.set(k, json<StoryVoice>(`content/stories/${k}.voice.json`).catch(() => null));
  return voices.get(k)!;
}

const shotsFiles = new Map<string, Promise<StoryShots | null>>();

/** Кадры и биты сказки (content/stories/<lang>/<id>.shots.json); нет файла — null: общий план, своя разбивка. */
export function storyShots(m: StoryMeta): Promise<StoryShots | null> {
  const k = `${m.lang}/${m.id}`;
  if (!shotsFiles.has(k)) shotsFiles.set(k, json<StoryShots>(`content/stories/${k}.shots.json`).catch(() => null));
  return shotsFiles.get(k)!;
}

const posKey = (id: string, level: Level) => `story.pos.${id}.${level}`;
const lastKey = (level: Level) => `story.last.${level}`;

/** Какую сказку открыть на уровне: последнюю открытую, иначе первую (для языка lang, если есть). */
export async function storyToOpen(level: Level, lang: string): Promise<StoryMeta> {
  const all = (await storyCatalog()).stories;
  const own = all.filter((s) => s.lang === lang);
  const list = own.length ? own : all;
  const last = await getKv<string | null>(lastKey(level), null);
  return list.find((s) => s.id === last) ?? list[0];
}

export const savedPos = (id: string, level: Level) => getKv<Pos | null>(posKey(id, level), null);

export async function savePos(id: string, level: Level, p: Pos): Promise<void> {
  await Promise.all([setKv(posKey(id, level), p), setKv(lastKey(level), id)]);
}

/** Первое приветствие Мо (mo.hello) — в начале самой первой сказки при самом первом запуске. */
export const helloDone = () => getKv<boolean>('story.helloDone', false);
export const setHelloDone = () => setKv('story.helloDone', true);

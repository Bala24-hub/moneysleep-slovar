// Загрузка сказок и место, где ребёнок остановился (IndexedDB, отдельно для каждой сказки и уровня).
import { json } from '../content/loader.ts';
import { getKv, setKv } from '../progress/db.ts';
import type { Level, Pos, StoryCatalog, StoryFile, StoryMeta } from './story.ts';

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

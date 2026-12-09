// Подсказки на экранах: ключ экрана → запись Мо на изучаемом языке, потом отдельная запись голосом на языке
// родителя. Родительская звучит первые parentPlays заходов на экран (счётчик в IndexedDB), дальше только Мо.
// Пока записей нет (audio: null), подсказка молчит: без пауз и пустых кнопок.
import type { AudioEngine, Segment } from '../audio/engine.ts';
import { getKv, setKv } from '../progress/db.ts';
import { json, url } from './loader.ts';

export type HintKey = 'hint.story' | 'hint.story_end' | 'hint.yard' | 'hint.rooms' | 'hint.room';
export const HINT_KEYS: readonly HintKey[] = ['hint.story', 'hint.story_end', 'hint.yard', 'hint.rooms', 'hint.room'];

export interface HintRecord {
  text: string;
  /** Путь к mp3 от корня или null, пока записи нет. */
  audio: string | null;
}

export interface HintsFile {
  parentPlays: number;
  hints: Record<string, Record<string, HintRecord>>;
}

/** Что прозвучит на этом заходе. shown — сколько раз уже звучала родительская запись этого экрана. */
export function planHint(f: HintsFile, key: HintKey, learn: string, parent: string, shown: number): { segs: Segment[]; parent: boolean } {
  const h = f.hints[key] ?? {};
  const segs: Segment[] = [];
  const a = h[learn];
  if (a?.audio) segs.push({ url: url(a.audio), text: a.text });
  const b = h[parent];
  const withParent = !!b?.audio && shown < f.parentPlays;
  if (withParent) segs.push({ url: url(b.audio!), text: b.text });
  return { segs, parent: withParent };
}

const KV = 'hintParentPlays';

export class Hints {
  private f: HintsFile;
  private shown: Record<string, number>;
  private learn: string;
  private parent: string;

  constructor(f: HintsFile, shown: Record<string, number>, learn: string, parent: string) {
    this.f = f;
    this.shown = shown;
    this.learn = learn;
    this.parent = parent;
  }

  static async load(learn: string, parent: string): Promise<Hints> {
    const [f, shown] = await Promise.all([
      json<HintsFile>('content/hints.json').catch((): HintsFile => ({ parentPlays: 0, hints: {} })),
      getKv<Record<string, number>>(KV, {}),
    ]);
    return new Hints(f, shown, learn, parent);
  }

  /** Заход на экран: сыграть подсказку (если есть записи). false — ничего не прозвучало или прервано. */
  async play(audio: AudioEngine, key: HintKey): Promise<boolean> {
    const { segs, parent } = planHint(this.f, key, this.learn, this.parent, this.shown[key] ?? 0);
    if (!segs.length) return false;
    if (parent) {
      this.shown = { ...this.shown, [key]: (this.shown[key] ?? 0) + 1 };
      void setKv(KV, this.shown);
    }
    return audio.play(segs);
  }
}

// Состояние приложения и смена экранов.
import type { AudioEngine } from './audio/engine.ts';
import type { Hints } from './content/hints.ts';
import type { Content } from './content/loader.ts';
import type { Speech } from './content/speech.ts';
import type { MyHome } from './meta/myhome.ts';
import type { LevelMode } from './progress/levels.ts';
import type { Progress } from './progress/store.ts';

export interface Screen {
  el: HTMLElement;
  destroy(): void;
  /** Вызывается после вставки в DOM и при изменении размера окна. */
  layout?(): void;
}

export interface App {
  root: HTMLElement;
  audio: AudioEngine;
  content: Content;
  speech: Speech;
  progress: Progress;
  /** Подписи на картинках (отключаются в родительской части). */
  captions: boolean;
  /** Переключатель родителей «малыш / постарше»; auto — уровень 2 по успехам. */
  levelMode: LevelMode;
  /** Мета-игра Мо: глава 1 «My Home» (монеты, желания). */
  meta: MyHome;
  /** Подсказки на экранах: Мо на изучаемом языке, потом голос на языке родителя (первые 3 захода). */
  hints: Hints;
  show(screen: Screen, opts?: ShowOptions): void;
  /** Последнее касание — для подсчёта минут в день. */
  touched(): void;
}

export interface ShowOptions {
  /** Длительность плавного появления, мс (по умолчанию 320). */
  fadeMs?: number;
}

export function createShow(root: HTMLElement) {
  let cur: Screen | null = null;
  const onResize = () => cur?.layout?.();
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', () => setTimeout(onResize, 300));
  return (next: Screen, opts: ShowOptions = {}) => {
    const prev = cur;
    cur = next;
    next.el.classList.add('screen-in');
    if (opts.fadeMs != null) next.el.style.animation = `fade-in ${opts.fadeMs}ms linear both`;
    root.append(next.el);
    next.layout?.();
    if (prev) {
      // с fadeMs новый экран проявляется поверх старого, а старый не гаснет (без тёмного провала)
      if (opts.fadeMs == null) prev.el.classList.add('screen-out');
      else prev.el.style.pointerEvents = 'none';
      setTimeout(() => {
        prev.destroy();
        prev.el.remove();
      }, Math.max(320, opts.fadeMs ?? 0));
    }
  };
}

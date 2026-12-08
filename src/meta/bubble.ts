// Пузырь Мо: показывается вместе со звуком реплики и прячется после неё. Постоянно не висит.
import type { App } from '../app.ts';
import { h } from '../ui/dom.ts';
import { A, SPK } from './base.ts';
import type { Line } from './myhome.ts';

const known = new Map<string, Promise<boolean>>();
/** Есть ли файл (для необязательных звуковых эффектов sfx_<id>.mp3). */
export function audioExists(path: string): Promise<boolean> {
  let p = known.get(path);
  if (!p) {
    p = fetch(A(path), { method: 'HEAD' }).then((r) => r.ok && !(r.headers.get('content-type') ?? '').includes('text/html'), () => false);
    known.set(path, p);
  }
  return p;
}

export interface Anchor {
  /** Куда смотрит хвостик пузыря (кадр 393×760). */
  x: number;
  y: number;
}

export class Bubble {
  private el: HTMLElement | null = null;
  private token = 0;

  constructor(private host: HTMLElement, private app: App) {}

  /** Показать реплику и проиграть её звук (перед ним — эффект, если файл есть). Ждёт конца звука. */
  async say(line: Line, at: Anchor, opts: { sfx?: string } = {}): Promise<void> {
    const my = ++this.token;
    this.app.audio.unlock();
    this.show(line.text, at);
    const segs = [];
    if (opts.sfx && (await audioExists(opts.sfx))) segs.push({ url: A(opts.sfx), text: '' });
    segs.push({ url: A(line.audio), text: line.text });
    await this.app.audio.play(segs);
    if (my !== this.token) return;
    await new Promise((r) => setTimeout(r, 700));
    if (my === this.token) this.hide();
  }

  show(text: string, at: Anchor) {
    this.el?.remove();
    const el = h('div', { class: 'mh-bub mh-bub2 pop', html: `${SPK}<span>${text}</span>` });
    this.host.append(el);
    // по ширине текста, не шире кадра; хвостик над точкой
    const w = Math.min(330, el.offsetWidth);
    const left = Math.max(10, Math.min(393 - 10 - w, at.x - 40));
    Object.assign(el.style, { left: `${left}px`, top: `${at.y - el.offsetHeight - 10}px` });
    el.style.setProperty('--tail', `${Math.max(16, Math.min(w - 26, at.x - left - 7))}px`);
    this.el = el;
  }

  hide() {
    this.token++;
    this.el?.remove();
    this.el = null;
  }
}

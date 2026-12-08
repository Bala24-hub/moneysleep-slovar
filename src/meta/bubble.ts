// Пузырь Мо: показывается вместе со звуком реплики и прячется после неё. Постоянно не висит.
import type { App } from '../app.ts';
import { h } from '../ui/dom.ts';
import { MoTalker, loadTrack } from '../ui/mo-talk.ts';
import { A, SPK } from './base.ts';
import type { Gesture, Line } from './myhome.ts';

/** Жест (и стоящий Мо) держится после голоса ещё столько, рот уже закрыт. */
const HOLD_MS = 250;

export interface Anchor {
  /** Куда смотрит хвостик пузыря (кадр 393×760). */
  x: number;
  y: number;
}

export class Bubble {
  private el: HTMLElement | null = null;
  private token = 0;
  private talker: MoTalker;

  constructor(private host: HTMLElement, private app: App) {
    this.talker = new MoTalker(app.audio);
  }

  /**
   * Реплика Мо: сначала звуковой эффект (если файл есть), затем голос; пузырь появляется вместе с голосом,
   * не раньше, и прячется после него. Ждёт конца звука.
   * mo — картинка Мо в покое: на время голоса его место занимает стоящий Мо с ртом по дорожке рта, с жестом gesture
   * (жест начинается с голосом, не с эффектом, и держится до конца реплики и ещё 0,25 с).
   */
  async say(line: Line, at: Anchor, opts: { sfx?: string; mo?: HTMLImageElement; gesture?: Gesture | null } = {}): Promise<void> {
    const my = ++this.token;
    this.app.audio.unlock();
    this.talker.end();
    this.el?.remove();
    this.el = null;
    const segs = [];
    if (opts.sfx) segs.push({ url: A(opts.sfx), text: '' });
    const voiceUrl = A(line.audio);
    segs.push({ url: voiceUrl, text: line.text });
    const voice = segs.length - 1;
    const track = opts.mo ? loadTrack(voiceUrl) : null;
    await this.app.audio.play(segs, (i) => {
      if (i !== voice || my !== this.token) return;
      this.show(line.text, at);
      if (opts.mo && track) this.talker.begin(opts.mo, voiceUrl, track, opts.gesture ?? null);
    });
    if (my === this.token) this.talker.end(HOLD_MS);
    if (my !== this.token) return;
    await new Promise((r) => setTimeout(r, 700));
    if (my === this.token) this.hide();
  }

  /** Только звуковой эффект (монета без реплики). */
  async effect(path?: string): Promise<void> {
    ++this.token;
    this.talker.end();
    this.app.audio.unlock();
    this.el?.remove();
    this.el = null;
    if (path) await this.app.audio.play([{ url: A(path), text: '' }]);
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
    this.talker.end();
    this.el?.remove();
    this.el = null;
  }
}

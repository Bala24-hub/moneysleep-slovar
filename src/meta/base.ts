// Общее для экранов главы «My Home»: холст 393×760, шапка, иконки.
import type { App, Screen } from '../app.ts';
import { url } from '../content/loader.ts';
import { h, onTap } from '../ui/dom.ts';
import './myhome.css';

export const W = 393;
export const H = 760;
export const A = (p: string) => url(p);
export const img = (src: string, style: string, cls = '') => `<img class="mh-im${cls ? ' ' + cls : ''}" src="${A(src)}" alt="" draggable="false" style="${style}">`;

export const BACK = '<svg viewBox="0 0 24 24"><path d="M14.5 5.5L8 12l6.5 6.5"/></svg>';
export const SPK = '<svg viewBox="0 0 20 20"><path d="M3 7.5h3.2L11 3.6v12.8l-4.8-3.9H3z"/><path d="M13.5 6.8a4.5 4.5 0 0 1 0 6.4" fill="none" stroke="#1f6bff" stroke-width="1.8" stroke-linecap="round"/></svg>';
export const PLAY = '<svg viewBox="0 0 16 16"><path d="M3 1.2l11.5 6.8L3 14.8z"/></svg>';
export const NEXT = '<svg viewBox="0 0 16 16" style="width:20px;height:20px"><path d="M5.5 2.5L11 8l-5.5 5.5" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export const CHECK = '<svg viewBox="0 0 16 16"><path d="M3 8.5l3.2 3.2L13 4.8"/></svg>';

/** Холст 393×760 вписывается в экран: на телефоне шириной 393 в портрете — один к одному. */
export abstract class MetaScreen implements Screen {
  el: HTMLElement;
  protected scr: HTMLDivElement;

  constructor(protected app: App) {
    this.scr = h('div', { class: 'mh-scr' });
    this.el = h('div', { class: 'screen mh' }, this.scr);
  }

  layout() {
    const vw = window.innerWidth, vh = window.innerHeight;
    const s = Math.min(vw / W, vh / H);
    this.scr.style.transform = `translate(${(vw - W * s) / 2}px, ${(vh - H * s) / 2}px) scale(${s})`;
  }

  /** Шапка: «назад», логотип, монеты на текущее желание. */
  protected header(coins: number, onBack: () => void): HTMLElement {
    const back = h('button', { class: 'mh-rb', 'aria-label': 'back', html: BACK });
    onTap(back, () => {
      this.app.touched();
      onBack();
    });
    return h('div', { class: 'mh-hd' }, back,
      h('span', { class: 'mh-lg', html: 'MONEY <b>SLEEP</b><i>.</i>' }),
      h('span', { class: 'mh-cnt', html: `<u>M</u>${coins}` }));
  }

  destroy() {}
}


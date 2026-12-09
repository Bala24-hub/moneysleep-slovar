// Карта «My Journey» и переход карта → экран желания (handoff shot31.py: камера стоит, ничего не масштабируется).
import type { App } from '../app.ts';
import { dayOf } from '../progress/dates.ts';
import { h, onTap, playClass } from '../ui/dom.ts';
import { A, MetaScreen, img } from './base.ts';
import { CHAPTER1, LINES, gestureOf, helloToday, houseImage } from './myhome.ts';
import { Bubble } from './bubble.ts';
import { openWish } from './wish.ts';

// ---------------------------------------------------------------- карта «My Journey»
const P: [number, number][] = [[116, 478], [176, 444], [188, 402], [310, 386], [318, 334]];

function mapSvg(): string {
  let s = '<svg class="mh-lay" viewBox="0 0 393 760" style="z-index:0"><ellipse cx="96" cy="460" rx="60" ry="13" fill="#b3db86"/><ellipse cx="96" cy="457" rx="60" ry="13" fill="#c9ec9c"/><ellipse cx="318" cy="313" rx="58" ry="12" fill="#b3db86"/><ellipse cx="318" cy="310" rx="58" ry="12" fill="#c9ec9c"/></svg>';
  s += '<svg class="mh-lay" viewBox="0 0 393 760" style="z-index:2"><defs><filter id="mh-bm"><feGaussianBlur stdDeviation="3"/></filter></defs>';
  for (const d of ['M116 478 C150 478, 190 470, 176 444', 'M176 444 C150 424, 150 410, 188 402', 'M188 402 C240 400, 290 404, 310 386', 'M310 386 C350 372, 250 352, 318 334'])
    s += `<path d="${d}" fill="none" stroke="#e6e8f2" stroke-width="20" stroke-linecap="round"/>`;
  let [x, y] = P[0];
  s += `<ellipse cx="${x}" cy="${y + 3}" rx="40" ry="21" fill="#ffd95a" opacity=".42"/><ellipse cx="${x}" cy="${y + 6}" rx="29" ry="14.5" fill="#ffe9a3"/><ellipse cx="${x}" cy="${y}" rx="29" ry="14.5" fill="#fff"/><ellipse cx="${x}" cy="${y}" rx="23" ry="11.5" fill="#1f6bff"/><text x="${x}" y="${y + 6}" text-anchor="middle" font-family="Inter" font-weight="800" font-size="17" fill="#fff">1</text>`;
  for (const i of [1, 2]) {
    [x, y] = P[i];
    s += `<ellipse cx="${x}" cy="${y + 6}" rx="27" ry="13.5" fill="#d5d9ea"/><ellipse cx="${x}" cy="${y}" rx="27" ry="13.5" fill="#f1f3fa"/><text x="${x}" y="${y + 6}" text-anchor="middle" font-family="Inter" font-weight="800" font-size="16" fill="#5d6aa0">${i + 1}</text>`;
  }
  for (const i of [3, 4]) {
    [x, y] = P[i];
    s += `<ellipse cx="${x}" cy="${y + 6}" rx="27" ry="13.5" fill="#d5d9ea"/><ellipse cx="${x}" cy="${y}" rx="27" ry="13.5" fill="#eef0f8"/><g transform="translate(${x - 6} ${y - 8})" fill="#6f7cab"><rect x="0" y="6" width="12" height="10" rx="2.5"/><path d="M2.5 6V4.5a3.5 3.5 0 0 1 7 0V6" fill="none" stroke="#6f7cab" stroke-width="2.2"/></g>`;
  }
  return s + '<ellipse cx="53" cy="514" rx="29" ry="5" fill="#28408c" opacity=".16" filter="url(#mh-bm)"/></svg>';
}

function steps(): string {
  let s = '<div class="mh-jr"><b>My Journey</b><svg viewBox="0 0 361 46">';
  [150, 196, 242, 288, 334].forEach((x, i) => {
    if (i < 4) s += `<path d="M${x + 12} 23h22" stroke="#cfd5ea" stroke-width="3"/>`;
    s += i === 0
      ? `<circle cx="${x}" cy="23" r="14" fill="#fff" stroke="#9cc0ff" stroke-width="3"/><circle cx="${x}" cy="23" r="10.5" fill="#1f6bff"/>`
      : `<circle cx="${x}" cy="23" r="11" fill="#c3cae6"/>`;
    s += `<text x="${x}" y="27.5" text-anchor="middle" font-family="Inter" font-weight="800" font-size="12.5" fill="#fff">${i + 1}</text>`;
  });
  return s + '</svg></div>';
}

// позы Мо для перехода: шесть картинок на одном холсте 512×512 (handoff shot31.py)
const POSES = ['stand', 'wave_a', 'wave_b', 'crouch', 'jump', 'land'] as const;
const PS = (76 / 822) * 1024;
const PTOP = 516.5 - (936 / 1024) * PS;
const PLEFT = 53 - (509 / 1024) * PS;

/** Поза и трансформация Мо в момент t (с) — как в shot31.py. */
export function moAt(t: number): { pose: (typeof POSES)[number]; tr: string } {
  if (t >= 1.0 && t < 3.0) {
    const k = Math.floor((t - 1.0) / 0.25);
    const u = ((t - 1.0) % 0.25) / 0.25;
    return { pose: k % 2 === 0 ? 'wave_a' : 'wave_b', tr: `rotate(${((k % 2 === 0 ? 2 : -2) * Math.sin(Math.PI * u)).toFixed(2)}deg)` };
  }
  if (t >= 4.3 && t < 4.58) return { pose: 'crouch', tr: `scaleY(${(1 - 0.07 * Math.sin((Math.PI * (t - 4.3)) / 0.28)).toFixed(3)})` };
  if (t >= 4.58 && t < 5.14) return { pose: 'jump', tr: `translateY(${(-24 * Math.sin((Math.PI * (t - 4.58)) / 0.56)).toFixed(1)}px)` };
  if (t >= 5.14 && t < 5.8) return { pose: 'land', tr: `scaleY(${(1 - 0.06 * Math.sin(Math.PI * Math.min(1, (t - 5.14) / 0.2))).toFixed(3)})` };
  return { pose: 'stand', tr: 'none' };
}

/** Мигание точки 1: с 0,9 с пять раз, цикл 0,96 с — вспышка диска и расходящееся жёлтое кольцо. */
export function pulseAt(t: number): { rx: number; ry: number; ring: number; flash: number } {
  const u = t - 0.9;
  if (u >= 0 && u < 4.8) {
    const k = (u % 0.96) / 0.8;
    if (k < 1) return { rx: 30 + 28 * k, ry: 15 + 14 * k, ring: 0.95 * (1 - k), flash: 0.65 * Math.max(0, 1 - 2.2 * k) };
  }
  return { rx: 30, ry: 15, ring: 0, flash: 0 };
}

/**
 * Нажатие на счётчик монет: мир Мо (карта My Journey) открывается после первой заработанной монеты;
 * до неё счётчик только покачивается (решение Герхарда 09.12.2026).
 */
export function openWorld(app: App, counter: Element) {
  app.touched();
  if (app.meta.state.earned > 0) app.show(new MapScreen(app));
  else void playClass(counter, 'nope', 450);
}

export const T_VOICE = 0.6;
export const T_FADE0 = 5.9;
export const T_FADE1 = 6.3;

export class MapScreen extends MetaScreen {
  private raf = 0;
  private moStatic: HTMLImageElement;
  private bubble: Bubble;

  constructor(app: App) {
    super(app);
    const st = app.meta.state;
    const ch = CHAPTER1;
    this.bubble = new Bubble(this.scr, app);
    const map = h('div', { class: 'mh-map', html: mapSvg()
      + img(houseImage(st.bought.map((b) => b.id)), 'left:52px;top:375px;width:90px;z-index:1')
      + img('assets/myhome/castle.webp', 'left:273px;top:216px;width:90px;z-index:1')
      + img('assets/myhome/flag_star.webp', 'left:170px;top:340px;width:42px;z-index:3')
      + img('assets/myhome/mo_wave.webp', 'left:18px;top:440px;width:70px;z-index:3', 'mh-mo') });
    this.moStatic = map.querySelector('.mh-mo') as HTMLImageElement;
    const enter = h('button', { class: 'mh-en', html: '<svg viewBox="0 0 16 16"><path d="M3 1.5l11 6.5-11 6.5z"/></svg>Enter' });
    onTap(enter, () => void this.enter());
    const card = h('div', { class: 'mh-card' },
      h('div', { html: `<small>You are here!</small><b>${ch.number}. ${ch.title}</b><em>${ch.mapSub}</em>` }), enter);
    // «‹» — на первый экран (решение Герхарда 09.12.2026: приложение с карты не открывается)
    this.scr.append(map, this.header(st.coins, () => void this.toFirst()), h('div', { html: steps() }).firstElementChild!, card);
    void this.hello();
  }

  /** Первый вход за день: «Hello! Let's play.» — пузырь над Мо (место на согласовании). */
  private async hello() {
    const r = helloToday(this.app.meta.state, dayOf());
    if (!r.say) return;
    await this.app.meta.set(r.s);
    await this.bubble.say(LINES.hello, { x: 53, y: 432 }, { mo: this.moStatic, gesture: gestureOf(LINES.hello) });
  }

  private async toFirst() {
    const { FirstScreen } = await import('../screens/first.ts');
    this.app.show(new FirstScreen(this.app));
  }

  /** Переход карта → экран желания: камера стоит, ничего не масштабируется (handoff shot31.py). */
  private async enter() {
    if (this.el.classList.contains('mh-busy')) return;
    this.app.touched();
    this.app.audio.unlock();
    this.el.classList.add('mh-busy');
    this.bubble.hide();
    // позы Мо поверх статичной картинки
    const poses = new Map<string, HTMLImageElement>();
    for (const n of POSES) {
      const im = h('img', { class: 'mh-im', src: A(`assets/myhome/p_${n}.webp`), alt: '', style: `left:${PLEFT.toFixed(1)}px;top:${PTOP.toFixed(1)}px;width:${PS.toFixed(1)}px;z-index:3;opacity:0;transform-origin:50% 91.4%` });
      poses.set(n, im);
      this.moStatic.after(im);
    }
    this.moStatic.style.display = 'none';
    const fx = h('div', { html: '<svg class="mh-lay" viewBox="0 0 393 760" style="z-index:5"><ellipse id="mh-pr" cx="116" cy="480" rx="30" ry="15" fill="none" stroke="#ffc21a" stroke-width="5" opacity="0"/><ellipse id="mh-pf" cx="116" cy="478" rx="23" ry="11.5" fill="#fff" opacity="0"/></svg>' }).firstElementChild!;
    this.scr.querySelector('.mh-map')!.append(fx);
    const R = fx.querySelector('#mh-pr')!, F = fx.querySelector('#mh-pf')!;
    // заранее загружаем голос и картинки экрана желания
    const voice = A(CHAPTER1.pointAudio);
    void this.app.audio.load(voice);
    const wish = openWish(this.app);
    const t0 = performance.now();
    let voiced = false;
    let shown = false;
    const frame = () => {
      const t = (performance.now() - t0) / 1000;
      const m = moAt(t);
      for (const [n, im] of poses) {
        im.style.opacity = n === m.pose ? '1' : '0';
        if (n === m.pose) im.style.transform = m.tr;
      }
      const p = pulseAt(t);
      R.setAttribute('rx', String(p.rx));
      R.setAttribute('ry', String(p.ry));
      R.setAttribute('opacity', String(p.ring));
      F.setAttribute('opacity', String(p.flash));
      if (!voiced && t >= T_VOICE) {
        voiced = true;
        void this.app.audio.play([{ url: voice, text: '' }]);
      }
      if (!shown && t >= T_FADE0) {
        shown = true;
        this.app.show(wish, { fadeMs: (T_FADE1 - T_FADE0) * 1000 });
      }
      if (t < T_FADE1 + 0.1) this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.bubble.hide();
  }
}


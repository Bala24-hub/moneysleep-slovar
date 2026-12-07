// Глава 1 «My Home»: карта «My Journey», экран желания, выбор и переход карта → желание.
// Вёрстка — по утверждённым эталонам (handoff screens/ и reference/mock23.html), холст 393×760.
// Весь текст на этих экранах английский.
import type { App, Screen } from '../app.ts';
import { url } from '../content/loader.ts';
import { firstOpenStage } from '../progress/stages.ts';
import { RoomScreen } from '../screens/room.ts';
import { h, onTap } from '../ui/dom.ts';
import { CHAPTER1, allDone, houseImage, isComplete, offer, wishDef, wishNumber, type MyHomeState } from './myhome.ts';
import './myhome.css';

const W = 393;
const H = 760;
const A = (p: string) => url(p);
const img = (src: string, style: string, cls = '') => `<img class="mh-im${cls ? ' ' + cls : ''}" src="${A(src)}" alt="" draggable="false" style="${style}">`;

const BACK = '<svg viewBox="0 0 24 24"><path d="M14.5 5.5L8 12l6.5 6.5"/></svg>';
const SPK = '<svg viewBox="0 0 20 20"><path d="M3 7.5h3.2L11 3.6v12.8l-4.8-3.9H3z"/><path d="M13.5 6.8a4.5 4.5 0 0 1 0 6.4" fill="none" stroke="#1f6bff" stroke-width="1.8" stroke-linecap="round"/></svg>';
const PLAY = '<svg viewBox="0 0 16 16"><path d="M3 1.2l11.5 6.8L3 14.8z"/></svg>';
const NEXT = '<svg viewBox="0 0 16 16" style="width:20px;height:20px"><path d="M5.5 2.5L11 8l-5.5 5.5" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHECK = '<svg viewBox="0 0 16 16"><path d="M3 8.5l3.2 3.2L13 4.8"/></svg>';

/** Холст 393×760 вписывается в экран: на телефоне шириной 393 в портрете — один к одному. */
abstract class MetaScreen implements Screen {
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

export const T_VOICE = 0.6;
export const T_FADE0 = 5.9;
export const T_FADE1 = 6.3;

export class MapScreen extends MetaScreen {
  private raf = 0;
  private moStatic: HTMLImageElement;

  constructor(app: App) {
    super(app);
    const st = app.meta.state;
    const ch = CHAPTER1;
    const map = h('div', { class: 'mh-map', html: mapSvg()
      + img(houseImage(st), 'left:52px;top:375px;width:90px;z-index:1')
      + img('assets/myhome/castle.webp', 'left:273px;top:216px;width:90px;z-index:1')
      + img('assets/myhome/flag_star.webp', 'left:170px;top:340px;width:42px;z-index:3')
      + img('assets/myhome/mo_wave.webp', 'left:18px;top:440px;width:70px;z-index:3', 'mh-mo') });
    this.moStatic = map.querySelector('.mh-mo') as HTMLImageElement;
    const enter = h('button', { class: 'mh-en', html: '<svg viewBox="0 0 16 16"><path d="M3 1.5l11 6.5-11 6.5z"/></svg>Enter' });
    onTap(enter, () => void this.enter());
    const card = h('div', { class: 'mh-card' },
      h('div', { html: `<small>You are here!</small><b>${ch.number}. ${ch.title}</b><em>${ch.mapSub}</em>` }), enter);
    this.scr.append(map, this.header(st.coins, () => void this.toRooms()), h('div', { html: steps() }).firstElementChild!, card);
  }

  private async toRooms() {
    const { HomeScreen } = await import('../screens/home.ts');
    this.app.show(new HomeScreen(this.app));
  }

  /** Переход карта → экран желания: камера стоит, ничего не масштабируется (handoff shot31.py). */
  private async enter() {
    if (this.el.classList.contains('mh-busy')) return;
    this.app.touched();
    this.app.audio.unlock();
    this.el.classList.add('mh-busy');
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
  }
}

// ---------------------------------------------------------------- экран желания
function rays(cx: number, cy: number): string {
  let r = '';
  for (const [ang, a, b] of [[-160, 34, 58], [-125, 36, 64], [-92, 34, 58]] as const) {
    const t = (ang * Math.PI) / 180;
    r += `<line x1="${(cx + a * Math.cos(t)).toFixed(1)}" y1="${(cy + a * Math.sin(t)).toFixed(1)}" x2="${(cx + b * Math.cos(t)).toFixed(1)}" y2="${(cy + b * Math.sin(t)).toFixed(1)}" stroke="#ffd23a" stroke-width="9" stroke-linecap="round"/>`;
  }
  return r;
}

export class WishScreen extends MetaScreen {
  private bub: HTMLElement | null = null;
  private bubTimer = 0;

  constructor(app: App) {
    super(app);
    const st = app.meta.state;
    if (st.wish) this.build(st);
    else this.scr.append(...this.allDoneView(st));
  }

  private build(st: MyHomeState) {
    const w = wishDef(st.wish!);
    const done = isComplete(st);
    const n = wishNumber(st);
    const tt = h('div', { class: 'mh-tt', html: `<h1>${n}. ${w.title}</h1><p>${done ? w.doneSub : w.sub}</p>` });
    const scene = this.scene(st, done);
    // ряд монет
    const coins = done ? w.price : st.coins;
    const circles = (k: number, total: number) => Array.from({ length: total }, (_, i) => `<i class="${i < k ? 'on' : ''}">${i < k && total <= 5 ? 'M' : ''}</i>`).join('');
    const cn = h('div', { class: 'mh-cn', html: (w.price <= 5 ? circles(coins, w.price) : `<span class="mh-c2">${circles(coins, w.price)}</span>`) + `<s></s><em>${coins} of ${w.price}</em>` });
    const btn = h('button', { class: 'mh-pl', html: done ? `Next${NEXT}` : `${PLAY}Play` });
    onTap(btn, () => (done ? void this.next() : this.play()));
    const tiles = offer(st);
    const ws = h('div', { class: 'mh-ws', html: `<b>Next: you choose!</b><div>${tiles.map((id) => {
      const d = wishDef(id);
      return `<span><img src="${A(d.image)}" alt=""><em class="mh-pr"><u></u>${d.price}</em></span>`;
    }).join('')}</div>` });
    this.scr.append(this.header(st.coins, () => this.app.show(new MapScreen(this.app))), tt, ...scene, cn, btn);
    if (tiles.length) this.scr.append(ws);
    if (done && w.doneBubble) this.showBubble(w.doneBubble, 0);
  }

  /** Сцена: зелёный овал, дом, купленное на своих местах, текущее желание бледное, Мо. */
  private scene(st: MyHomeState, done: boolean): HTMLElement[] {
    const cur = st.wish ? wishDef(st.wish) : null;
    const isHouse = st.wish === 'house';
    const happy = done || !st.wish;
    let r = '';
    if (done && cur) r = isHouse ? rays(196, 226) : rays(cur.slot.left + cur.slot.width / 2, cur.slot.top + 4);
    const lay = h('div', { html: `<svg class="mh-lay" viewBox="0 0 393 760"><defs><filter id="mh-bl"><feGaussianBlur stdDeviation="3"/></filter></defs><ellipse cx="196.5" cy="371" rx="172" ry="36" fill="#b3db86"/><ellipse cx="196.5" cy="366" rx="172" ry="36" fill="#c9ec9c"/><ellipse cx="262" cy="370" rx="100" ry="12" fill="#5f9a36" opacity=".28" filter="url(#mh-bl)"/><ellipse cx="93" cy="371" rx="34" ry="6" fill="#5f9a36" opacity=".3" filter="url(#mh-bl)"/>${r}</svg>` }).firstElementChild as HTMLElement;
    const els: HTMLElement[] = [lay];
    const house = h('img', { class: 'mh-im mh-tap', src: A(houseImage(st)), alt: '', draggable: 'false', style: 'left:152px;top:179px;width:204px;z-index:1' });
    if (!isHouse || done) onTap(house, () => this.say(wishDef('house').phrase));
    els.push(house);
    // купленное (кроме дома) — в цвете на своих местах; текущее — бледное, пока не накоплено
    for (const b of st.bought) {
      if (b.id === 'house') continue;
      const d = wishDef(b.id);
      const el = h('img', { class: 'mh-im mh-tap', src: A(d.image), alt: '', draggable: 'false', style: `left:${d.slot.left}px;top:${d.slot.top}px;width:${d.slot.width}px;z-index:${d.slot.z ?? 2}` });
      onTap(el, () => this.say(d.phrase));
      els.push(el);
    }
    if (cur && !isHouse) els.push(h('img', { class: 'mh-im', src: A(done ? cur.image : cur.pale), alt: '', draggable: 'false', style: `left:${cur.slot.left}px;top:${cur.slot.top}px;width:${cur.slot.width}px;z-index:${cur.slot.z ?? 2}` }));
    const [mw, mh] = happy ? [92, 100] : [90, 98];
    els.push(h('img', { class: 'mh-im', src: A(happy ? 'assets/myhome/mo_happy.webp' : 'assets/myhome/mo_wave.webp'), alt: '', draggable: 'false', style: `left:48px;top:${374 - mh}px;width:${mw}px;z-index:3` }));
    return els;
  }

  /** Нажатие на купленный предмет: Мо говорит фразу, над ним подпись. */
  private say(p: { text: string; audio?: string }) {
    this.app.touched();
    this.app.audio.unlock();
    this.showBubble(p.text, 0);
    void this.app.audio.play([{ url: p.audio ? A(p.audio) : null, text: p.text }]).then((ok) => {
      if (ok) this.hideBubbleLater(1600);
    });
  }

  private showBubble(text: string, hideAfter: number) {
    clearTimeout(this.bubTimer);
    this.bub?.remove();
    this.bub = h('div', { class: 'mh-bub pop', html: `${SPK}${text}` });
    this.scr.append(this.bub);
    if (hideAfter) this.hideBubbleLater(hideAfter);
  }

  private hideBubbleLater(ms: number) {
    clearTimeout(this.bubTimer);
    this.bubTimer = window.setTimeout(() => {
      this.bub?.remove();
      this.bub = null;
    }, ms);
  }

  /** «Play»: текущее занятие курса; домик в комнате возвращает сюда. */
  private play() {
    this.app.touched();
    this.app.audio.unlock();
    const room = this.app.content.rooms.find((r) => r.scenes[r.start]) ?? this.app.content.rooms[0];
    const stage = firstOpenStage(this.app.progress.stages(room));
    this.app.show(new RoomScreen(this.app, room, stage, () => this.app.show(openWish(this.app))));
  }

  /** «Next»: желание куплено → выбор следующего. */
  private async next() {
    this.app.touched();
    await this.app.meta.buy();
    this.app.show(new ChoiceScreen(this.app));
  }

  /**
   * Всё в главе куплено — ПРЕДЛОЖЕНИЕ на согласование (в эталонах его нет): Мо радуется у готового дома,
   * в шапке монеты, накопленные на следующую главу, кнопка «Play» — занятия продолжаются.
   */
  private allDoneView(st: MyHomeState): HTMLElement[] {
    const tt = h('div', { class: 'mh-tt', html: `<h1>${CHAPTER1.number}. ${CHAPTER1.title}</h1><p>Well done! Mo's home is complete.</p>` });
    const lay = h('div', { html: `<svg class="mh-lay" viewBox="0 0 393 760">${rays(196, 226)}</svg>` }).firstElementChild as HTMLElement;
    const btn = h('button', { class: 'mh-pl', html: `${PLAY}Play` });
    onTap(btn, () => this.play());
    const note = h('div', { class: 'mh-ws', style: 'height:auto;padding:16px 18px;text-align:center', html: '<b style="margin:0">Next: a new journey with Mo!</b>' });
    return [this.header(st.bank, () => this.app.show(new MapScreen(this.app))), tt, ...this.scene({ ...st }, true), lay, btn, note];
  }

  destroy() {
    clearTimeout(this.bubTimer);
  }
}

// ---------------------------------------------------------------- выбор следующего желания
export class ChoiceScreen extends MetaScreen {
  private sel: string;

  constructor(app: App) {
    super(app);
    const st = app.meta.state;
    const ids = offer(st);
    this.sel = ids[0];
    const ch = h('div', { class: 'mh-ch' });
    const cards = new Map<string, HTMLElement>();
    for (const id of ids) {
      const d = wishDef(id);
      const c = h('button', { class: 'mh-cd', html: `<img src="${A(d.image)}" alt=""><b>${d.name}</b><div class="mh-cs">${'<u></u>'.repeat(d.price)}</div><small>${d.price} coins</small>` });
      onTap(c, () => {
        this.app.touched();
        this.sel = id;
        for (const [k, el] of cards) mark(el, k === id);
      });
      cards.set(id, c);
      ch.append(c);
    }
    const mark = (el: HTMLElement, on: boolean) => {
      el.classList.toggle('on', on);
      el.querySelector('.mh-ck')?.remove();
      if (on) el.prepend(h('span', { class: 'mh-ck', html: CHECK }));
    };
    for (const [k, el] of cards) mark(el, k === this.sel);
    const btn = h('button', { class: 'mh-pl', style: 'top:572px', html: 'Choose' });
    onTap(btn, () => void this.choose());
    this.scr.append(
      this.header(st.coins, () => app.show(new MapScreen(app))),
      h('div', { class: 'mh-av', html: `<img src="${A('assets/myhome/mo_wave.webp')}" alt="">` }),
      h('h2', { class: 'mh-q' }, 'What should we get next?'),
      ch, btn,
      h('p', { class: 'mh-hint' }, 'You can get the others later.'),
    );
  }

  private async choose() {
    this.app.touched();
    await this.app.meta.choose(this.sel);
    this.app.show(new WishScreen(this.app));
  }
}

/** Экран текущего желания; если желание куплено и ждёт выбора — сразу выбор. */
export function openWish(app: App): Screen {
  const st = app.meta.state;
  return !st.wish && !allDone(st) ? new ChoiceScreen(app) : new WishScreen(app);
}

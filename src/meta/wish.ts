// Экран желания (эталоны docs/mockups/myhome-v2/Dvor-1…4) и выбор следующей вещи двора.
// При возвращении на экран проигрываются накопленные события: монета падает в ряд, Мо говорит реплику,
// вещь появляется с искрами; затем следующая часть дома сама или экран выбора.
import type { App, Screen } from '../app.ts';
import { firstOpenStage } from '../progress/stages.ts';
import { RoomScreen } from '../screens/room.ts';
import { h, onTap, sleep } from '../ui/dom.ts';
import { stars } from '../ui/fx.ts';
import { A, CHECK, MetaScreen, PLAY } from './base.ts';
import { Bubble } from './bubble.ts';
import parts from './house-parts.json';
import { SIZES, appear, boxOf, live, type Box } from './live.ts';
import { MapScreen } from './map.ts';
import {
  CHAPTER1, HOUSE_PARTS, LINES, THINGS, TOTAL_THINGS, YARD, clearPending, coinLine, gestureOf, houseImage, lowerTitle, needsChoice,
  offer, sfx, snapshot, yardLeft, type Line, type MetaEvent, type Snapshot,
} from './myhome.ts';

const isDone = (s: Snapshot) => s.bought.length === TOTAL_THINGS;
/** Мо на своём месте; радостная поза чуть другой высоты. */
function moBox(happy: boolean): Box {
  const b = boxOf('mo');
  if (!happy) return b;
  const [sw, sh] = SIZES.mo_happy;
  const height = (b.width * sh) / sw;
  return { ...b, top: b.top + b.height - height, height, k: b.width / sw };
}
const allParts = (s: Snapshot) => HOUSE_PARTS.every((p) => s.bought.includes(p));

export class WishScreen extends MetaScreen {
  private bubble: Bubble;
  private snap: Snapshot;
  private gen = 0;
  private busy = false;
  private items = new Map<string, HTMLElement>();
  private house!: HTMLElement;
  private mo!: HTMLImageElement;
  private circles: HTMLElement[] = [];
  private cnt!: HTMLElement;

  constructor(app: App) {
    super(app);
    this.scr.classList.add('mh-v2');
    this.bubble = new Bubble(this.scr, app);
    const st = app.meta.state;
    const p = st.pending;
    // показываем снимок «до» событий; если в нём ещё нет желания (только что выбрали) — сразу первое событие
    let start = p ? p.base : snapshot(st);
    if (p && !start.wish && !isDone(start) && p.events.length) start = p.events[0].after;
    this.snap = start;
    this.render(start);
    if (p?.events.length) {
      this.busy = true;
      queueMicrotask(() => void this.playEvents());
    }
  }

  // ---------------------------------------------------------------- отрисовка снимка
  private render(s: Snapshot) {
    this.snap = s;
    this.items.clear();
    this.scr.replaceChildren();
    const done = isDone(s);
    const wish = s.wish ? THINGS[s.wish] : null;
    const title = done ? `${CHAPTER1.number}. ${CHAPTER1.title}` : wish ? wish.title : '';
    const sub = done ? 'Well done! My home is ready.' : wish ? `Get ${lowerTitle(wish.id)} for Mo.` : '';
    const hd = this.header(s.coins, () => this.app.show(new MapScreen(this.app)));
    this.cnt = hd.querySelector('.mh-cnt')!;
    this.scr.append(hd, h('div', { class: 'mh-tt', html: `<h1>${title}</h1><p>${sub}</p>` }));
    this.scene(s, done);
    // монеты
    this.circles = [];
    let cn: HTMLElement;
    if (done) {
      cn = h('div', { class: 'mh-cn', style: 'justify-content:center;padding:0', html: `<em style="margin:0">${TOTAL_THINGS} of ${TOTAL_THINGS} things</em>` });
    } else {
      const price = wish!.price;
      const circ = Array.from({ length: price }, (_, i) => h('i', { class: i < s.coins ? 'on' : '' }, i < s.coins ? 'M' : ''));
      this.circles = circ;
      cn = price > 5
        ? h('div', { class: 'mh-cn2' }, h('div', {}, ...circ), h('s'), h('em', {}, `${s.coins} of ${price}`))
        : h('div', { class: 'mh-cn' }, ...circ, h('s'), h('em', {}, `${s.coins} of ${price}`));
    }
    const play = h('button', { class: 'mh-pl', html: `${PLAY}Play` });
    onTap(play, () => this.play());
    this.scr.append(cn, play, this.bottom(s, done));
  }

  /** Низ экрана: «Next: a door» / «Next: you choose!» / «Last one!» / «Next: My Farm». */
  private bottom(s: Snapshot, done: boolean): HTMLElement {
    const small = (t: string) => h('div', { class: 'mh-ws mh-ws-s', html: `<b>${t}</b>` });
    if (done) return small(`Next: ${CHAPTER1.next}`);
    const wish = s.wish!;
    const partIdx = HOUSE_PARTS.indexOf(wish as (typeof HOUSE_PARTS)[number]);
    if (partIdx >= 0 && partIdx < HOUSE_PARTS.length - 1) return small(`Next: ${lowerTitle(HOUSE_PARTS[partIdx + 1])}`);
    const left = yardLeft(s);
    const tile = (id: string) => `<span><img src="${A(`assets/myhome/${id}.webp`)}" alt=""><em class="mh-pr"><u></u>${THINGS[id].price}</em></span>`;
    if (left.length >= 2) return h('div', { class: 'mh-ws', html: `<b>Next: you choose!</b><div>${left.slice(0, 3).map(tile).join('')}</div>` });
    if (left.length === 1) return small(`Next: ${lowerTitle(left[0])}`);
    return h('div', { class: 'mh-ws', html: `<b>Last one!</b><div>${tile(wish)}</div>` });
  }

  /** Двор: зелёный круг, вещи на местах POS, порядок по нижнему краю, тени; купленное в цвете, текущее бледное. */
  private scene(s: Snapshot, done: boolean) {
    type It = { id: string; src: string; pale: boolean; b: Box };
    const list: It[] = [];
    list.push({ id: 'house', src: houseImage(s.bought), pale: false, b: boxOf('house') });
    list.push({ id: 'mo', src: done ? 'assets/myhome/mo_happy.webp' : 'assets/myhome/mo_wave.webp', pale: false, b: moBox(done) });
    for (const id of YARD) {
      const bought = s.bought.includes(id);
      if (!bought && s.wish !== id) continue;
      list.push({ id, src: `assets/myhome/${id}${bought ? '' : '_pale'}.webp`, pale: !bought, b: boxOf(id) });
    }
    list.sort((a, b) => a.b.top + a.b.height - (b.b.top + b.b.height) || a.b.left - b.b.left);
    const shadows = list
      .map((it) => {
        const bottom = it.b.top + it.b.height, w = it.b.width;
        return `<ellipse cx="${(it.b.left + w / 2).toFixed(1)}" cy="${(bottom - 2).toFixed(1)}" rx="${(w * 0.46).toFixed(1)}" ry="${Math.max(4, w * 0.07).toFixed(1)}" fill="#4f8a2c" opacity="${it.pale ? 0.1 : 0.26}" filter="url(#mh-bl2)"/>`;
      })
      .join('');
    this.scr.append(h('div', { html: `<svg class="mh-lay" viewBox="0 0 393 760"><defs><filter id="mh-bl2"><feGaussianBlur stdDeviation="3"/></filter></defs><ellipse cx="196.5" cy="352" rx="192" ry="92" fill="#b3db86"/><ellipse cx="196.5" cy="346" rx="192" ry="92" fill="#c9ec9c"/>${shadows}</svg>` }).firstElementChild!);
    list.forEach((it, z) => {
      const style = `left:${it.b.left}px;top:${it.b.top.toFixed(1)}px;width:${it.b.width}px;z-index:${z + 1}`;
      const el = h('img', { class: 'mh-im', src: A(it.src), alt: '', draggable: 'false', style });
      this.scr.append(el);
      if (it.id === 'house') {
        this.house = el;
        this.scr.append(this.houseZones(it.b, z + 1));
      } else if (it.id === 'mo') {
        this.mo = el;
      } else {
        this.items.set(it.id, el);
        el.classList.add('mh-tap');
        onTap(el, () => this.tapThing(it.id));
      }
    });
  }

  /** Зоны тапа частей дома (из масок частей): дверь, окно, труба, крыша поверх стен. */
  private houseZones(b: Box, z: number): SVGSVGElement {
    const [w, hh] = parts.size;
    const pts = (p: number[][]) => p.map(([x, y]) => `${x},${y}`).join(' ');
    const order = ['walls', 'roof', 'chimney', 'window', 'door'] as const;
    const svg = h('div', { html: `<svg class="mh-hz" viewBox="0 0 ${w} ${hh}" style="left:${b.left}px;top:${b.top.toFixed(1)}px;width:${b.width}px;height:${b.height.toFixed(1)}px;z-index:${z}">${order.map((k) => `<polygon data-part="${k}" points="${pts(parts[k])}"/>`).join('')}</svg>` }).firstElementChild as unknown as SVGSVGElement;
    svg.addEventListener('pointerdown', (e) => {
      const part = (e.target as Element).getAttribute?.('data-part');
      if (part) {
        e.preventDefault();
        this.tapThing(part);
      }
    });
    return svg;
  }

  // ---------------------------------------------------------------- тапы
  private tapThing(id: string) {
    if (this.busy) return;
    this.app.touched();
    const s = this.snap;
    const bought = s.bought.includes(id);
    let line: Line | null = null;
    let anim: string | null = null;
    if (bought) {
      if (id === 'walls' && allParts(s)) line = LINES.house;
      else line = LINES.my(id);
      anim = id;
    } else if (s.wish === id) {
      line = LINES.notYet(THINGS[id].price - s.coins);
    }
    if (!line) return;
    this.busy = true;
    const ctx = { scr: this.scr, el: this.items.get(id), house: this.house, mo: this.mo };
    void Promise.all([this.say(line, bought ? sfx(id) : undefined), anim ? live(anim, ctx) : Promise.resolve()]).finally(() => {
      this.busy = false;
    });
  }

  /** Реплика Мо; bought — «My X!» при покупке (жест open, а не point, как у того же mp3 по тапу). */
  private say(line: Line, sfxPath?: string, bought = false) {
    const mo = boxOf('mo');
    return this.bubble.say(line, { x: mo.left + mo.width / 2, y: mo.top + 2 }, { sfx: sfxPath, mo: this.mo, gesture: gestureOf(line, bought) });
  }

  // ---------------------------------------------------------------- события при возвращении
  private async playEvents() {
    const g = ++this.gen;
    const p = this.app.meta.state.pending;
    if (!p) return;
    await sleep(350);
    for (const { ev, after } of p.events) {
      if (g !== this.gen) return;
      await this.playEvent(ev, after);
    }
    await this.app.meta.set(clearPending(this.app.meta.state));
    this.busy = false;
    if (g === this.gen && needsChoice(this.app.meta.state)) {
      await sleep(500);
      if (g === this.gen) this.app.show(new ChoiceScreen(this.app));
    }
  }

  private async playEvent(ev: MetaEvent, after: Snapshot) {
    switch (ev.type) {
      case 'next':
        if (this.snap.wish !== ev.id) this.render(after);
        await this.say(LINES.choose(ev.id));
        break;
      case 'coin': {
        // монета падает в ряд со звуком sfx_coin (на каждую), затем реплика Мо, если вещь ещё не набрана
        const line = ev.coins < ev.price ? coinLine(ev.coins, ev.price) : null;
        const drop = this.dropCoin(ev.coins).then(() => this.setCount(ev.coins));
        await Promise.all([drop, line ? this.say(line, sfx('coin')) : this.bubble.effect(sfx('coin'))]);
        break;
      }
      case 'bought':
        // появление с искрами под sfx_buy, затем «My puppy!»
        await Promise.all([this.boughtAnim(ev.id, after), this.say(LINES.bought(ev.id), sfx('buy'), true)]);
        this.mo.setAttribute('src', A('assets/myhome/mo_wave.webp'));
        break;
      case 'chapterDone':
        this.render(after);
        await this.say(LINES.wellDone);
        break;
    }
  }

  /** Монета падает в ряд. */
  private async dropCoin(k: number) {
    const c = this.circles[k - 1];
    if (!c) return;
    c.classList.add('on');
    c.textContent = this.circles.length <= 5 ? 'M' : '';
    const em = c.parentElement?.closest('.mh-cn, .mh-cn2')?.querySelector('em');
    if (em) em.textContent = `${k} of ${this.circles.length}`;
    await c.animate([{ transform: 'translateY(-60px) scale(1.25)', opacity: 0 }, { transform: 'translateY(4px) scale(1)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: 520, easing: 'ease-in' }).finished.catch(() => undefined);
  }

  private setCount(n: number) {
    this.cnt.innerHTML = `<u>M</u>${n}`;
  }

  /** Вещь куплена: появляется с увеличением и искрами, Мо в позе радости. */
  private async boughtAnim(id: string, after: Snapshot) {
    this.snap = { ...this.snap, bought: after.bought };
    this.setCount(0);
    this.mo.setAttribute('src', A('assets/myhome/mo_happy.webp'));
    let target: HTMLElement;
    let cx: number, cy: number;
    const isPart = (HOUSE_PARTS as readonly string[]).includes(id);
    if (isPart) {
      // новая картинка дома проявляется поверх старой
      const old = this.house;
      const nu = old.cloneNode() as HTMLImageElement;
      nu.src = A(houseImage(after.bought));
      nu.style.opacity = '0';
      old.after(nu);
      this.house = target = nu;
      void nu.decode().catch(() => undefined).then(() => {
        nu.style.opacity = '';
        void nu.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 450 }).finished.then(() => old.remove(), () => old.remove());
      });
      const zone = parts[id as (typeof HOUSE_PARTS)[number]] as number[][];
      const hb = boxOf('house');
      const xs = zone.map((p) => p[0]), ys = zone.map((p) => p[1]);
      cx = hb.left + ((Math.min(...xs) + Math.max(...xs)) / 2) * hb.k;
      cy = hb.top + ((Math.min(...ys) + Math.max(...ys)) / 2) * hb.k;
    } else {
      target = this.items.get(id)!;
      target.setAttribute('src', A(`assets/myhome/${id}.webp`));
      const b = boxOf(id);
      cx = b.left + b.width / 2;
      cy = b.top + b.height / 2;
    }
    const r = this.scr.getBoundingClientRect();
    const k = r.width / 393;
    stars({ x: r.left + cx * k, y: r.top + cy * k }, 12, 70 * k, 22 * k);
    if (isPart) {
      await sleep(500);
      await live('walls', { scr: this.scr, house: target, mo: this.mo });
    } else {
      await appear(target);
    }
  }

  /** «Play»: текущее занятие курса; домик в комнате возвращает сюда. */
  private play() {
    this.app.touched();
    this.app.audio.unlock();
    this.gen++;
    this.bubble.hide();
    const room = this.app.content.rooms.find((r) => r.scenes[r.start]) ?? this.app.content.rooms[0];
    const stage = firstOpenStage(this.app.progress.stages(room));
    this.app.show(new RoomScreen(this.app, room, stage, () => this.app.show(openWish(this.app))));
  }

  destroy() {
    this.gen++;
    this.bubble.hide();
  }
}

// ---------------------------------------------------------------- выбор следующей вещи двора
export class ChoiceScreen extends MetaScreen {
  private sel: string;

  constructor(app: App) {
    super(app);
    const st = app.meta.state;
    const ids = offer(st);
    this.sel = ids[0];
    const ch = h('div', { class: 'mh-ch' });
    const cards = new Map<string, HTMLElement>();
    const mark = (el: HTMLElement, on: boolean) => {
      el.classList.toggle('on', on);
      el.querySelector('.mh-ck')?.remove();
      if (on) el.prepend(h('span', { class: 'mh-ck', html: CHECK }));
    };
    for (const id of ids) {
      const t = THINGS[id];
      const c = h('button', { class: 'mh-cd', html: `<img src="${A(`assets/myhome/${id}.webp`)}" alt=""><b>${t.title}</b><div class="mh-cs">${'<u></u>'.repeat(t.price)}</div><small>${t.price} coin${t.price === 1 ? '' : 's'}</small>` });
      onTap(c, () => {
        this.app.touched();
        this.sel = id;
        for (const [key, el] of cards) mark(el, key === id);
      });
      cards.set(id, c);
      ch.append(c);
    }
    for (const [key, el] of cards) mark(el, key === this.sel);
    const btn = h('button', { class: 'mh-pl', style: 'top:572px', html: 'Choose' });
    onTap(btn, () => void this.choose());
    this.scr.append(
      this.header(st.coins, () => app.show(new MapScreen(app))),
      h('div', { class: 'mh-av', html: `<img src="${A('assets/myhome/mo_wave.webp')}" alt="">` }),
      h('h2', { class: 'mh-q' }, 'What should we get next?'),
      ch, btn,
      h('p', { class: 'mh-hint' }, 'You can get the others later.'),
    );
    // подсказка экрана выбора во дворе: «Choose what to buy.» (записи пока нет — молчит)
    queueMicrotask(() => void app.hints.play(app.audio, 'hint.yard'));
  }

  private async choose() {
    this.app.touched();
    this.app.audio.unlock();
    await this.app.meta.choose(this.sel);
    this.app.show(new WishScreen(this.app));
  }
}

/** Экран текущего желания; если ждём выбора и показывать нечего — сразу выбор. */
export function openWish(app: App): Screen {
  const st = app.meta.state;
  return !st.pending?.events.length && needsChoice(st) ? new ChoiceScreen(app) : new WishScreen(app);
}

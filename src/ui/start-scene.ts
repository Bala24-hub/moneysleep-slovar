// Первый экран: живая поляна со зверями и Мо. Сцена задаётся данными, слова и подписи — в языковом пакете (pack.start).
// Два вида сцены:
// - карточка (iPad в ландшафте; Доп-3, принято Герхардом 10.12.2026 — «Да, отлично»; content/start/scene-land.json):
//   места и размеры — доли карточки, Мо стоит сбоку (позы stand / gest_up / gest_open / thanks — зеркально, gest_point —
//   без зеркала), облачко «Hello! I'm Mo.» (pack.startHello) один раз за запуск, без звука;
// - весь экран телефона (Доп-12, макет утверждён Герхардом 10.12.2026; content/start/scene.json): места — доли
//   макета 393×852; солнце и облака держатся верха экрана, поляна — низа (под плитками). Мо — одна поза front:
//   смотрит на ребёнка и показывает на зверей; нажатие на Мо — подпрыгивает, без звука. Приветствие
//   (pack.startGreet, «Hello! I'm Mo. Tap an animal or an object!») один раз за запуск: облачко сразу, голос — сразу,
//   если звук уже разрешён, иначе на первом касании экрана (iOS не даёт звук до касания).
// Общее: слои снизу вверх — фон, предметы, звери и Мо по scene.layers, подписи, облачко. Движение — только transform.
// - Сами по себе: hop (прыжок с лёгким сжатием), peck (два клевка), sway (покачивание), fly (петля, крылья машут),
//   spin (медленно крутится — солнце), drift (плывёт туда-сюда — облако).
// - Нажатие на зверя или предмет: прыжок и ×1,12, подпись рядом (1,9 с), Мо говорит слово (рот — по дорожке рта).
//   Новое нажатие обрывает прошлое слово. Зона нажатия — не меньше 44×44.
// - prefers-reduced-motion: сами по себе ничего не двигаются, прыжка нет; подпись и голос остаются.
// - Вкладка скрыта — requestAnimationFrame стоит, анимации на паузе.
import type { App } from '../app.ts';
import { url } from '../content/loader.ts';
import { h, onTap } from './dom.ts';
import { MoFigure, type PoseId } from './mo-figure.ts';
import { loadTrack, mouthNow } from './mo-talk.ts';

type Motion =
  | { type: 'hop'; every: number; phase: number; dur: number; height: number; squash: [number, number] }
  | { type: 'peck'; every: number; phase: number; dur: number; gap: number; angle: number }
  | { type: 'sway'; speed: number; angle: number; shift: number; phase?: number }
  | { type: 'fly'; dx: number; dy: number; flap: number; tilt: number }
  | { type: 'spin'; speed: number }
  | { type: 'drift'; dx: number; period: number; phase: number };

/** Зверь или предмет. x — середина, bottom — низ картинки, h — высота (доли сцены: x от ширины, остальное от высоты). */
export interface SceneItem {
  img: string;
  x: number;
  bottom: number;
  h: number;
  /** Весь экран: 'top' — держится верха экрана (небо), иначе низа (поляна). */
  anchor?: 'top';
  opacity?: number;
  shadow?: number;
  jump: number;
  word: string;
  motion: Motion;
}

export interface StartSceneDef {
  background: string;
  /** Весь экран: макет (ширина, высота), строка верха шапки и низ кнопки — к ним прижаты верх и низ сцены. */
  screen?: { canvas: [number, number]; top: number; bottom: number };
  /** Весь экран: левый край фона (доля ширины макета) при высоте фона = высоте макета. */
  bgX?: number;
  layers: string[];
  items: Record<string, SceneItem>;
  mo: { feet: [number, number]; height: number; shadow?: number; poses?: PoseId[] };
  /** Весь экран: облачко приветствия — правый край и низ (доли макета). */
  hello?: { right: number; bottom: number };
}

/** Где на экране сцена во весь экран: масштаб (px на пиксель макета), верх шапки и низ кнопки (px). */
export interface ScreenFrame {
  k: number;
  top: number;
  bottom: number;
}

const CARD_POSES: readonly PoseId[] = ['stand', 'gest_up', 'gest_open', 'thanks', 'gest_point'];
const MIRRORED: readonly PoseId[] = ['stand', 'gest_up', 'gest_open', 'thanks'];
/** Прыжок по нажатию, с. */
const TAP_S = 0.55;
/** Подпись висит, с. */
const LABEL_S = 1.9;
/** Мо показывает пальцем, с. */
const POINT_S = 1.5;
/** Облачко карточки: появляется на 0,3 с, уходит к 3,6 с. */
const HELLO = [0.3, 3.6] as const;
/** Приветствие на весь экран: облачко висит ещё столько после голоса, с; без записи — столько всего. */
const GREET_AFTER_S = 0.8;
const GREET_NO_AUDIO_S = 4;

/** Приветствие — один раз за запуск приложения. */
let greeted = false;

const pulse = (t: number, period: number, phase: number, dur: number) => {
  const p = ((((t - phase) % period) + period) % period) / dur;
  return p >= 0 && p <= 1 ? Math.sin(Math.PI * p) : 0;
};

interface Item {
  id: string;
  def: SceneItem;
  wrap: HTMLDivElement;
  img: HTMLImageElement;
  shadow: HTMLDivElement | null;
  aspect: number;
  tapAt: number;
}

type Rect = { l: number; t: number; r: number; b: number };

export class StartScene {
  readonly el: HTMLDivElement;
  private items: Item[] = [];
  private fig: MoFigure;
  private single: boolean;
  private moShadow: HTMLDivElement | null;
  private bg: HTMLImageElement;
  private labels: HTMLDivElement;
  /** Подпись, которая сейчас висит: едет вместе со своим зверем. */
  private label$: { a: Item; el: HTMLDivElement; flyAt: number } | null = null;
  private raf = 0;
  private t0 = performance.now();
  /** Размер сцены (px). */
  private W = 0;
  private H = 0;
  /** Размер макета на экране (px): в карточке — сама карточка. */
  private cw = 0;
  private ch = 0;
  private frameDef: ScreenFrame = { k: 1, top: 0, bottom: 0 };
  private still = matchMedia('(prefers-reduced-motion: reduce)');
  private ro: ResizeObserver;
  /** Поза Мо, когда поставлена (с) и до какого времени (с; 0 — пока не сменят). */
  private pose: { id: PoseId; at: number; until: number; wave: boolean };
  private nextIdle = 0;
  /** Мо подпрыгнул (нажатие на Мо, одна поза), с. */
  private moHopAt = -9;
  /** Приветствие на весь экран. */
  private greet: { el: HTMLDivElement; state: 'wait' | 'talk' | 'done'; off: () => void } | null = null;
  /** Что не закрывать подписью (шапка, плитки) — элементы вне сцены. */
  avoid: HTMLElement[] = [];
  private dead = false;

  constructor(private app: App, private def: StartSceneDef) {
    const pack = app.content.pack;
    const screen = !!def.screen;
    const poses = def.mo.poses ?? CARD_POSES;
    this.single = poses.length === 1;
    this.fig = new MoFigure(poses, 'fs-mo-fig', screen ? [] : MIRRORED);
    this.pose = { id: poses[0], at: -1, until: 0, wave: false };
    this.bg = h('img', { class: 'fs-bgimg', src: url(def.background), alt: '', draggable: 'false' });
    this.moShadow = def.mo.shadow ? h('div', { class: 'fs-shadow' }) : null;
    const layers: HTMLElement[] = [];
    for (const id of def.layers) {
      if (id === 'mo') {
        if (this.moShadow) layers.push(this.moShadow);
        layers.push(this.fig.el);
        continue;
      }
      const a = def.items[id];
      if (!a) continue;
      const img = h('img', { class: 'fs-an-img', src: url(a.img), alt: '', draggable: 'false' });
      if (a.opacity) img.style.opacity = String(a.opacity);
      const wrap = h('div', { class: 'fs-an', 'data-id': id }, img);
      const shadow = a.shadow ? h('div', { class: 'fs-shadow' }) : null;
      const it: Item = { id, def: a, wrap, img, shadow, aspect: 0.8, tapAt: -9 };
      img.addEventListener('load', () => {
        it.aspect = img.naturalWidth / img.naturalHeight || 0.8;
        this.layout();
      });
      this.items.push(it);
      if (shadow) layers.push(shadow);
      layers.push(wrap);
      const line = pack.start?.[a.word];
      if (line?.audio) void loadTrack(url(`${pack.audioDir}/${line.audio}`));
    }
    this.labels = h('div', { class: 'fs-labels' });
    const kids: HTMLElement[] = [this.bg, ...layers, this.labels];
    if (!greeted && screen && pack.startGreet) {
      // весь экран: облачко сразу, голос — как только можно (см. startGreeting)
      greeted = true;
      // первое предложение — своей строкой («Hello! I'm Mo.»), остальное переносится ровно (text-wrap: balance)
      const el = h('div', { class: 'fs-greet' }, pack.startGreet.text.replace(/^(.+?\.)\s+/, '$1\n'));
      kids.push(el);
      this.greet = { el, state: 'wait', off: () => {} };
    } else if (!greeted && !screen && pack.startHello) {
      // карточка: облачко — один раз за запуск приложения, без звука
      greeted = true;
      kids.push(h('div', { class: 'fs-bubble fs-hello', style: `animation-duration:${HELLO[1]}s` }, pack.startHello));
      // Мо машет одной рукой, пока висит облачко
      this.setPose('gest_up', HELLO[1] - 0.1 - (HELLO[0] + 0.05), true, HELLO[0] + 0.05);
    }
    this.el = h('div', { class: `fs-scene${screen ? ' fs-screen' : ''}` }, ...kids);
    app.audio.preload(this.items.map((a) => this.wordUrl(a)));
    onTap(this.el, (ev) => this.tap(ev));
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(this.el);
    this.nextIdle = 6 + Math.random() * 3;
    const loop = (now: number) => {
      this.frame((now - this.t0) / 1000);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    if (this.greet) this.startGreeting();
  }

  private wordUrl(a: Item): string | null {
    const p = this.app.content.pack;
    const line = p.start?.[a.def.word];
    return line?.audio ? url(`${p.audioDir}/${line.audio}`) : null;
  }

  // ------------------------------------------------------------------ приветствие (весь экран)
  private greetUrl(): string | null {
    const p = this.app.content.pack;
    return p.startGreet?.audio ? url(`${p.audioDir}/${p.startGreet.audio}`) : null;
  }

  private startGreeting() {
    const g = this.greet!;
    const u = this.greetUrl();
    if (u) {
      this.app.audio.preload([u]);
      void loadTrack(u);
    }
    if (!u) {
      window.setTimeout(() => this.hideGreeting(), GREET_NO_AUDIO_S * 1000);
      return;
    }
    if (this.app.audio.unlocked) {
      window.setTimeout(() => this.sayGreeting(), 400);
      return;
    }
    // звук ещё не разрешён: голос — на первом касании (pointerup — жест для iOS; звук включает listenForGestures).
    // Если это касание попало в зверя или предмет, звучит его слово, а приветствие уходит (см. tap).
    const fn = () => window.setTimeout(() => this.sayGreeting(), 0);
    for (const t of ['pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(t, fn, { capture: true, passive: true });
    g.off = () => {
      for (const t of ['pointerup', 'touchend', 'click', 'keydown']) document.removeEventListener(t, fn, { capture: true });
    };
  }

  private async sayGreeting() {
    const g = this.greet;
    if (!g || g.state !== 'wait' || this.dead) return;
    g.off();
    g.state = 'talk';
    const p = this.app.content.pack.startGreet!;
    await this.app.audio.play([{ url: this.greetUrl(), text: p.text }]);
    if (this.greet === g && g.state === 'talk') window.setTimeout(() => this.hideGreeting(), GREET_AFTER_S * 1000);
  }

  private hideGreeting() {
    const g = this.greet;
    if (!g || g.state === 'done') return;
    g.off();
    g.state = 'done';
    g.el.classList.add('out');
    window.setTimeout(() => g.el.remove(), 400);
  }

  /** Уходим с экрана (плитка, кнопка): приветствие больше не звучит. */
  quiet() {
    if (this.greet && this.greet.state === 'talk') this.app.audio.stop();
    this.hideGreeting();
  }

  // ------------------------------------------------------------------ места
  /** Весь экран: масштаб и прижатие к верху / низу (считает первый экран). */
  setFrame(f: ScreenFrame) {
    this.frameDef = f;
    this.layout();
  }

  private X(x: number) {
    return this.def.screen ? this.W / 2 + (x - 0.5) * this.cw : x * this.W;
  }

  private Y(y: number, anchor?: 'top') {
    const s = this.def.screen;
    if (!s) return y * this.H;
    const [, ch0] = s.canvas;
    return anchor === 'top' ? this.frameDef.top + (y - s.top / ch0) * this.ch : this.H - this.frameDef.bottom - (s.bottom / ch0 - y) * this.ch;
  }

  private layout() {
    this.W = this.el.clientWidth;
    this.H = this.el.clientHeight;
    if (!this.W || !this.H) return;
    const { W, H } = this;
    const s = this.def.screen;
    this.cw = s ? s.canvas[0] * this.frameDef.k : W;
    this.ch = s ? s.canvas[1] * this.frameDef.k : H;
    const { cw, ch } = this;
    this.el.style.setProperty('--hh', `${ch}px`);
    if (s) this.layoutBg();
    for (const a of this.items) {
      const hh = a.def.h * ch, ww = hh * a.aspect, x = this.X(a.def.x), y = this.Y(a.def.bottom, a.def.anchor);
      Object.assign(a.wrap.style, { left: `${x - ww / 2}px`, top: `${y - hh}px`, width: `${ww}px`, height: `${hh}px` });
      if (a.shadow) {
        const sw = (a.def.shadow ?? 0) * cw, sh = 0.03 * ch;
        Object.assign(a.shadow.style, { left: `${x - sw / 2}px`, top: `${y - sh / 2}px`, width: `${sw}px`, height: `${sh}px` });
      }
    }
    const m = this.def.mo;
    const fx = this.X(m.feet[0]), fy = this.Y(m.feet[1]);
    this.fig.el.style.cssText = `left:0;top:0;width:${W}px;height:${H}px;transform-origin:${fx}px ${fy}px`;
    this.fig.fit(fx, fy, m.height * ch);
    if (this.moShadow) {
      const sw = (m.shadow ?? 0) * cw, sh = 0.035 * ch;
      Object.assign(this.moShadow.style, { left: `${fx - sw / 2}px`, top: `${fy - 0.01 * ch - sh / 2}px`, width: `${sw}px`, height: `${sh}px` });
    }
    if (this.greet && this.def.hello) {
      const hl = this.def.hello;
      Object.assign(this.greet.el.style, { right: `${W - this.X(hl.right)}px`, bottom: `${H - this.Y(hl.bottom)}px` });
    }
  }

  /** Фон на весь экран: низ к низу экрана, при высоте макета — как в макете; если не закрывает экран — крупнее. */
  private layoutBg() {
    const { W, H, cw, ch } = this;
    const nat = this.bg.naturalWidth && this.bg.naturalHeight ? this.bg.naturalWidth / this.bg.naturalHeight : 1024 / 1536;
    const left0 = W / 2 + ((this.def.bgX ?? 0) - 0.5) * cw, w0 = ch * nat;
    // увеличиваем вокруг точки (середина экрана, низ экрана), пока фон не закроет экран
    const f = Math.max(1, H / ch, W / 2 / Math.max(1, W / 2 - left0), W / 2 / Math.max(1, left0 + w0 - W / 2));
    const bh = ch * f, bw = w0 * f;
    Object.assign(this.bg.style, { left: `${W / 2 - (W / 2 - left0) * f}px`, top: `${H - bh}px`, width: `${bw}px`, height: `${bh}px` });
  }

  // ------------------------------------------------------------------ кадр
  private frame(t: number) {
    const { cw, ch } = this;
    if (!this.W || !this.H) return;
    const still = this.still.matches;
    for (const a of this.items) {
      const m = a.def.motion;
      const k = still ? 0 : Math.max(0, Math.sin((Math.PI * (t - a.tapAt)) / TAP_S) * (t - a.tapAt < TAP_S ? 1 : 0));
      let dx = 0, dy = -a.def.jump * ch * k, rot = 0, sx = 1 + 0.12 * k, sy = 1 + 0.12 * k, sh = 1;
      if (!still) {
        if (m.type === 'hop') {
          const j = pulse(t, m.every, m.phase, m.dur);
          dy -= m.height * ch * j;
          sx -= m.squash[0] * j;
          sy += m.squash[1] * j;
          sh = 1 - 0.26 * j;
        } else if (m.type === 'peck') {
          rot = m.angle * (pulse(t, m.every, m.phase, m.dur) + pulse(t, m.every, m.phase + m.gap, m.dur));
        } else if (m.type === 'sway') {
          const ph = t * m.speed + (m.phase ?? 0);
          dx = m.shift * ch * Math.sin(ph);
          rot = m.angle * Math.sin(ph);
        } else if (m.type === 'fly') {
          dx = m.dx * cw * Math.sin(t * 0.9);
          dy += m.dy * ch * Math.sin(t * 1.7);
          rot = m.tilt * Math.sin(t * 0.9);
          sx *= 0.5 + 0.5 * Math.abs(Math.sin(t * m.flap));
        } else if (m.type === 'spin') {
          rot = (t * m.speed) % 360;
        } else if (m.type === 'drift') {
          dx = m.dx * cw * Math.sin((2 * Math.PI * (t + m.phase)) / m.period);
        }
      }
      a.img.style.transform = `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${sx.toFixed(3)},${sy.toFixed(3)})`;
      // подпись едет вместе со зверем (место выбрано в момент нажатия; бабочка — от точки полёта в тот момент)
      if (this.label$?.a === a) {
        const f = this.label$.flyAt && m.type === 'fly' ? m : null;
        const fx = f ? f.dx * cw * Math.sin(this.label$.flyAt * 0.9) : 0, fy = f ? f.dy * ch * Math.sin(this.label$.flyAt * 1.7) : 0;
        // у крутящегося солнца подпись стоит на месте
        const ex = m.type === 'spin' ? 0 : dx - fx, ey = dy - fy;
        this.label$.el.style.translate = `${ex.toFixed(1)}px ${ey.toFixed(1)}px`;
      }
      if (a.shadow) a.shadow.style.transform = `scaleX(${sh.toFixed(3)})`;
    }
    this.moFrame(t, still);
  }

  private moFrame(t: number, still: boolean) {
    if (!this.single) {
      const p = this.pose;
      if (p.at >= 0 && t >= p.at && this.fig.pose !== p.id) this.fig.setPose(p.id);
      if (p.until && t >= p.until) {
        this.pose = { id: 'stand', at: t, until: 0, wave: false };
        this.fig.setPose('stand');
      }
      // раз в 6–9 с — случайный жест (только в покое и без «уменьшить движение»)
      if (!still && this.pose.id === 'stand' && !this.pose.until && t >= this.nextIdle) {
        const r = Math.random();
        const g: PoseId = r < 0.45 ? 'gest_open' : r < 0.85 ? 'gest_up' : 'thanks';
        this.setPose(g, 1.0 + Math.random() * 0.2, false);
      }
    }
    this.fig.setMouth(mouthNow(this.app.audio));
    const ch = this.ch;
    if (still) {
      this.fig.el.style.transform = '';
      return;
    }
    const d = t - this.pose.at;
    let bob = 0.0064 * ch * Math.sin(t * 2.2), rot = 0;
    const cur = this.pose.id;
    if (this.pose.wave && cur === 'gest_up') rot = 3.5 * Math.sin(d * 7) * Math.min(1, Math.max(0, (this.pose.until - t) / 0.4));
    if (cur === 'thanks') bob += 0.0107 * ch * Math.abs(Math.sin(d * 10));
    if (cur === 'gest_open') bob += 0.0086 * ch * Math.sin((d * Math.PI) / 1.2);
    // одна поза: нажатие на Мо — подпрыгивает
    const hop = t - this.moHopAt < TAP_S ? Math.sin((Math.PI * (t - this.moHopAt)) / TAP_S) : 0;
    bob += 0.03 * ch * hop;
    const pop = !this.single && this.pose.at >= 0 && d >= 0 ? Math.max(0, 1 - d / 0.22) : 0;
    const sy = 1 - 0.06 * Math.sin(Math.PI * pop), sx = 1 + 0.04 * Math.sin(Math.PI * pop);
    this.fig.el.style.transform = `translate(0,${(-bob).toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${sx.toFixed(3)},${sy.toFixed(3)})`;
  }

  /** Поза на dur с (с момента from, по умолчанию сейчас); wave — машет (покачивание вокруг ступней). */
  private setPose(id: PoseId, dur: number, wave: boolean, from?: number) {
    if (this.single) return;
    const now = (performance.now() - this.t0) / 1000;
    const at = from ?? now;
    this.pose = { id, at, until: at + dur, wave };
    this.nextIdle = at + dur + 6 + Math.random() * 3;
  }

  // ------------------------------------------------------------------ нажатия
  private tap(ev: PointerEvent) {
    const hit = this.hitTest(ev.clientX, ev.clientY);
    if (!hit) return;
    this.app.touched();
    this.app.audio.unlock();
    const now = (performance.now() - this.t0) / 1000;
    if (hit === 'mo') {
      // машет рукой (одна поза — подпрыгивает), без звука
      if (this.single) this.moHopAt = now;
      else this.setPose('gest_up', 1.4, true);
      return;
    }
    // ребёнок уже нажимает на зверей: приветствие больше не нужно
    this.hideGreeting();
    hit.tapAt = now;
    this.label(hit, now);
    this.setPose('gest_point', POINT_S, false, now + 0.05);
    const u = this.wordUrl(hit);
    const line = this.app.content.pack.start?.[hit.def.word];
    // новое нажатие обрывает прошлое слово (play сам останавливает прежний звук)
    if (u && line) void this.app.audio.play([{ url: u, text: line.text }]);
  }

  /** Мо: середина ступней, рост (px). */
  private moBox(): Rect {
    const m = this.def.mo, body = m.height * this.ch, fx = this.X(m.feet[0]), fy = this.Y(m.feet[1]);
    return { l: fx - body * 0.38, t: fy - body * 0.97, r: fx + body * 0.38, b: fy };
  }

  /** Кто под пальцем: сверху вниз по слоям; зона нажатия не меньше 44×44. */
  private hitTest(x: number, y: number): Item | 'mo' | null {
    const inflate = (r: DOMRect) => {
      const w = Math.max(44, r.width), h = Math.max(44, r.height);
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      return x >= cx - w / 2 && x <= cx + w / 2 && y >= cy - h / 2 && y <= cy + h / 2;
    };
    const r0 = this.el.getBoundingClientRect();
    for (const id of [...this.def.layers].reverse()) {
      if (id === 'mo') {
        const m = this.moBox();
        if (x >= r0.left + m.l && x <= r0.left + m.r && y >= r0.top + m.t && y <= r0.top + m.b) return 'mo';
        continue;
      }
      const a = this.items.find((n) => n.id === id);
      if (a && inflate(a.img.getBoundingClientRect())) return a;
    }
    return null;
  }

  /**
   * Подпись (Доп-4, Герхард 10.12.2026): вплотную к своему зверю и не закрывает других зверей; если сверху места нет —
   * сбоку или (весь экран) снизу. Места пробуются по порядку: сверху по центру, сверху со сдвигом, справа, слева, снизу;
   * выбирается первое, которое не задевает других зверей, шапку и плитки (Мо — запасное препятствие: его можно закрыть,
   * только если иначе никак). Подпись едет вместе со зверем (прыжок, полёт бабочки), поэтому остаётся вплотную.
   */
  private label(a: Item, now: number) {
    const line = this.app.content.pack.start?.[a.def.word];
    if (!line?.label) return;
    this.labels.replaceChildren();
    const { W, H, cw, ch } = this;
    const fly = a.def.motion.type === 'fly' && !this.still.matches ? a.def.motion : null;
    const box = (n: Item, withFly: boolean): Rect => {
      const hh = n.def.h * ch, ww = hh * n.aspect, x = this.X(n.def.x), y = this.Y(n.def.bottom, n.def.anchor);
      const f = withFly && n.def.motion.type === 'fly' && !this.still.matches ? n.def.motion : null;
      const dx = f ? f.dx * cw * Math.sin(now * 0.9) : 0, dy = f ? f.dy * ch * Math.sin(now * 1.7) : 0;
      return { l: x - ww / 2 + dx, t: y - hh + dy, r: x + ww / 2 + dx, b: y + dy };
    };
    const me = box(a, true);
    const cx = (me.l + me.r) / 2, cy = (me.t + me.b) / 2;
    // соседи — с запасом на их собственное движение (прыжок, клевок, петля бабочки) и по самой фигурке, без прозрачных краёв
    const reach = (n: Item): Rect => {
      const o = box(n, false), w = o.r - o.l, hh = o.b - o.t, mt = n.def.motion;
      const r = { l: o.l + w * 0.1, t: o.t + hh * 0.06, r: o.r - w * 0.1, b: o.b - hh * 0.02 };
      if (mt.type === 'hop') r.t -= mt.height * ch;
      if (mt.type === 'peck') { r.l -= w * 0.12; r.r += w * 0.12; }
      if (mt.type === 'drift') { r.l -= mt.dx * cw; r.r += mt.dx * cw; }
      if (mt.type === 'fly' && !this.still.matches) {
        // бабочка: где она реально пролетит, пока висит подпись (полёт задан формулой — путь известен заранее)
        const xs: number[] = [], ys: number[] = [];
        for (let k = 0; k <= 12; k++) {
          const tt = now + (k / 12) * LABEL_S;
          xs.push(mt.dx * cw * Math.sin(tt * 0.9));
          ys.push(mt.dy * ch * Math.sin(tt * 1.7));
        }
        r.l += Math.min(...xs); r.r += Math.max(...xs); r.t += Math.min(...ys); r.b += Math.max(...ys);
      }
      return r;
    };
    const r0 = this.el.getBoundingClientRect();
    const others = [
      ...this.items.filter((n) => n !== a).map(reach),
      ...this.avoid.map((e) => e.getBoundingClientRect()).map((r) => ({ l: r.left - r0.left, t: r.top - r0.top, r: r.right - r0.left, b: r.bottom - r0.top })),
    ];
    const mo = this.moBox();
    const pill = h('div', { class: 'fs-label', style: `animation-duration:${LABEL_S}s` }, line.label);
    this.labels.append(pill);
    const pw = pill.offsetWidth, ph = pill.offsetHeight;
    const gap = 0.012 * ch, tail = 0.03 * ch * (this.def.screen ? 0.45 : 1), pad = 4, edge = 14;
    const overlap = (x: number, y: number, o: Rect) =>
      Math.max(0, Math.min(x + pw, o.r) - Math.max(x, o.l)) * Math.max(0, Math.min(y + ph, o.b) - Math.max(y, o.t));
    type Spot = { x: number; y: number; side: 'down' | 'up' | 'left' | 'right' };
    const spots: Spot[] = [];
    const yAbove = me.t - gap - tail - ph;
    // сверху: по центру, потом сдвиги вдоль зверя (хвостик остаётся над ним)
    const span = Math.max(0, pw / 2 - edge);
    for (const k of [0, 0.35, -0.35, 0.7, -0.7, 1, -1]) spots.push({ x: cx - pw / 2 + k * span, y: yAbove, side: 'down' });
    // сбоку: справа и слева — на уровне середины, выше и ниже
    for (const dy of [0, -0.3, 0.3])
      spots.push({ x: me.r + gap + tail, y: cy - ph / 2 + dy * (me.b - me.t), side: 'left' }, { x: me.l - gap - tail - pw, y: cy - ph / 2 + dy * (me.b - me.t), side: 'right' });
    // весь экран: снизу (солнце и облака у верхнего края)
    if (this.def.screen) for (const k of [0, 0.35, -0.35, 0.7, -0.7, 1, -1]) spots.push({ x: cx - pw / 2 + k * span, y: me.b + gap + tail, side: 'up' });
    let best: Spot | null = null, bestScore = Infinity;
    spots.forEach((s, i) => {
      const fits = s.x >= pad && s.x + pw <= W - pad && s.y >= pad && s.y + ph <= H - pad;
      const animals = others.reduce((n, o) => n + overlap(s.x, s.y, o), 0) + overlap(s.x, s.y, me);
      const score = (fits ? 0 : 1e7) + animals * 1000 + overlap(s.x, s.y, mo) + i;
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    });
    const s = best ?? spots[0];
    const x = Math.max(pad, Math.min(W - pw - pad, s.x)), y = Math.max(pad, Math.min(H - ph - pad, s.y));
    pill.classList.add(`tail-${s.side}`);
    Object.assign(pill.style, { left: `${x}px`, top: `${y}px` });
    pill.style.setProperty('--tail', `${s.side === 'down' || s.side === 'up' ? Math.max(14, Math.min(pw - 14, cx - x)) : ph / 2}px`);
    this.label$ = { a, el: pill, flyAt: fly ? now : 0 };
    window.setTimeout(() => {
      pill.remove();
      if (this.label$?.el === pill) this.label$ = null;
    }, LABEL_S * 1000 + 50);
  }

  destroy() {
    this.dead = true;
    this.greet?.off();
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
  }
}

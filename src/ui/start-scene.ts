// Первый экран: живая поляна со зверями и Мо (Доп-3, принято Герхардом 10.12.2026 — «Да, отлично»; числа из пробы).
// Сцена задаётся данными (content/start/scene.json), слова и подписи — в языковом пакете (pack.start, pack.startHello).
// Слои снизу вверх: фон, звери и Мо по scene.layers, подписи, облачко. Движение — только transform и opacity.
// - Звери двигаются сами: hop (прыжок с лёгким сжатием), peck (два клевка), sway (покачивание), fly (петля, крылья машут).
// - Мо справа, рот закрыт; открывается только под слово (дорожка рта). Позы stand / gest_up / gest_open / thanks —
//   зеркально (к поляне), gest_point — без зеркала (палец на зверей). Смена позы — короткая «пружинка» 0,2 с.
//   Покой: дыхание; раз в 6–9 с случайный жест на 1,0–1,2 с; нажатие на Мо — машет, без звука.
// - Нажатие на зверя: прыжок и ×1,12, синяя подпись над ним (1,9 с), Мо показывает пальцем и говорит слово.
//   Кружка-пальца нет. Новое нажатие обрывает прошлое слово. Зона нажатия — не меньше 44×44.
// - Облачко «Hello! I'm Mo.» — один раз за запуск, без звука.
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
  | { type: 'sway'; speed: number; angle: number; shift: number }
  | { type: 'fly'; dx: number; dy: number; flap: number; tilt: number };

export interface SceneAnimal {
  img: string;
  x: number;
  bottom: number;
  h: number;
  shadow?: number;
  jump: number;
  word: string;
  motion: Motion;
}

export interface StartSceneDef {
  background: string;
  layers: string[];
  animals: Record<string, SceneAnimal>;
  mo: { feet: [number, number]; height: number; shadow: number };
}

const MO_POSES: readonly PoseId[] = ['stand', 'gest_up', 'gest_open', 'thanks', 'gest_point'];
const MIRRORED: readonly PoseId[] = ['stand', 'gest_up', 'gest_open', 'thanks'];
/** Прыжок по нажатию, с. */
const TAP_S = 0.55;
/** Подпись висит, с. */
const LABEL_S = 1.9;
/** Мо показывает пальцем, с. */
const POINT_S = 1.5;
/** Облачко: появляется на 0,3 с, уходит к 3,6 с. */
const HELLO = [0.3, 3.6] as const;

/** Облачко — один раз за запуск приложения. */
let greeted = false;

const pulse = (t: number, period: number, phase: number, dur: number) => {
  const p = ((((t - phase) % period) + period) % period) / dur;
  return p >= 0 && p <= 1 ? Math.sin(Math.PI * p) : 0;
};

interface Animal {
  id: string;
  def: SceneAnimal;
  wrap: HTMLDivElement;
  img: HTMLImageElement;
  shadow: HTMLDivElement | null;
  aspect: number;
  tapAt: number;
}

export class StartScene {
  readonly el: HTMLDivElement;
  private animals: Animal[] = [];
  private fig = new MoFigure(MO_POSES, 'fs-mo-fig', MIRRORED);
  private moShadow: HTMLDivElement;
  private labels: HTMLDivElement;
  /** Подпись, которая сейчас висит: едет вместе со своим зверем. */
  private label$: { a: Animal; el: HTMLDivElement; flyAt: number } | null = null;
  private raf = 0;
  private t0 = performance.now();
  private W = 0;
  private H = 0;
  private still = matchMedia('(prefers-reduced-motion: reduce)');
  private ro: ResizeObserver;
  /** Поза Мо, когда поставлена (с) и до какого времени (с; 0 — пока не сменят). */
  private pose: { id: PoseId; at: number; until: number; wave: boolean } = { id: 'stand', at: -1, until: 0, wave: false };
  private nextIdle = 0;

  constructor(private app: App, private def: StartSceneDef) {
    const pack = app.content.pack;
    const bg = h('img', { class: 'fs-bgimg', src: url(def.background), alt: '', draggable: 'false' });
    this.moShadow = h('div', { class: 'fs-shadow' });
    const layers: HTMLElement[] = [];
    for (const id of def.layers) {
      if (id === 'mo') {
        layers.push(this.moShadow, this.fig.el);
        continue;
      }
      const a = def.animals[id];
      if (!a) continue;
      const img = h('img', { class: 'fs-an-img', src: url(a.img), alt: '', draggable: 'false' });
      const wrap = h('div', { class: 'fs-an', 'data-id': id }, img);
      const shadow = a.shadow ? h('div', { class: 'fs-shadow' }) : null;
      const it: Animal = { id, def: a, wrap, img, shadow, aspect: 0.8, tapAt: -9 };
      img.addEventListener('load', () => {
        it.aspect = img.naturalWidth / img.naturalHeight || 0.8;
        this.layout();
      });
      this.animals.push(it);
      if (shadow) layers.push(shadow);
      layers.push(wrap);
      const line = pack.start?.[a.word];
      if (line?.audio) void loadTrack(url(`${pack.audioDir}/${line.audio}`));
    }
    this.labels = h('div', { class: 'fs-labels' });
    const kids: HTMLElement[] = [bg, ...layers, this.labels];
    // облачко — один раз за запуск приложения, без звука
    if (!greeted && pack.startHello) {
      greeted = true;
      kids.push(h('div', { class: 'fs-bubble fs-hello', style: `animation-duration:${HELLO[1]}s` }, pack.startHello));
      // Мо машет одной рукой, пока висит облачко
      this.setPose('gest_up', HELLO[1] - 0.1 - (HELLO[0] + 0.05), true, HELLO[0] + 0.05);
    }
    this.el = h('div', { class: 'fs-scene' }, ...kids);
    app.audio.preload(this.animals.map((a) => this.wordUrl(a)));
    onTap(this.el, (ev) => this.tap(ev));
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(this.el);
    this.nextIdle = 6 + Math.random() * 3;
    const loop = (now: number) => {
      this.frame((now - this.t0) / 1000);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private wordUrl(a: Animal): string | null {
    const p = this.app.content.pack;
    const line = p.start?.[a.def.word];
    return line?.audio ? url(`${p.audioDir}/${line.audio}`) : null;
  }

  private layout() {
    this.W = this.el.clientWidth;
    this.H = this.el.clientHeight;
    if (!this.W || !this.H) return;
    const { W, H } = this;
    this.el.style.setProperty('--hh', `${H}px`);
    for (const a of this.animals) {
      const hh = a.def.h * H, ww = hh * a.aspect;
      Object.assign(a.wrap.style, { left: `${a.def.x * W - ww / 2}px`, top: `${a.def.bottom * H - hh}px`, width: `${ww}px`, height: `${hh}px` });
      if (a.shadow) {
        const sw = (a.def.shadow ?? 0) * W, sh = 0.03 * H;
        Object.assign(a.shadow.style, { left: `${a.def.x * W - sw / 2}px`, top: `${a.def.bottom * H - sh / 2}px`, width: `${sw}px`, height: `${sh}px` });
      }
    }
    const m = this.def.mo;
    const fx = m.feet[0] * W, fy = m.feet[1] * H;
    this.fig.el.style.cssText = `left:0;top:0;width:${W}px;height:${H}px;transform-origin:${fx}px ${fy}px`;
    this.fig.fit(fx, fy, m.height * H);
    const sw = m.shadow * W, sh = 0.035 * H;
    Object.assign(this.moShadow.style, { left: `${fx - sw / 2}px`, top: `${fy - 0.01 * H - sh / 2}px`, width: `${sw}px`, height: `${sh}px` });
  }

  // ------------------------------------------------------------------ кадр
  private frame(t: number) {
    const { W, H } = this;
    if (!W || !H) return;
    const still = this.still.matches;
    for (const a of this.animals) {
      const m = a.def.motion;
      const k = still ? 0 : Math.max(0, Math.sin((Math.PI * (t - a.tapAt)) / TAP_S) * (t - a.tapAt < TAP_S ? 1 : 0));
      let dx = 0, dy = -a.def.jump * H * k, rot = 0, sx = 1 + 0.12 * k, sy = 1 + 0.12 * k, sh = 1;
      if (!still) {
        if (m.type === 'hop') {
          const j = pulse(t, m.every, m.phase, m.dur);
          dy -= m.height * H * j;
          sx -= m.squash[0] * j;
          sy += m.squash[1] * j;
          sh = 1 - 0.26 * j;
        } else if (m.type === 'peck') {
          rot = m.angle * (pulse(t, m.every, m.phase, m.dur) + pulse(t, m.every, m.phase + m.gap, m.dur));
        } else if (m.type === 'sway') {
          dx = m.shift * H * Math.sin(t * m.speed);
          rot = m.angle * Math.sin(t * m.speed);
        } else if (m.type === 'fly') {
          dx = m.dx * W * Math.sin(t * 0.9);
          dy += m.dy * H * Math.sin(t * 1.7);
          rot = m.tilt * Math.sin(t * 0.9);
          sx *= 0.5 + 0.5 * Math.abs(Math.sin(t * m.flap));
        }
      }
      a.img.style.transform = `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${sx.toFixed(3)},${sy.toFixed(3)})`;
      // подпись едет вместе со зверем (место выбрано в момент нажатия; бабочка — от точки полёта в тот момент)
      if (this.label$?.a === a) {
        const f = this.label$.flyAt && m.type === 'fly' ? m : null;
        const fx = f ? f.dx * W * Math.sin(this.label$.flyAt * 0.9) : 0, fy = f ? f.dy * H * Math.sin(this.label$.flyAt * 1.7) : 0;
        this.label$.el.style.translate = `${(dx - fx).toFixed(1)}px ${(dy - fy).toFixed(1)}px`;
      }
      if (a.shadow) a.shadow.style.transform = `scaleX(${sh.toFixed(3)})`;
    }
    this.moFrame(t, still);
  }

  private moFrame(t: number, still: boolean) {
    const p = this.pose;
    if (p.at >= 0 && t >= p.at && this.fig.pose !== p.id) {
      this.fig.setPose(p.id);
    }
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
    this.fig.setMouth(mouthNow(this.app.audio));
    const H = this.H;
    if (still) {
      this.fig.el.style.transform = '';
      return;
    }
    const d = t - this.pose.at;
    let bob = 0.0064 * H * Math.sin(t * 2.2), rot = 0;
    const cur = this.pose.id;
    if (this.pose.wave && cur === 'gest_up') rot = 3.5 * Math.sin(d * 7) * Math.min(1, Math.max(0, (this.pose.until - t) / 0.4));
    if (cur === 'thanks') bob += 0.0107 * H * Math.abs(Math.sin(d * 10));
    if (cur === 'gest_open') bob += 0.0086 * H * Math.sin((d * Math.PI) / 1.2);
    const pop = this.pose.at >= 0 && d >= 0 ? Math.max(0, 1 - d / 0.22) : 0;
    const sy = 1 - 0.06 * Math.sin(Math.PI * pop), sx = 1 + 0.04 * Math.sin(Math.PI * pop);
    this.fig.el.style.transform = `translate(0,${(-bob).toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${sx.toFixed(3)},${sy.toFixed(3)})`;
  }

  /** Поза на dur с (с момента from, по умолчанию сейчас); wave — машет (покачивание вокруг ступней). */
  private setPose(id: PoseId, dur: number, wave: boolean, from?: number) {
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
      // машет рукой, без звука
      this.setPose('gest_up', 1.4, true);
      return;
    }
    hit.tapAt = now;
    this.label(hit, now);
    this.setPose('gest_point', POINT_S, false, now + 0.05);
    const u = this.wordUrl(hit);
    const line = this.app.content.pack.start?.[hit.def.word];
    // новое нажатие обрывает прошлое слово (play сам останавливает прежний звук)
    if (u && line) void this.app.audio.play([{ url: u, text: line.text }]);
  }

  /** Кто под пальцем: сверху вниз по слоям; зона нажатия не меньше 44×44. */
  private hitTest(x: number, y: number): Animal | 'mo' | null {
    const inflate = (r: DOMRect) => {
      const w = Math.max(44, r.width), h = Math.max(44, r.height);
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      return x >= cx - w / 2 && x <= cx + w / 2 && y >= cy - h / 2 && y <= cy + h / 2;
    };
    for (const id of [...this.def.layers].reverse()) {
      if (id === 'mo') {
        const r = this.el.getBoundingClientRect();
        const fx = r.left + this.def.mo.feet[0] * r.width, fy = r.top + this.def.mo.feet[1] * r.height, body = this.def.mo.height * r.height;
        if (x >= fx - body * 0.38 && x <= fx + body * 0.38 && y >= fy - body * 0.97 && y <= fy) return 'mo';
        continue;
      }
      const a = this.animals.find((n) => n.id === id);
      if (a && inflate(a.img.getBoundingClientRect())) return a;
    }
    return null;
  }

  /**
   * Синяя подпись (Доп-4, Герхард 10.12.2026): вплотную над своим зверем и не закрывает других зверей; если сверху места
   * нет — сбоку. Места пробуются по порядку: сверху по центру, сверху со сдвигом, справа, слева; выбирается первое,
   * которое не задевает других зверей (Мо — запасное препятствие: его можно закрыть, только если иначе никак).
   * Подпись едет вместе со зверем (прыжок, полёт бабочки), поэтому остаётся вплотную.
   */
  private label(a: Animal, now: number) {
    const line = this.app.content.pack.start?.[a.def.word];
    if (!line?.label) return;
    this.labels.replaceChildren();
    const { W, H } = this;
    const fly = a.def.motion.type === 'fly' && !this.still.matches ? a.def.motion : null;
    const box = (n: Animal, withFly: boolean) => {
      const hh = n.def.h * H, ww = hh * n.aspect;
      const f = withFly && n.def.motion.type === 'fly' && !this.still.matches ? n.def.motion : null;
      const dx = f ? f.dx * W * Math.sin(now * 0.9) : 0, dy = f ? f.dy * H * Math.sin(now * 1.7) : 0;
      return { l: n.def.x * W - ww / 2 + dx, t: n.def.bottom * H - hh + dy, r: n.def.x * W + ww / 2 + dx, b: n.def.bottom * H + dy };
    };
    const me = box(a, true);
    const cx = (me.l + me.r) / 2, cy = (me.t + me.b) / 2;
    // соседи — с запасом на их собственное движение (прыжок, клевок, петля бабочки) и по самой фигурке, без прозрачных краёв
    const reach = (n: Animal) => {
      const o = box(n, false), w = o.r - o.l, hh = o.b - o.t, mt = n.def.motion;
      const r = { l: o.l + w * 0.1, t: o.t + hh * 0.06, r: o.r - w * 0.1, b: o.b - hh * 0.02 };
      if (mt.type === 'hop') r.t -= mt.height * H;
      if (mt.type === 'peck') { r.l -= w * 0.12; r.r += w * 0.12; }
      if (mt.type === 'fly' && !this.still.matches) {
        // бабочка: где она реально пролетит, пока висит подпись (полёт задан формулой — путь известен заранее)
        const xs: number[] = [], ys: number[] = [];
        for (let k = 0; k <= 12; k++) {
          const tt = now + (k / 12) * LABEL_S;
          xs.push(mt.dx * W * Math.sin(tt * 0.9));
          ys.push(mt.dy * H * Math.sin(tt * 1.7));
        }
        r.l += Math.min(...xs); r.r += Math.max(...xs); r.t += Math.min(...ys); r.b += Math.max(...ys);
      }
      return r;
    };
    const others = this.animals.filter((n) => n !== a).map(reach);
    const m = this.def.mo, body = m.height * H;
    const mo = { l: m.feet[0] * W - body * 0.36, t: m.feet[1] * H - body * 0.95, r: m.feet[0] * W + body * 0.36, b: m.feet[1] * H };
    const pill = h('div', { class: 'fs-label', style: `animation-duration:${LABEL_S}s` }, line.label);
    this.labels.append(pill);
    const pw = pill.offsetWidth, ph = pill.offsetHeight;
    const gap = 0.012 * H, tail = 0.03 * H, pad = 4, edge = 14;
    const overlap = (x: number, y: number, o: { l: number; t: number; r: number; b: number }) =>
      Math.max(0, Math.min(x + pw, o.r) - Math.max(x, o.l)) * Math.max(0, Math.min(y + ph, o.b) - Math.max(y, o.t));
    type Spot = { x: number; y: number; side: 'down' | 'left' | 'right' };
    const spots: Spot[] = [];
    const yAbove = me.t - gap - tail - ph;
    // сверху: по центру, потом сдвиги вдоль зверя (хвостик остаётся над ним)
    const span = Math.max(0, pw / 2 - edge);
    for (const k of [0, 0.35, -0.35, 0.7, -0.7, 1, -1]) spots.push({ x: cx - pw / 2 + k * span, y: yAbove, side: 'down' });
    // сбоку: справа и слева — на уровне середины, выше и ниже
    for (const dy of [0, -0.3, 0.3])
      spots.push({ x: me.r + gap + tail, y: cy - ph / 2 + dy * (me.b - me.t), side: 'left' }, { x: me.l - gap - tail - pw, y: cy - ph / 2 + dy * (me.b - me.t), side: 'right' });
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
    pill.style.setProperty('--tail', `${s.side === 'down' ? Math.max(14, Math.min(pw - 14, cx - x)) : ph / 2}px`);
    this.label$ = { a, el: pill, flyAt: fly ? now : 0 };
    window.setTimeout(() => {
      pill.remove();
      if (this.label$?.el === pill) this.label$ = null;
    }, LABEL_S * 1000 + 50);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
  }
}

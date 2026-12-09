// Картинка сказки по кадрам (Дополнение 2, принято Герхардом 10.12.2026): на каждое предложение — свой НЕПОДВИЖНЫЙ кадр
// той же картинки (общий или крупный план из shots.json), камера не едет и не приближается. Смена кадра и картинки —
// перекрёстное растворение 280 мс (два слоя). Кадр всегда заполняет рамку; лишнее обрезается.
// Поверх — эффекты кодом: дождь (сильный / слабый, в координатах рамки) и моргание совёнка (в координатах картинки).
// При prefers-reduced-motion эффекты выключены, кадры остаются.
// Источник кадра — mediaFor(): сейчас неподвижная картинка; позже на её место встанет зацикленное видео
// (<video loop muted playsinline>) с теми же кадрами — остальной код не меняется.
import { url } from '../content/loader.ts';
import { frameOf, frameRect, pictureUrl, type Frame, type StoryMeta, type StoryShots } from '../stories/story.ts';
import { h } from './dom.ts';

/** Смена кадра, мс (как в CSS .st-layer). */
export const XFADE_MS = 280;

interface Layer {
  el: HTMLDivElement;
  media: HTMLImageElement | null;
  p: number;
  frame: Frame;
}

/** Источник картинки p: пока неподвижная картинка (позже — видео с теми же кадрами). */
function mediaFor(meta: StoryMeta, p: number): HTMLImageElement {
  return h('img', { class: 'st-media', src: url(pictureUrl(meta, p)), alt: '', draggable: 'false' });
}

const ready = (m: HTMLImageElement) => (m.complete && m.naturalWidth ? Promise.resolve() : m.decode().catch(() => {}));

export class StoryPicture {
  readonly el: HTMLDivElement;
  private layers: Layer[];
  private front = 0;
  private key = '';
  private token = 0;
  private fading = 0;
  private fx: HTMLCanvasElement;
  private ro: ResizeObserver;
  private raf = 0;
  private still = matchMedia('(prefers-reduced-motion: reduce)');
  private drops: { x: number; y: number; v: number }[] = [];
  private nextBlink = 0;
  private blinkAt = -1;
  private iw: number;
  private ih: number;

  constructor(private meta: StoryMeta, private shots: StoryShots | null) {
    [this.iw, this.ih] = meta.size ?? [800, 1200];
    this.layers = [0, 1].map(() => ({ el: h('div', { class: 'st-layer' }), media: null, p: 0, frame: [0.5, 0.5, 1] as Frame }));
    this.fx = h('canvas', { class: 'st-fx' });
    this.el = h('div', { class: 'st-pic' }, ...this.layers.map((l) => l.el), this.fx);
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(this.el);
    // капли — в долях рамки (как в пробе: 90 штук, разброс скорости 0,75–1,25)
    let seed = 4;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    this.drops = Array.from({ length: 90 }, () => ({ x: rnd() * 1.3, y: rnd(), v: 0.75 + rnd() * 0.5 }));
    const loop = (t: number) => {
      this.draw(t);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** Показать кадр name картинки p (растворением; первый показ — сразу). */
  show(p: number, name: string) {
    const key = `${p}:${name}`;
    if (key === this.key) return;
    const first = !this.key;
    this.key = key;
    const my = ++this.token;
    const back = this.layers[first ? this.front : 1 - this.front];
    if (back.p !== p || !back.media) {
      back.media?.remove();
      back.media = mediaFor(this.meta, p);
      back.p = p;
      back.el.append(back.media);
    }
    back.frame = frameOf(this.shots, p, name);
    this.place(back);
    const swap = () => {
      if (my !== this.token) return;
      if (first) {
        back.el.classList.add('on');
        return;
      }
      const cur = this.layers[this.front];
      back.el.classList.add('on');
      cur.el.classList.remove('on');
      this.front = 1 - this.front;
      this.fading = performance.now() + XFADE_MS;
    };
    void ready(back.media).then(swap);
  }

  private layout() {
    for (const l of this.layers) this.place(l);
    const r = this.el.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.fx.width = Math.round(r.width * dpr);
    this.fx.height = Math.round(r.height * dpr);
  }

  /** Кадр слоя: картинка масштабируется и сдвигается так, чтобы кадр занял всю рамку. */
  private place(l: Layer) {
    if (!l.media) return;
    const { clientWidth: cw, clientHeight: ch } = this.el;
    if (!cw || !ch) return;
    const f = frameRect(l.frame, this.iw, this.ih, cw / ch);
    const s = cw / f.w;
    Object.assign(l.media.style, {
      width: `${this.iw * s}px`,
      height: `${this.ih * s}px`,
      transform: `translate(${-f.x * s}px, ${-f.y * s}px)`,
    });
  }

  // ------------------------------------------------------------------ дождь и моргание
  private draw(now: number) {
    const c = this.fx.getContext('2d');
    if (!c) return;
    const W = this.fx.width, H = this.fx.height;
    c.clearRect(0, 0, W, H);
    const front = this.layers[this.front];
    const p = front.p;
    const fx = this.shots?.effects;
    if (!p || !fx || this.still.matches) return;
    const heavy = fx.rain?.heavy?.includes(p), light = fx.rain?.light?.includes(p);
    if (heavy || light) {
      // в координатах рамки (проба: рамка 672×840, 820 px/с вниз, 150 px/с вбок, штрих 6×30, 40 %)
      const k = H / 840, t = now / 1000;
      c.strokeStyle = heavy ? 'rgba(235,243,255,0.41)' : 'rgba(235,243,255,0.22)';
      c.lineWidth = Math.max(1, 2 * k);
      c.lineCap = 'round';
      c.beginPath();
      const n = heavy ? this.drops.length : this.drops.length / 2;
      for (let i = 0; i < n; i++) {
        const d = this.drops[i];
        const y = ((d.y * H + t * 820 * k * d.v) % (H + 60 * k)) - 30 * k;
        const span = W + 200 * k;
        const x = ((((d.x * span - t * 150 * k * d.v) % span) + span) % span) - 100 * k;
        c.moveTo(x, y);
        c.lineTo(x - 6 * k, y + 30 * k);
      }
      c.stroke();
    }
    const bl = fx.blink?.[String(p)];
    if (bl && now >= this.fading) this.blink(c, now, bl, front.frame);
  }

  /** Моргание: закрытие 100 мс, закрыто 100, открытие 100; раз в 2–4 с. */
  private blink(c: CanvasRenderingContext2D, now: number, bl: { lid: string; eyes: [number, number, number, number][] }, frame: Frame) {
    if (!this.nextBlink) this.nextBlink = now + 2000 + Math.random() * 2000;
    if (this.blinkAt < 0 && now >= this.nextBlink) this.blinkAt = now;
    if (this.blinkAt < 0) return;
    const d = now - this.blinkAt;
    if (d >= 300) {
      this.blinkAt = -1;
      this.nextBlink = now + 2000 + Math.random() * 2000;
      return;
    }
    const amt = d < 100 ? d / 100 : d < 200 ? 1 : 1 - (d - 200) / 100;
    const W = this.fx.width;
    const f = frameRect(frame, this.iw, this.ih, this.fx.width / this.fx.height);
    const s = W / f.w;
    const [lr, lg, lb] = [1, 3, 5].map((i) => parseInt(bl.lid.slice(i, i + 2), 16));
    const tone = (k: number) => `rgb(${Math.round(lr * k)},${Math.round(lg * k)},${Math.round(lb * k)})`;
    for (const [cx, cy, rx, ry] of bl.eyes) {
      const X = (cx * this.iw - f.x) * s, Y = (cy * this.ih - f.y) * s;
      const RX = rx * this.iw * s * 1.08, RY = ry * this.ih * s * 1.08;
      const top = Y - RY, edge = top + 2 * RY * amt;
      c.save();
      // веко опускается до края edge: срез снизу — резкий (край века), по контуру глаза — мягкий
      c.beginPath();
      c.rect(X - RX * 2, top - RY, RX * 4, edge - top + RY);
      c.clip();
      // цвет перьев вокруг глаза, книзу чуть темнее (как в пробе)
      const g = c.createLinearGradient(0, top, 0, top + 2 * RY);
      g.addColorStop(0, tone(1));
      g.addColorStop(1, tone(0.94));
      c.fillStyle = g;
      c.shadowColor = tone(0.98);
      c.shadowBlur = RY * 0.45;
      c.beginPath();
      c.ellipse(X, Y, RX * 0.96, RY * 0.96, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
      if (amt > 0.45) {
        // край века — тёмная дуга закрытого глаза
        c.strokeStyle = tone(0.5);
        c.lineWidth = Math.max(1.2, RY * 0.13);
        c.lineCap = 'round';
        const y0 = Math.min(edge, Y + RY * 0.92);
        c.beginPath();
        c.moveTo(X - RX * 0.82, y0 - RY * 0.14);
        c.quadraticCurveTo(X, y0 + RY * 0.16, X + RX * 0.82, y0 - RY * 0.14);
        c.stroke();
      }
    }
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
  }
}

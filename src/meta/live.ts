// Вещи оживают по тапу (тикет 07): анимация кодом, 1–2 секунды. Координаты — кадр двора 393×760.
import { h } from '../ui/dom.ts';
import { STAR } from '../ui/icons.ts';
import { A } from './base.ts';
import wheels from './bike-wheels.json';
import parts from './house-parts.json';
import { HOUSE_POS, MO_POS, THINGS } from './myhome.ts';

/** Размеры картинок (px) — для высоты по ширине. */
export const SIZES: Record<string, [number, number]> = {
  house: [720, 693], mo: [659, 720], mo_happy: [665, 720], mo_sit: [665, 720],
  flowers: [720, 350], mailbox: [501, 720], fence: [720, 510], doghouse: [720, 648], puppy: [607, 720], bench: [680, 720],
  lamp: [434, 720], apple_tree: [616, 720], telescope: [603, 720], bike: [720, 627], car: [720, 576],
};

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
  /** Масштаб картинки: пиксели картинки → кадр. */
  k: number;
}

/** Где стоит вещь в кадре: POS (left, bottom, width) → прямоугольник. */
export function boxOf(id: string): Box {
  const [l, b, w] = id === 'house' ? HOUSE_POS : id === 'mo' ? MO_POS : THINGS[id].pos!;
  const [sw, sh] = SIZES[id];
  const height = (w * sh) / sw;
  return { left: l, top: b - height, width: w, height, k: w / sw };
}

/** Точка картинки вещи (в её пикселях) → кадр. */
const at = (id: string, x: number, y: number) => {
  const b = boxOf(id);
  return { x: b.left + x * b.k, y: b.top + y * b.k };
};

export interface LiveCtx {
  scr: HTMLElement;
  el?: HTMLElement;
  house: HTMLElement;
  mo: HTMLElement;
}

const layer = (ctx: LiveCtx, el: HTMLElement) => {
  el.classList.add('mh-live');
  ctx.scr.append(el);
  return el;
};
const imgAt = (ctx: LiveCtx, src: string, left: number, top: number, width: number, z = 7) =>
  layer(ctx, h('img', { class: 'mh-im', src: A(src), alt: '', style: `left:${left}px;top:${top}px;width:${width}px;z-index:${z}` }));
const done = (a: Animation) => a.finished.catch(() => undefined);
/** Картинка загружена и готова, чтобы замена не мигнула. */
const preload = (src: string) => {
  const i = new Image();
  i.src = src;
  return i.decode().catch(() => undefined);
};
/** Слой вещи: новое поверх неё, но под тем, что стоит ближе. */
const zOf = (el?: HTMLElement, dflt = 7) => (el ? Number(el.style.zIndex) || dflt : dflt);

/** Оживить вещь (или часть дома). */
export async function live(id: string, ctx: LiveCtx): Promise<void> {
  const fn = LIVE[id];
  if (fn) await fn(ctx);
}

const LIVE: Record<string, (ctx: LiveCtx) => Promise<void>> = {
  /** Стены: лёгкое покачивание дома. */
  async walls(ctx) {
    await done(ctx.house.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-1.6deg)' }, { transform: 'rotate(1.4deg)' }, { transform: 'rotate(-0.8deg)' }, { transform: 'rotate(0)' }], { duration: 900, easing: 'ease-in-out' }));
  },
  /** Дверь открывается и закрывается. */
  async door(ctx) {
    const [x, y, w] = parts.doorBox;
    const p = at('house', x, y);
    const k = boxOf('house').k;
    const gap = imgAt(ctx, 'assets/myhome/door_gap.webp', p.x, p.y, w * k, zOf(ctx.house));
    const door = imgAt(ctx, 'assets/myhome/door.webp', p.x, p.y, w * k, zOf(ctx.house));
    door.style.transformOrigin = '0% 50%';
    await done(door.animate([
      { transform: 'perspective(120px) rotateY(0deg)' },
      { transform: 'perspective(120px) rotateY(-72deg)', offset: 0.35 },
      { transform: 'perspective(120px) rotateY(-72deg)', offset: 0.65 },
      { transform: 'perspective(120px) rotateY(0deg)' },
    ], { duration: 1600, easing: 'ease-in-out' }));
    gap.remove();
    door.remove();
  },
  /** В окне загорается тёплый свет. */
  async window(ctx) {
    const [x, y, w] = parts.windowBox;
    const p = at('house', x, y);
    const light = imgAt(ctx, 'assets/myhome/window_light.webp', p.x, p.y, w * boxOf('house').k, zOf(ctx.house));
    await done(light.animate([{ opacity: 0 }, { opacity: 0.92, offset: 0.25 }, { opacity: 0.92, offset: 0.75 }, { opacity: 0 }], { duration: 1700 }));
    light.remove();
  },
  /** На крышу садится птичка и улетает. */
  async roof(ctx) {
    const r = at('house', parts.roofTop[0], parts.roofTop[1]);
    const w = 26, hh = (w * 625) / 720;
    const bird = imgAt(ctx, 'assets/myhome/bird.webp', 0, 0, w);
    const land = { x: r.x - w / 2, y: r.y - hh + 3 };
    await done(bird.animate([
      { transform: `translate(${land.x + 120}px, ${land.y - 70}px) rotate(-12deg)` },
      { transform: `translate(${land.x}px, ${land.y}px)`, offset: 0.35 },
      { transform: `translate(${land.x}px, ${land.y}px) translateY(-2px)`, offset: 0.5 },
      { transform: `translate(${land.x}px, ${land.y}px)`, offset: 0.65 },
      { transform: `translate(${land.x + 140}px, ${land.y - 110}px) rotate(-14deg)` },
    ], { duration: 2000, easing: 'ease-in-out' }));
    bird.remove();
  },
  /** Из трубы идёт дым. */
  async chimney(ctx) {
    const c = at('house', parts.chimneyTop[0], parts.chimneyTop[1]);
    const puffs = [0, 1, 2, 3].map((i) => {
      const s = layer(ctx, h('div', { class: 'mh-smoke', style: `left:${c.x - 6}px;top:${c.y - 8}px` }));
      return s.animate([
        { transform: 'translate(0,0) scale(.6)', opacity: 0 },
        { transform: 'translate(2px,-10px) scale(1)', opacity: 0.85, offset: 0.25 },
        { transform: `translate(${8 + i * 2}px,-44px) scale(2.2)`, opacity: 0 },
      ], { duration: 1300, delay: i * 260, easing: 'ease-out', fill: 'backwards' });
    });
    await Promise.all(puffs.map(done));
    ctx.scr.querySelectorAll('.mh-smoke').forEach((e) => e.remove());
  },
  /** Прилетает бабочка. */
  async flowers(ctx) {
    const b = boxOf('flowers');
    const w = 22;
    const bf = imgAt(ctx, 'assets/myhome/butterfly.webp', 0, 0, w);
    const tx = b.left + b.width / 2 - w / 2, ty = b.top - 14;
    const fly = bf.animate([
      { transform: `translate(${tx - 110}px, ${ty - 80}px)` },
      { transform: `translate(${tx - 40}px, ${ty - 40}px)`, offset: 0.3 },
      { transform: `translate(${tx}px, ${ty}px)`, offset: 0.55 },
      { transform: `translate(${tx + 6}px, ${ty - 4}px)`, offset: 0.75 },
      { transform: `translate(${tx + 120}px, ${ty - 90}px)` },
    ], { duration: 2000, easing: 'ease-in-out' });
    const flap = bf.animate([{ scale: '1 1' }, { scale: '0.5 1' }, { scale: '1 1' }], { duration: 160, iterations: 12 });
    await done(fly);
    flap.cancel();
    bf.remove();
  },
  /** Из ящика выпрыгивает письмо. */
  async mailbox(ctx) {
    const b = boxOf('mailbox');
    const w = 22;
    const l = imgAt(ctx, 'assets/myhome/letter.webp', b.left + b.width / 2 - w / 2, b.top + b.height * 0.18, w, zOf(ctx.el));
    ctx.el?.before(l); // из-за ящика, не поверх него
    await done(l.animate([
      { transform: 'translateY(8px) rotate(0)', opacity: 1 },
      { transform: 'translateY(-24px) rotate(-14deg)', opacity: 1, offset: 0.35 },
      { transform: 'translateY(-22px) rotate(-10deg)', opacity: 1, offset: 0.7 },
      { transform: 'translateY(8px) rotate(0)', opacity: 1 },
    ], { duration: 1600, easing: 'ease-in-out' }));
    l.remove();
  },
  /** Мо садится на скамейку и возвращается. */
  async bench(ctx) {
    const b = boxOf('bench');
    const w = 54, hh = (w * 720) / 665;
    ctx.mo.style.visibility = 'hidden';
    const sit = imgAt(ctx, 'assets/myhome/mo_sit.webp', b.left + (b.width - w) / 2, b.top + b.height * 0.62 - hh * 0.75, w, zOf(ctx.el));
    await done(sit.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none', offset: 0.15 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: 1800 }));
    sit.remove();
    ctx.mo.style.visibility = '';
  },
  /** Загорается свет вокруг плафона. */
  async lamp(ctx) {
    const c = at('lamp', 200, 360);
    const g = layer(ctx, h('div', { class: 'mh-glow', style: `left:${c.x - 32}px;top:${c.y - 32}px;width:64px;height:64px` }));
    await done(g.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'scale(1)', offset: 0.3 }, { opacity: 0.85, offset: 0.7 }, { opacity: 0, transform: 'scale(1.1)' }], { duration: 1800 }));
    g.remove();
  },
  /** Забор слегка качается. */
  async fence(ctx) {
    if (!ctx.el) return;
    ctx.el.style.transformOrigin = '50% 100%';
    await done(ctx.el.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(3deg)' }, { transform: 'rotate(-3deg)' }, { transform: 'rotate(2deg)' }, { transform: 'rotate(0)' }], { duration: 1200, easing: 'ease-in-out' }));
  },
  /** Будка качается, будто внутри кто-то есть. */
  async doghouse(ctx) {
    if (!ctx.el) return;
    ctx.el.style.transformOrigin = '50% 100%';
    await done(ctx.el.animate([
      { transform: 'rotate(0)' }, { transform: 'rotate(-5deg) translateY(-1px)' }, { transform: 'rotate(4deg)' },
      { transform: 'rotate(-4deg) translateY(-1px)' }, { transform: 'rotate(3deg)' }, { transform: 'rotate(0)' },
    ], { duration: 1300, easing: 'ease-in-out' }));
  },
  /** Щенок подпрыгивает и виляет. */
  async puppy(ctx) {
    if (!ctx.el) return;
    ctx.el.style.transformOrigin = '50% 100%';
    await done(ctx.el.animate([
      { transform: 'translateY(0) rotate(0)' }, { transform: 'translateY(-12px) rotate(-6deg)', offset: 0.2 },
      { transform: 'translateY(0) rotate(6deg)', offset: 0.4 }, { transform: 'translateY(-9px) rotate(-6deg)', offset: 0.6 },
      { transform: 'translateY(0) rotate(5deg)', offset: 0.8 }, { transform: 'translateY(0) rotate(0)' },
    ], { duration: 1300, easing: 'ease-in-out' }));
  },
  /** С яблони падает яблоко. */
  async apple_tree(ctx) {
    const b = boxOf('apple_tree');
    const w = 12;
    const a = imgAt(ctx, 'assets/myhome/apple.webp', b.left + b.width * 0.62, b.top + b.height * 0.42, w, 8);
    const fall = b.height * 0.55;
    await done(a.animate([
      { transform: 'translateY(0)', opacity: 1 },
      { transform: `translateY(${fall}px)`, offset: 0.45, easing: 'ease-out' },
      { transform: `translateY(${fall - 8}px)`, offset: 0.58 },
      { transform: `translateY(${fall}px)`, offset: 0.7 },
      { transform: `translate(6px, ${fall}px)`, opacity: 1, offset: 0.85 },
      { transform: `translate(6px, ${fall}px)`, opacity: 0 },
    ], { duration: 1800, easing: 'ease-in' }));
    a.remove();
  },
  /** Над двором появляются звёзды. */
  async telescope(ctx) {
    const spots = [[46, 186], [96, 160], [150, 178], [214, 156], [268, 176], [322, 160], [356, 190]];
    const stars = spots.map(([x, y], i) => {
      const s = layer(ctx, h('div', { class: 'mh-star', html: STAR, style: `left:${x}px;top:${y}px` }));
      return s.animate([{ opacity: 0, transform: 'scale(.2) rotate(0)' }, { opacity: 1, transform: 'scale(1) rotate(20deg)', offset: 0.35 }, { opacity: 0.8, offset: 0.7 }, { opacity: 0, transform: 'scale(.6) rotate(40deg)' }], { duration: 1600, delay: i * 70, fill: 'backwards' });
    });
    await Promise.all(stars.map(done));
    ctx.scr.querySelectorAll('.mh-star').forEach((e) => e.remove());
  },
  /** Велосипед: колёса проворачиваются на месте (звонок — звуковым эффектом, если будет файл).
   *  Середина колеса крутится в плоскости колеса под велосипедом без середины колёс (рама сверху). */
  async bike(ctx) {
    const el = ctx.el;
    if (!el) return;
    const b = boxOf('bike');
    const src = el.getAttribute('src')!;
    const files = ['assets/myhome/bike_spin.webp', ...wheels.map((_, i) => `assets/myhome/bike_wheel${i + 1}.webp`)];
    await Promise.all(files.map((f) => preload(A(f))));
    el.setAttribute('src', A(files[0]));
    const spins = wheels.map((w, i) => {
      const [x, y, ww] = w.box;
      const p = at('bike', x, y);
      const img = h('img', { class: 'mh-im mh-live', src: A(`assets/myhome/bike_wheel${i + 1}.webp`), alt: '', style: `left:${p.x}px;top:${p.y}px;width:${ww * b.k}px;z-index:${zOf(el)};transform-origin:${w.c[0] * b.k}px ${w.c[1] * b.k}px` });
      el.before(img);
      const f = (deg: number) => `rotate(${w.angle}deg) scale(1, ${w.k}) rotate(${deg}deg) scale(1, ${1 / w.k}) rotate(${-w.angle}deg)`;
      return img.animate([{ transform: f(0) }, { transform: f(-720) }], { duration: 1500, easing: 'cubic-bezier(.3,0,.3,1)' });
    });
    await Promise.all(spins.map(done));
    el.setAttribute('src', src);
    ctx.scr.querySelectorAll('img.mh-live').forEach((e) => e.remove());
  },
  /** Машина подпрыгивает, мигают фары. */
  async car(ctx) {
    const lights = [[59, 340, 7], [257, 358, 8]].map(([x, y, r]) => {
      const c = at('car', x, y);
      const g = layer(ctx, h('div', { class: 'mh-glow mh-glow-y', style: `left:${c.x - r * 2}px;top:${c.y - r * 2}px;width:${r * 4}px;height:${r * 4}px;z-index:${zOf(ctx.el)}` }));
      return g.animate([{ opacity: 0 }, { opacity: 1 }, { opacity: 0 }, { opacity: 1 }, { opacity: 0 }], { duration: 1200 });
    });
    const hop = ctx.el?.animate([
      { transform: 'translateY(0)' }, { transform: 'translateY(-7px)', offset: 0.2 }, { transform: 'translateY(0)', offset: 0.4 },
      { transform: 'translateY(-5px)', offset: 0.6 }, { transform: 'translateY(0)' },
    ], { duration: 1200, easing: 'ease-in-out' });
    await Promise.all([...lights.map(done), hop ? done(hop) : Promise.resolve()]);
    ctx.scr.querySelectorAll('.mh-glow').forEach((e) => e.remove());
  },
};

/** Покупка: вещь появляется с лёгким увеличением. */
export async function appear(el: HTMLElement) {
  el.style.transformOrigin = '50% 100%';
  await done(el.animate([{ transform: 'scale(.5)', opacity: 0 }, { transform: 'scale(1.12)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 1 }], { duration: 650, easing: 'cubic-bezier(.3,1.4,.5,1)' }));
}

// Мо из слоёв: тело — картинка позы, рот — накладка по координатам этой позы.
// Позы описаны в mo-poses.json (делает tools/prepare_myhome.py --mo): размер картинки, середина ступней, рост
// (помпон–ступни) и, если у позы есть рот, где лежит накладка и какие в ней кадры. Новая поза или жест — это новая
// запись в mo-poses.json и картинка; рот у позы появляется, когда у записи есть mouth. Код при этом не меняется.
// Все позы стоят на одной точке ступней и одного роста, поэтому при смене позы Мо не прыгает и не меняет размер.
import { url } from '../content/loader.ts';
import { h } from './dom.ts';
import POSES from './mo-poses.json';

export interface MouthDef {
  src: string;
  /** Где накладка на картинке позы (px картинки). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Кадры накладки слева направо, по именам (small, medium, o, a). Закрытый рот — сама картинка позы. */
  frames: string[];
}

/** Рот в дорожке: цифра → имя кадра. */
export const MOUTH_NAMES = ['closed', 'small', 'medium', 'o', 'a'] as const;
/** Если у позы нет такого рта: широкий → medium (у think и thanks «a» нет намеренно — наезжает на руки). */
const FALLBACK: Record<string, string> = { a: 'medium', o: 'medium', medium: 'small' };

/** Номер кадра накладки для рта shape у позы с кадрами frames; -1 — рот закрыт. */
export function mouthFrame(frames: readonly string[], shape: number): number {
  let name: string | undefined = MOUTH_NAMES[shape];
  if (!name || name === 'closed') return -1;
  while (name && !frames.includes(name)) name = FALLBACK[name];
  return name ? frames.indexOf(name) : -1;
}

export interface PoseDef {
  src: string;
  w: number;
  h: number;
  /** Середина ступней, низ (px картинки). */
  feet: [number, number];
  /** Рост от помпона до ступней (px картинки). */
  height: number;
  mouth?: MouthDef;
}

export type PoseId = keyof typeof POSES;
export const POSE: Record<PoseId, PoseDef> = POSES as Record<PoseId, PoseDef>;

/** Поза по картинке (…/mo_wave.webp → wave), если она есть в mo-poses.json. */
export function poseOfSrc(src: string): PoseId | null {
  const m = src.match(/mo_([a-z_]+)\.webp/);
  return m && m[1] in POSE ? (m[1] as PoseId) : null;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Где нарисовать позу, чтобы её ступни стояли в точке (x, y), а рост был body (в тех же единицах). */
export function placeByFeet(d: PoseDef, x: number, y: number, body: number): Box {
  const k = body / d.height;
  return { left: x - d.feet[0] * k, top: y - d.feet[1] * k, width: d.w * k, height: d.h * k };
}

/** Точка ступней и рост позы, нарисованной в прямоугольнике b (картинка без искажений). */
export function feetOf(d: PoseDef, b: { left: number; top: number; width: number }) {
  const k = b.width / d.w;
  return { x: b.left + d.feet[0] * k, y: b.top + d.feet[1] * k, body: d.height * k };
}

export class MoFigure {
  readonly el: HTMLDivElement;
  private layers = new Map<PoseId, { box: HTMLDivElement; mouth: HTMLDivElement | null }>();
  private cur: PoseId;
  private shape = 0;
  /** Для какой позы рот уже выставлен (чтобы не трогать стили каждый кадр). */
  private applied: PoseId | null = null;

  /**
   * Все нужные позы создаются сразу (картинки грузятся заранее, смена позы без мигания).
   * mirror — позы, показанные зеркально (scaleX(-1) вокруг ступней: Мо повёрнут в другую сторону, ступни на месте).
   */
  constructor(poses: readonly PoseId[], cls = '', mirror: readonly PoseId[] = []) {
    this.el = h('div', { class: `mo-fig ${cls}` });
    this.cur = poses[0];
    for (const id of poses) {
      const d = POSE[id];
      const box = h('div', { class: 'mo-fig-pose' }, h('img', { src: url(d.src), alt: '', draggable: 'false' }));
      let mouth: HTMLDivElement | null = null;
      if (d.mouth) {
        const m = d.mouth;
        mouth = h('div', { class: 'mo-fig-mouth' });
        Object.assign(mouth.style, {
          left: `${(m.x / d.w) * 100}%`, top: `${(m.y / d.h) * 100}%`, width: `${(m.w / d.w) * 100}%`, height: `${(m.h / d.h) * 100}%`,
          backgroundImage: `url("${url(m.src)}")`, backgroundSize: `${m.frames.length * 100}% 100%`,
        });
        box.append(mouth);
      }
      if (mirror.includes(id)) Object.assign(box.style, { transform: 'scaleX(-1)', transformOrigin: `${(d.feet[0] / d.w) * 100}% 100%` });
      box.classList.toggle('on', id === this.cur);
      this.layers.set(id, { box, mouth });
      this.el.append(box);
    }
  }

  get pose(): PoseId {
    return this.cur;
  }

  /** Ступни всех поз — в точке (x, y) внутри el, рост body (px). */
  fit(x: number, y: number, body: number) {
    for (const [id, l] of this.layers) {
      const b = placeByFeet(POSE[id], x, y, body);
      Object.assign(l.box.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });
    }
  }

  setPose(id: PoseId) {
    if (id === this.cur) return;
    this.layers.get(this.cur)!.box.classList.remove('on');
    this.layers.get(id)!.box.classList.add('on');
    this.cur = id;
    this.setMouth(this.shape);
  }

  /** Рот по дорожке: 0 — закрыт (как нарисован на позе), 1–4 — small, medium, o, a. У позы без рта ничего не делает. */
  setMouth(shape: number) {
    if (shape === this.shape && this.applied === this.cur) return;
    this.shape = shape;
    this.applied = this.cur;
    const l = this.layers.get(this.cur)!;
    const m = POSE[this.cur].mouth;
    if (!l.mouth || !m) return;
    const i = mouthFrame(m.frames, shape);
    l.mouth.style.visibility = i >= 0 ? 'visible' : 'hidden';
    if (i >= 0) l.mouth.style.backgroundPositionX = m.frames.length > 1 ? `${(i / (m.frames.length - 1)) * 100}%` : '0';
  }
}

// Мо из слоёв на отдельном месте экрана (первый экран, экран комнат): поза со слоем рта, тень под ступнями,
// лёгкое покачивание, подскок по нажатию, рот — по дорожке того, что звучит. Ступни — по центру низа рамки.
// Размер задаёт высота рамки в CSS (.mo-stage + класс экрана); рамка = рост × (1 + 1 % над помпоном + 7 % под тень).
import type { AudioEngine } from '../audio/engine.ts';
import { h, playClass } from './dom.ts';
import { MoFigure, POSE, type PoseId } from './mo-figure.ts';
import { mouthNow } from './mo-talk.ts';

const POSES: readonly PoseId[] = ['stand', 'gest_up', 'gest_point', 'gest_open'];
const HEAD = 0.01;
const SHADOW = 0.07;
/** Половина ширины рамки в долях роста — с запасом под самую широкую позу, ступни по центру. */
const halfOf = (poses: readonly PoseId[]) => Math.max(...poses.map((id) => Math.max(POSE[id].feet[0], POSE[id].w - POSE[id].feet[0]) / POSE[id].height));

export class MoStage {
  readonly el: HTMLDivElement;
  private body: HTMLDivElement;
  private fig: MoFigure;
  private raf = 0;
  private ro: ResizeObserver;

  /** poses — какие позы нужны (первая — исходная); по умолчанию stand и жесты. */
  constructor(private audio: AudioEngine, cls = '', poses: readonly PoseId[] = POSES) {
    this.fig = new MoFigure(poses, 'mo-stage-fig');
    this.body = h('div', { class: 'mo-stage-body' }, this.fig.el);
    this.el = h('div', { class: `mo-stage ${cls}`, style: `--mo-w:${(2 * halfOf(poses)).toFixed(3)}` }, h('div', { class: 'mo-stage-shadow' }), this.body);
    this.ro = new ResizeObserver(() => this.fit());
    this.ro.observe(this.el);
    // рот всегда идёт за звуком: если на экране звучит реплика с дорожкой рта, Мо говорит
    const tick = () => {
      this.fig.setMouth(mouthNow(this.audio));
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  private fit() {
    const H = this.el.clientHeight;
    const W = this.el.clientWidth;
    if (!H || !W) return;
    const body = H / (1 + HEAD + SHADOW);
    this.fig.el.style.cssText = `left:0;top:0;width:${W}px;height:${H}px`;
    this.fig.fit(W / 2, body * (1 + HEAD), body);
  }

  /** Подскок (нажатие). */
  jump(): Promise<void> {
    return playClass(this.body, 'jump', 700);
  }

  /** Поза из заданных в конструкторе (stand, wave, gest_up / gest_point / gest_open). */
  setPose(id: PoseId) {
    this.fig.setPose(id);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
  }
}

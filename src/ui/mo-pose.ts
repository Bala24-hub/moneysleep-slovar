// Мо в занятиях: позы из слоёв MoFigure (одобрено по листам Sogl-3 и Sogl-4).
// Вопрос — think, ошибка — oops, «Thank you» и верный ответ — thanks, конец круга — coin.
// Позы стоят на одной точке ступней и одного роста; рта у поз занятий пока нет (появится записью mouth в mo-poses.json).
import { h, playClass } from './dom.ts';
import { MoFigure } from './mo-figure.ts';

export type Pose = 'think' | 'oops' | 'thanks' | 'coin';
export const POSES: readonly Pose[] = ['think', 'oops', 'thanks', 'coin'];

export class MoPose {
  readonly el: HTMLDivElement;
  private fig: MoFigure;

  constructor(cls = '') {
    this.fig = new MoFigure(POSES, 'mo-fig-fill');
    this.el = h('div', { class: `mo mo-pose ${cls}` }, this.fig.el);
  }

  get pose(): Pose {
    return this.fig.pose as Pose;
  }

  /**
   * Рамка Мо w×h (та же, что у прежнего Мо): ступни чуть правее середины у нижнего края, рост чуть больше рамки —
   * как на одобренных листах (картинка 112 % высоты рамки, низ на 94 %).
   */
  fit(w: number, h: number) {
    this.fig.fit(w * 0.5 + h * 0.0233, h * 0.932, h * 1.103);
  }

  set(p: Pose) {
    this.fig.setPose(p);
    if (p === 'thanks' || p === 'coin') void playClass(this.el, 'jump', 700);
  }

  /** Точка «у руки Мо» в координатах экрана (куда летят предметы): слева от него, лицо не закрываем. */
  handsPoint(): { x: number; y: number } {
    const r = this.el.getBoundingClientRect();
    return { x: r.left + r.width * 0.06, y: r.top + r.height * 0.66 };
  }

  destroy() {}
}

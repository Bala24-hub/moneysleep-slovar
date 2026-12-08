// Мо в занятиях: готовые позы-картинки (одобрено по листам Sogl-3 и Sogl-4).
// Вопрос — think, ошибка — oops, «Thank you» и верный ответ — thanks, конец круга — coin.
// Все позы лежат друг на друге и грузятся сразу, поэтому смена позы без мигания.
// Рта под голос пока нет: кадры рта ждут одобрения.
import { url } from '../content/loader.ts';
import { h, playClass } from './dom.ts';

export type Pose = 'think' | 'oops' | 'thanks' | 'coin';
export const POSES: readonly Pose[] = ['think', 'oops', 'thanks', 'coin'];

export class MoPose {
  readonly el: HTMLDivElement;
  private imgs = new Map<Pose, HTMLImageElement>();
  private cur: Pose = 'think';

  constructor(cls = '') {
    this.el = h('div', { class: `mo mo-pose ${cls}` });
    for (const p of POSES) {
      const im = h('img', { class: 'mo-im', src: url(`assets/myhome/mo_${p}.webp`), alt: '', draggable: 'false' });
      im.classList.toggle('on', p === this.cur);
      this.imgs.set(p, im);
      this.el.append(im);
    }
  }

  get pose(): Pose {
    return this.cur;
  }

  set(p: Pose) {
    if (p !== this.cur) {
      this.imgs.get(this.cur)!.classList.remove('on');
      this.imgs.get(p)!.classList.add('on');
      this.cur = p;
    }
    if (p === 'thanks' || p === 'coin') void playClass(this.el, 'jump', 700);
  }

  /** Точка «у руки Мо» в координатах экрана (куда летят предметы): слева от него, лицо не закрываем. */
  handsPoint(): { x: number; y: number } {
    const r = this.el.getBoundingClientRect();
    return { x: r.left + r.width * 0.06, y: r.top + r.height * 0.66 };
  }

  destroy() {}
}

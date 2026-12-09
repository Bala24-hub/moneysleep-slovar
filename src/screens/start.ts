// Стартовый экран: Mo и большая кнопка «играть». Нажатие включает звук (требование iPad Safari).
import type { App, Screen } from '../app.ts';
import { h, onTap, sleep } from '../ui/dom.ts';
import { ICON } from '../ui/icons.ts';
import { Mo } from '../ui/mo.ts';
import { MapScreen } from '../meta/screens.ts';

/** Самое долгое ожидание перед картой, что бы ни случилось со звуком. */
const START_MAX_MS = 8000;

export class StartScreen implements Screen {
  el: HTMLElement;
  private mo: Mo;

  constructor(app: App) {
    this.mo = new Mo(app.audio, 'mo-start');
    const play = h('button', { class: 'big-play', 'aria-label': 'play', html: ICON.play });
    this.el = h('div', { class: 'screen start' }, h('div', { class: 'sky' }), this.mo.el, play);
    let started = false;
    const go = async () => {
      if (started) return;
      started = true;
      app.audio.unlock();
      app.touched();
      play.classList.add('pressed');
      this.mo.setMood('happy');
      // после приветствия открывается карта «My Journey» — в любом случае, даже если звук не включился
      try {
        await Promise.race([app.audio.play([app.speech.mo('mo.learn_english_with_me')]), sleep(START_MAX_MS)]);
      } finally {
        app.show(new MapScreen(app));
      }
    };
    onTap(play, go);
    onTap(this.mo.el, go);
  }

  destroy() {
    this.mo.destroy();
  }
}

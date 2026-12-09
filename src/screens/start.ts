// Стартовый экран: Mo и большая кнопка «играть». Нажатие включает звук (требование iPad Safari).
// Приветствие «Hello! I'm Mo. Let's have fun and learn English together!» (mo.hello, согласовано 09.12.2026).
// Мо тот же, что во дворе и в занятиях (одобрено 09.12.2026): поза stand со слоем рта, рот по дорожке голоса,
// на приветствии — жест up (правило жестов: приветствие и похвала — up). Рост — 33 % высоты экрана, под ступнями тень.
import type { App, Screen } from '../app.ts';
import { h, onTap, sleep } from '../ui/dom.ts';
import { ICON } from '../ui/icons.ts';
import { MoStage } from '../ui/mo-stage.ts';
import { loadTrack } from '../ui/mo-talk.ts';
import { MapScreen } from '../meta/screens.ts';

/** Самое долгое ожидание перед картой, что бы ни случилось со звуком. */
const START_MAX_MS = 10000;

export class StartScreen implements Screen {
  el: HTMLElement;
  private mo: MoStage;

  constructor(app: App) {
    const line = app.speech.greeting();
    if (line.url) void loadTrack(line.url);
    this.mo = new MoStage(app.audio, 'mo-start');
    const play = h('button', { class: 'big-play', 'aria-label': 'play', html: ICON.play });
    this.el = h('div', { class: 'screen start' }, h('div', { class: 'sky' }), this.mo.el, play);
    let started = false;
    const go = async () => {
      if (started) return;
      started = true;
      app.audio.unlock();
      app.touched();
      play.classList.add('pressed');
      void this.mo.jump();
      // после приветствия открывается карта «My Journey» — в любом случае, даже если звук не включился
      try {
        await Promise.race([app.audio.play([line], () => this.mo.setPose('gest_up')), sleep(START_MAX_MS)]);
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

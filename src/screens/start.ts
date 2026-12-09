// Стартовый экран: Mo и большая кнопка «играть». Нажатие включает звук (требование iPad Safari).
// Мо тот же, что во дворе и в занятиях (одобрено 09.12.2026): поза stand со слоем рта, рот по дорожке голоса,
// на приветствии — жест up (правило жестов: приветствие и похвала — up). Рост — 33 % высоты экрана, под ступнями тень.
import type { App, Screen } from '../app.ts';
import { h, onTap, playClass, sleep } from '../ui/dom.ts';
import { ICON } from '../ui/icons.ts';
import { MoFigure, POSE, type PoseId } from '../ui/mo-figure.ts';
import { loadTrack, mouthNow } from '../ui/mo-talk.ts';
import { MapScreen } from '../meta/screens.ts';

/** Самое долгое ожидание перед картой, что бы ни случилось со звуком. */
const START_MAX_MS = 8000;
const POSES: readonly PoseId[] = ['stand', 'gest_up'];
/** Рамка Мо в долях роста: над помпоном запас 1 %, под ступнями 7 % под тень (как .mo-start в styles.css: × 1,08). */
const HEAD = 0.01;
const SHADOW = 0.07;
/** Ширина рамки — с запасом под самую широкую позу, ступни по центру. */
const HALF = Math.max(...POSES.map((id) => Math.max(POSE[id].feet[0], POSE[id].w - POSE[id].feet[0]) / POSE[id].height));

export class StartScreen implements Screen {
  el: HTMLElement;
  private fig = new MoFigure(POSES, 'mo-start-fig');
  private body: HTMLDivElement;
  private raf = 0;
  private ro: ResizeObserver;

  constructor(app: App) {
    const line = app.speech.mo('mo.learn_english_with_me');
    if (line.url) void loadTrack(line.url);
    this.body = h('div', { class: 'mo-start-body' }, this.fig.el);
    const mo = h('div', { class: 'mo-start', style: `--mo-w:${(2 * HALF).toFixed(3)}` }, h('div', { class: 'mo-start-shadow' }), this.body);
    const play = h('button', { class: 'big-play', 'aria-label': 'play', html: ICON.play });
    this.el = h('div', { class: 'screen start' }, h('div', { class: 'sky' }), mo, play);
    this.ro = new ResizeObserver(() => this.fit(mo));
    this.ro.observe(mo);
    let started = false;
    const go = async () => {
      if (started) return;
      started = true;
      app.audio.unlock();
      app.touched();
      play.classList.add('pressed');
      void playClass(this.body, 'jump', 700);
      // жест и рот — с голосом, не раньше
      const talk = () => {
        this.fig.setMouth(mouthNow(app.audio));
        this.raf = requestAnimationFrame(talk);
      };
      // после приветствия открывается карта «My Journey» — в любом случае, даже если звук не включился
      try {
        await Promise.race([
          app.audio.play([line], () => {
            this.fig.setPose('gest_up');
            talk();
          }),
          sleep(START_MAX_MS),
        ]);
      } finally {
        app.show(new MapScreen(app));
      }
    };
    onTap(play, go);
    onTap(mo, go);
  }

  /** Ступни — по центру низа рамки (над тенью), рост — по высоте рамки. */
  private fit(mo: HTMLElement) {
    const H = mo.clientHeight;
    const W = mo.clientWidth;
    if (!H || !W) return;
    const body = H / (1 + HEAD + SHADOW);
    this.fig.el.style.cssText = `left:0;top:0;width:${W}px;height:${H}px`;
    this.fig.fit(W / 2, body * (1 + HEAD), body);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
  }
}

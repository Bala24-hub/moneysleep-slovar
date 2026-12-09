// Первый экран (путь запуска v2, макет 1-pervyj-ekran-v3, утверждён Герхардом 09.12.2026):
// логотип, значок взрослой зоны (пока неактивен), карточка с Мо и облачком, заголовок, три плитки-двери
// и кнопка «Начать бесплатно» (= плитка 1). Тексты — на языке родителя (src/i18n.ts).
// Фон карточки — временный, простым CSS отдельным слоем .fs-bg: настоящий фон заменит его одной картинкой.
// Звук до первого касания невозможен: голосовой подсказки здесь нет. Нажатие на Мо — приветствие mo.hello,
// рот идёт по дорожке голоса (как было на старте); пока Мо молчит, он машет (поза wave).
import type { App, Screen } from '../app.ts';
import { url } from '../content/loader.ts';
import { t } from '../i18n.ts';
import type { Level } from '../stories/story.ts';
import { h, onTap } from '../ui/dom.ts';
import { MoStage } from '../ui/mo-stage.ts';
import { loadTrack } from '../ui/mo-talk.ts';
import { PI } from '../ui/put-icons.ts';
import { HomeScreen } from './home.ts';
import { layoutPut } from './put-layout.ts';
import { StoryScreen } from './story.ts';
import './put.css';

export class FirstScreen implements Screen {
  el: HTMLElement;
  private mo: MoStage;
  private busy = false;

  constructor(private app: App) {
    const line = app.speech.greeting();
    if (line.url) void loadTrack(line.url);
    this.mo = new MoStage(app.audio, 'fs-mo', ['wave', 'gest_up']);
    onTap(this.mo.el, async () => {
      app.touched();
      app.audio.unlock();
      void this.mo.jump();
      await app.audio.play([line], () => this.mo.setPose('gest_up'));
      this.mo.setPose('wave');
    });

    const tile = (img: string, title: string, sub: string, go: () => void, cls = '') => {
      const b = h('button', { class: `fs-tile${cls}` },
        h('img', { src: url(`assets/home/${img}.webp`), alt: '', draggable: 'false' }),
        h('b', {}, title), h('span', {}, sub));
      onTap(b, go);
      return b;
    };
    const start = h('button', { class: 'fs-start' }, t('first.start'));
    onTap(start, () => this.story(1));

    const wrap = h('div', { class: 'fs-wrap' },
      h('div', { class: 'fs-top' },
        h('span', { class: 'fs-logo', html: 'MONEY <b>SLEEP</b><i>.</i>' }),
        h('span', { class: 'fs-adult', 'aria-label': t('adult'), html: PI.adult })),
      h('div', { class: 'fs-hero' },
        // временный фон: небо, облака, холмы — один слой, заменяется картинкой
        h('div', { class: 'fs-bg' }, h('i', { class: 'fs-cl c1' }), h('i', { class: 'fs-cl c2' }), h('i', { class: 'fs-hill h1' }), h('i', { class: 'fs-hill h2' })),
        h('div', { class: 'fs-bubble' }, t('first.hello')),
        this.mo.el),
      h('div', { class: 'fs-text' }, h('h1', {}, t('first.title')), h('p', {}, t('first.sub'))),
      h('div', { class: 'fs-tiles' },
        tile('tile_mo_baby', t('tile.easy'), t('tile.easy.sub'), () => this.story(1)),
        tile('tile_mo_smart', t('tile.hard'), t('tile.hard.sub'), () => this.story(2)),
        tile('tile_dictionary', t('tile.dict'), t('tile.dict.sub'), () => this.dictionary(), ' fs-dict')),
      h('div', { class: 'fs-sp' }),
      start);
    this.el = h('div', { class: 'screen put first' }, wrap);
    // сказку подгружаем заранее: по нажатию она открывается сразу
    void StoryScreen.preload(app);
  }

  layout() {
    layoutPut(this.el);
  }

  private async story(level: Level) {
    if (this.busy) return;
    this.busy = true;
    this.app.touched();
    this.app.audio.unlock();
    try {
      this.app.show(await StoryScreen.open(this.app, level));
    } catch (e) {
      console.error(e);
      this.busy = false;
    }
  }

  private dictionary() {
    if (this.busy) return;
    this.busy = true;
    this.app.touched();
    this.app.audio.unlock();
    this.app.show(new HomeScreen(this.app));
  }

  destroy() {
    this.mo.destroy();
  }
}

// Первый экран (путь запуска v2, макет 1-pervyj-ekran-v3, утверждён Герхардом 09.12.2026):
// логотип, значок взрослой зоны (пока неактивен), карточка с Мо и облачком, заголовок, три плитки-двери
// и кнопка «Начать бесплатно» (= плитка 1). Тексты — на языке родителя (src/i18n.ts).
// Карточка героя — живая поляна (Доп-3, принято Герхардом 10.12.2026; src/ui/start-scene.ts, content/start/scene.json):
// фон, пять зверей двигаются сами, Мо справа; нажатие на зверя — прыжок, подпись и слово голосом Мо;
// облачко «Hello! I'm Mo.» один раз за запуск. Звук до первого касания невозможен: голосовой подсказки здесь нет.
import type { App, Screen } from '../app.ts';
import { url } from '../content/loader.ts';
import { t } from '../i18n.ts';
import type { Level } from '../stories/story.ts';
import { h, onTap } from '../ui/dom.ts';
import { PI } from '../ui/put-icons.ts';
import { StartScene, type StartSceneDef } from '../ui/start-scene.ts';
import scene from '../../content/start/scene.json';
import { HomeScreen } from './home.ts';
import { layoutPut } from './put-layout.ts';
import { StoryScreen } from './story.ts';
import './put.css';

export class FirstScreen implements Screen {
  el: HTMLElement;
  private scene: StartScene;
  private busy = false;

  constructor(private app: App) {
    this.scene = new StartScene(app, scene as unknown as StartSceneDef);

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
      h('div', { class: 'fs-hero' }, this.scene.el),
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
    this.scene.destroy();
  }
}

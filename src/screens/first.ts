// Первый экран. Телефон и iPad в портрете — Доп-12 (макет утверждён Герхардом 10.12.2026): поляна на весь экран
// (src/ui/start-scene.ts, content/start/scene.json), поверх неё на небе логотип, значок взрослой зоны (пока неактивен),
// заголовок и «Для всей семьи»; внизу три кремовые плитки (цифра 1 — сказки, лёгкий уровень; цифра 2 — сложный;
// книга — словарь) и кнопка «Начать бесплатно» (= плитка 1). Места — доли макета 393×852: шапка, солнце и облака
// прижаты к верху, поляна, плитки и кнопка — к низу; лишняя высота уходит в небо. Если экран ниже макета (Safari с
// панелями, iPhone SE), всё уменьшается так, чтобы шапка и поляна не налезали друг на друга.
// iPad в ландшафте — прежний экран (макет 1-pervyj-ekran-v3, Доп-3): карточка-поляна слева (content/start/scene-land.json),
// заголовок, плитки и кнопка справа. Тексты — на языке родителя (src/i18n.ts).
import type { App, Screen } from '../app.ts';
import { url } from '../content/loader.ts';
import { t } from '../i18n.ts';
import type { Level } from '../stories/story.ts';
import { h, onTap } from '../ui/dom.ts';
import { PI } from '../ui/put-icons.ts';
import { StartScene, type StartSceneDef } from '../ui/start-scene.ts';
import scene from '../../content/start/scene.json';
import sceneLand from '../../content/start/scene-land.json';
import { HomeScreen } from './home.ts';
import { layoutPut } from './put-layout.ts';
import { StoryScreen } from './story.ts';
import './put.css';

/** Макет телефона: ширина; от верха шапки до низа подписи под заголовком + зазор; от верха поляны до низа кнопки. */
const CANVAS_W = 393;
const HEAD_H = 14 + 162;
const MEADOW_H = 830 - 292;

export class FirstScreen implements Screen {
  el: HTMLElement;
  private scene: StartScene | null = null;
  private land: boolean | null = null;
  private busy = false;

  constructor(private app: App) {
    this.el = h('div', { class: 'screen put first' });
    // сказку подгружаем заранее: по нажатию она открывается сразу
    void StoryScreen.preload(app);
  }

  private tiles(cls: string) {
    const tile = (img: string, title: string, sub: string, go: () => void, extra = '') => {
      const b = h('button', { class: `fs-tile${extra}` },
        h('img', { src: url(`assets/home/${img}.webp`), alt: '', draggable: 'false' }),
        h('b', {}, title), h('span', {}, sub));
      onTap(b, go);
      return b;
    };
    return h('div', { class: cls },
      tile('tile_one', t('tile.easy'), t('tile.easy.sub'), () => this.story(1)),
      tile('tile_two', t('tile.hard'), t('tile.hard.sub'), () => this.story(2)),
      tile('tile_dictionary', t('tile.dict'), t('tile.dict.sub'), () => this.dictionary(), ' fs-dict'));
  }

  private startButton(cls: string) {
    const b = h('button', { class: cls }, t('first.start'));
    onTap(b, () => this.story(1));
    return b;
  }

  private logo(cls: string) {
    return h('span', { class: cls, html: 'MONEY <b>SLEEP</b><i>.</i>' });
  }

  /** Собрать экран под ориентацию (при повороте iPad — заново). */
  private build(land: boolean) {
    this.scene?.destroy();
    this.land = land;
    if (land) {
      this.scene = new StartScene(this.app, sceneLand as unknown as StartSceneDef);
      this.el.replaceChildren(h('div', { class: 'fs-wrap' },
        h('div', { class: 'fs-top' }, this.logo('fs-logo'), h('span', { class: 'fs-adult', 'aria-label': t('adult'), html: PI.adult })),
        h('div', { class: 'fs-hero' }, this.scene.el),
        h('div', { class: 'fs-text' }, h('h1', {}, t('first.title')), h('p', {}, t('first.sub'))),
        this.tiles('fs-tiles'),
        h('div', { class: 'fs-sp' }),
        this.startButton('fs-start')));
      return;
    }
    const scene2 = new StartScene(this.app, scene as unknown as StartSceneDef);
    this.scene = scene2;
    const head = h('div', { class: 'fp-head' }, this.logo('fp-logo'), h('h1', {}, t('first.title')), h('p', {}, t('first.sub')));
    const adult = h('span', { class: 'fp-adult', 'aria-label': t('adult'), html: PI.adult });
    const tiles = this.tiles('fp-tiles');
    // подпись слова не закрывает шапку и плитки
    scene2.avoid = [head.querySelector('.fp-logo')!, head.querySelector('h1')!, head.querySelector('p')!, adult, tiles];
    this.el.replaceChildren(h('div', { class: 'fp' }, scene2.el, head, adult, tiles, this.startButton('fp-start')));
  }

  layout() {
    const land = window.innerWidth > window.innerHeight * 1.05;
    if (land !== this.land) this.build(land);
    if (land) {
      layoutPut(this.el);
      return;
    }
    this.el.classList.remove('land');
    // отступы безопасной зоны (вырез, полоска «домой») — из padding экрана (.screen: env(safe-area-inset-*))
    const cs = getComputedStyle(this.el);
    const safeTop = parseFloat(cs.paddingTop) || 0, safeBottom = parseFloat(cs.paddingBottom) || 0;
    const W = window.innerWidth, H = window.innerHeight;
    // шапка: в макете строка логотипа на 56 (под строкой состояния); без выреза (Safari с панелями) — 40, чтобы
    // солнце над ней не обрезалось. Кнопка: в макете низ на 22 от низа экрана (над полоской «домой» хватает места).
    const place = (k: number) => ({ top: safeTop > 0 ? Math.max(safeTop - 3, 56 * k) : 40 * k, bottom: Math.max(22 * k, safeBottom - 12) });
    let k = Math.min(W / CANVAS_W, 1.45);
    for (let i = 0; i < 2; i++) {
      const p = place(k);
      k = Math.min(W / CANVAS_W, 1.45, (H - p.top - p.bottom) / (HEAD_H + MEADOW_H));
    }
    const p = place(k);
    this.el.style.setProperty('--u', `${k.toFixed(4)}px`);
    this.el.style.setProperty('--t', `${p.top.toFixed(1)}px`);
    this.el.style.setProperty('--b', `${p.bottom.toFixed(1)}px`);
    this.scene?.setFrame({ k, top: p.top, bottom: p.bottom });
  }

  private leave() {
    this.busy = true;
    this.app.touched();
    this.app.audio.unlock();
    this.scene?.quiet();
  }

  private async story(level: Level) {
    if (this.busy) return;
    this.leave();
    try {
      this.app.show(await StoryScreen.open(this.app, level));
    } catch (e) {
      console.error(e);
      this.busy = false;
    }
  }

  private dictionary() {
    if (this.busy) return;
    this.leave();
    this.app.show(new HomeScreen(this.app));
  }

  destroy() {
    this.scene?.destroy();
  }
}

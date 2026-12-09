// Комнаты («Живой словарь»). Кухня открыта бесплатно; остальные появятся с обновлениями (пока замки).
// Путь v2 (09.12.2026): «‹» — на первый экран; нажатие на Мо ничего не открывает; счётчик монет — в мир Мо
// (после первой монеты). При заходе — подсказка «Choose a room.» (пока записи нет — молчит).
import type { App, Screen } from '../app.ts';
import { hasAccess } from '../content/entitlements.ts';
import { url } from '../content/loader.ts';
import { openWorld } from '../meta/screens.ts';
import { STAGES } from '../progress/stages.ts';
import { h, onTap, playClass } from '../ui/dom.ts';
import { COIN, ICON } from '../ui/icons.ts';
import { MoStage } from '../ui/mo-stage.ts';
import { RoomScreen } from './room.ts';

const STAGE_ICON = { words: ICON.listen, check: ICON.check, phrases: ICON.phrase };
const PLANNED_ROOMS = 10;

export class HomeScreen implements Screen {
  el: HTMLElement;
  private mo: MoStage;

  constructor(app: App) {
    this.mo = new MoStage(app.audio, 'mo-home');
    const grid = h('div', { class: 'rooms' });
    const { catalog, rooms, pack } = app.content;
    // комната без картинок (черновик: слова и озвучка уже есть) показывается как «скоро»
    const ready = rooms.filter((r) => !!r.scenes[r.start]);
    for (const room of ready) {
      const open = hasAccess(catalog.free, [], pack.lang, room.id);
      const st = app.progress.stages(room);
      const dots = h('div', { class: 'room-stages' }, ...STAGES.map((s) =>
        h('span', { class: `rs ${st[s].done ? 'done' : st[s].unlocked ? 'open' : 'locked'}`, html: st[s].unlocked ? STAGE_ICON[s] : ICON.lock })));
      const card = h('button', { class: `room-card${open ? '' : ' locked'}`, 'aria-label': room.id },
        h('img', { src: url(room.scenes[room.start].image), alt: '', draggable: 'false' }), dots);
      onTap(card, () => {
        app.touched();
        if (!open) return void playClass(card, 'nope', 500);
        app.show(new RoomScreen(app, room));
      });
      grid.append(card);
    }
    for (let i = ready.length; i < PLANNED_ROOMS; i++)
      grid.append(h('div', { class: 'room-card soon', html: ICON.lock }));
    const coins = h('div', { class: 'coins' }, h('span', { class: 'coin', html: COIN }), h('b', {}, String(app.meta.coins)));
    onTap(coins, () => openWorld(app, coins));
    const back = h('button', { class: 'round home-back', 'aria-label': 'back', html: ICON.arrowBack });
    onTap(back, async () => {
      app.touched();
      const { FirstScreen } = await import('./first.ts');
      app.show(new FirstScreen(app));
    });
    this.el = h('div', { class: 'screen home' }, h('div', { class: 'sky' }), h('div', { class: 'home-top' }, h('div', { class: 'home-left' }, back, this.mo.el), coins), grid);
    queueMicrotask(() => void app.hints.play(app.audio, 'hint.rooms'));
  }

  destroy() {
    this.mo.destroy();
  }
}

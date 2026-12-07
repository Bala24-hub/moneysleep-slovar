// Только для разработки и скриншотов (в сборку не попадает): window.__ms.
import type { App } from './app.ts';
import { RoomScreen } from './screens/room.ts';
import { HomeScreen } from './screens/home.ts';
import type { StageId } from './progress/stages.ts';

export function install(app: App) {
  const room = () => app.content.rooms[0];
  let cur: RoomScreen | null = null;
  (window as unknown as { __ms: unknown }).__ms = {
    app,
    /** Все слова прослушаны (открыта «Проверка»); except — кроме этих. */
    async heardAll(except: string[] = []) {
      for (const w of room().words) if (!except.includes(w.id) && !app.progress.get(room(), w.id).heard) await app.progress.heard(room(), w.id);
    },
    /** Все слова выучены (открыты «Фразы»). */
    async learnAll() {
      for (const w of room().words) if (!app.progress.get(room(), w.id).learnedDay) await app.progress.answer(room(), w.id, true);
    },
    room(stage?: StageId) {
      app.audio.unlock();
      cur = new RoomScreen(app, room(), stage);
      app.show(cur);
    },
    /** Следующий вопрос/фраза будет про этот предмет. */
    next(id: string) {
      RoomScreen.devNextTarget = id;
    },
    /** Текущий экран комнаты (если открыт не через __ms.room — например, из «Play»). */
    adopt() {
      const el = document.querySelector('.screen.room:not(.screen-out)');
      cur = (el && (el as unknown as { __screen?: RoomScreen }).__screen) || cur;
    },
    rect(id: string) {
      const r = cur?.devRect(id);
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height } : null;
    },
    state() {
      return cur?.devState ?? null;
    },
    /** My Home: задать состояние главы. */
    async meta(state: Record<string, unknown>) {
      const { initialState } = await import('./meta/myhome.ts');
      app.meta.state = { ...initialState(), ...state } as typeof app.meta.state;
      const { setKv } = await import('./progress/db.ts');
      await setKv('myhome.ch1', app.meta.state);
    },
    async map() {
      const { MapScreen } = await import('./meta/screens.ts');
      app.show(new MapScreen(app));
    },
    async wish() {
      const { openWish } = await import('./meta/screens.ts');
      app.show(openWish(app));
    },
    home() {
      app.show(new HomeScreen(app));
    },
  };
}

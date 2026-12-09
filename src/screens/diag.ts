// Скрытая страница диагностики звука: адрес с ?diag=1. Ребёнок сюда не попадает (на экранах ссылки нет).
// Показывает версию сборки, аудиосессию, AudioContext, тихий audio, первый декодированный буфер;
// кнопки проверяют звук по отдельности: Web Audio, элемент audio, голос Мо как в приложении.
import type { App, Screen } from '../app.ts';
import beepUrl from '../audio/beep.mp3?url';
import { h } from '../ui/dom.ts';

const db = (v: number) => (v > 0 ? `${(20 * Math.log10(v)).toFixed(1)} dBFS` : 'тишина (0)');
type Buf = ReturnType<App['audio']['diag']>['first'];
const name = (u: string) => (u.startsWith('data:') ? 'встроенный сигнал' : (u.split('/').pop() ?? u));
const buf = (label: string, b: Buf) =>
  b ? `${label}: ${name(b.url)}, ${b.duration.toFixed(2)} с, ${b.length} отсчётов, ${b.sampleRate} Гц, пик ${db(b.peak)}` : `${label}: ещё не декодирован`;

export class DiagScreen implements Screen {
  el: HTMLElement;
  private timer = 0;
  private log: string[] = [];

  constructor(app: App) {
    const info = h('pre', { class: 'diag-info' });
    const logEl = h('pre', { class: 'diag-log' });
    const btn = (label: string, fn: () => void | Promise<void>) => {
      const b = h('button', { class: 'diag-btn' }, label);
      // click — жест, который iOS принимает; общий обработчик жестов уже вызвал unlock() раньше этого
      b.addEventListener('click', () => {
        void Promise.resolve()
          .then(fn)
          .catch((e: unknown) => this.note(`${label}: ошибка ${(e as Error)?.name ?? ''} ${(e as Error)?.message ?? e}`));
      });
      return b;
    };
    const keepBtn = btn('Тихий audio: выключить', () => {
      const on = !app.audio.keepEnabled;
      app.audio.setKeepAlive(on);
      if (on) app.audio.unlock();
      keepBtn.textContent = on ? 'Тихий audio: выключить' : 'Тихий audio: включить';
      this.note(`тихий audio ${on ? 'включён' : 'выключен'}`);
    });
    this.el = h(
      'div',
      { class: 'screen diag' },
      h('h1', {}, 'Диагностика звука'),
      info,
      h(
        'div',
        { class: 'diag-btns' },
        btn('1. Включить звук (как старт)', () => {
          app.audio.unlock();
          this.note('unlock() в жесте');
        }),
        btn('2. Сигнал через Web Audio', async () => {
          const ok = await app.audio.play([{ url: beepUrl, text: '' }]);
          this.note(`Web Audio: сигнал ${ok ? 'проигран' : 'прерван'}`);
        }),
        btn('3. Сигнал через элемент audio', async () => {
          const a = new Audio(beepUrl);
          a.setAttribute('playsinline', '');
          await a.play();
          this.note('элемент audio: play() ok');
        }),
        btn('4. Голос Мо (как в приложении)', async () => {
          const ok = await app.audio.play([app.speech.mo('mo.learn_english_with_me')]);
          this.note(`голос Мо: ${ok ? 'проигран' : 'прерван'}`);
        }),
        keepBtn,
        btn('Выйти в приложение', () => {
          location.href = location.pathname;
        }),
      ),
      logEl,
    );
    const render = async () => {
      const d = app.audio.diag();
      const nav = navigator as Navigator & { standalone?: boolean };
      const keys = 'caches' in window ? (await caches.keys()).filter((k) => k.startsWith('ms-')).join(', ') : 'нет';
      info.textContent = [
        `сборка: ${__BUILD__}`,
        `service worker: ${navigator.serviceWorker?.controller ? 'управляет страницей' : 'нет'}; кэши: ${keys || '—'}`,
        `браузер: ${navigator.userAgent}`,
        `на экране «Домой»: ${nav.standalone || matchMedia('(display-mode: standalone)').matches ? 'да' : 'нет'}`,
        '',
        `navigator.audioSession: ${d.session === null ? 'нет' : `есть, type = ${d.session}`}`,
        d.ctx
          ? `AudioContext: ${d.ctx.state}, ${d.ctx.sampleRate} Гц, время ${d.ctx.time.toFixed(2)} с, задержка ${d.ctx.baseLatency?.toFixed(3)} / ${d.ctx.outputLatency?.toFixed(3) ?? '—'} с`
          : 'AudioContext: ещё не создан (нажмите кнопку 1)',
        `тихий audio: ${d.keep.enabled ? 'включён' : 'выключен'} в коде; ${d.keep.paused ? 'на паузе' : 'играет'}, readyState ${d.keep.readyState}, время ${d.keep.time.toFixed(2)} с${d.keep.error ? `, ошибка ${d.keep.error}` : ''}`,
        buf('первый буфер', d.first),
        buf('последний буфер', d.last),
      ].join('\n');
      logEl.textContent = this.log.join('\n');
    };
    void render();
    this.timer = window.setInterval(() => void render(), 400);
  }

  private note(s: string) {
    this.log.unshift(`${new Date().toLocaleTimeString()}  ${s}`);
    this.log.length = Math.min(this.log.length, 12);
  }

  destroy() {
    clearInterval(this.timer);
  }
}

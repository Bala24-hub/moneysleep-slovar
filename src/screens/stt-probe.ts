// Скрытая проба распознавания речи (тикет 08, этап 0): адрес с ?stt=1. Ребёнку не видна (ссылки в приложении нет).
// Взрослый выбирает фразу, ребёнок нажимает микрофон и говорит; запись ~4 с уходит в /api/stt (ElevenLabs Speech to Text).
// На экране: что услышал сервис, засчитано ли (мягкое сравнение, допуски — внизу), сколько заняла проверка.
// Ничего не сохраняется: история попыток — только в памяти страницы.
import type { App, Screen } from '../app.ts';
import beepUrl from '../audio/beep.mp3?url';
import { record, recorderSupport, type RecMode } from '../audio/recorder.ts';
import { recognize } from '../stt/client.ts';
import { matchAnswer, TARGETS, type SpeechTarget } from '../stt/match.ts';
import { h } from '../ui/dom.ts';

const REC_MS = 4000;
const ERRORS: Record<string, string> = {
  nokey: 'нет ключа: переменная ELEVENLABS_API_KEY не задана в Vercel (или после неё не было нового деплоя)',
  limit: 'дневной лимит проверок исчерпан',
  origin: 'запрос не со своего сайта',
  format: 'формат звука не принят функцией',
  size: 'запись слишком большая',
  empty: 'запись пустая',
  upstream: 'ElevenLabs ответил ошибкой',
  network: 'нет сети или функция не ответила',
};
const HOW: Record<string, string> = { exact: 'слово', variant: 'детский вариант', fuzzy: 'одна буква отличается', loose: 'мягкий допуск' };
const sec = (ms?: number) => (ms == null ? '—' : `${(ms / 1000).toFixed(2).replace('.', ',')} с`);
const kb = (n: number) => `${Math.round(n / 1024)} КБ`;
const db = (v: number) => (v > 0 ? `${(20 * Math.log10(v)).toFixed(0)} dB` : 'тишина');

interface Attempt {
  at: string;
  phrase: string;
  text: string;
  verdict: string;
  total: string;
}

export class SttProbeScreen implements Screen {
  el: HTMLElement;
  private target: SpeechTarget = TARGETS[1];
  private mode: RecMode = 'pcm';
  private keyterms = true;
  private busy = false;
  private history: Attempt[] = [];

  constructor(private app: App) {
    const sup = recorderSupport();
    const nav = navigator as Navigator & { standalone?: boolean };
    const standalone = nav.standalone || matchMedia('(display-mode: standalone)').matches;

    const phrases = h('div', { class: 'stt-phrases' });
    const phraseBtns = TARGETS.map((t) => {
      const b = h('button', { class: 'stt-phrase' }, t.phrase);
      b.addEventListener('click', () => {
        this.target = t;
        phraseBtns.forEach((x) => x.classList.toggle('on', x === b));
      });
      phrases.append(b);
      return b;
    });
    phraseBtns[TARGETS.indexOf(this.target)].classList.add('on');

    const toggle = (labels: [string, string], get: () => boolean, set: (v: boolean) => void) => {
      const b = h('button', { class: 'diag-btn stt-toggle' });
      const paint = () => (b.textContent = get() ? labels[0] : labels[1]);
      b.addEventListener('click', () => {
        set(!get());
        paint();
      });
      paint();
      return b;
    };
    const modeBtn = toggle(
      ['Формат: PCM 16 кГц (Web Audio)', `Формат: ${sup.media || 'MediaRecorder'} (MediaRecorder)`],
      () => this.mode === 'pcm',
      (v) => (this.mode = v ? 'pcm' : 'media'),
    );
    const ktBtn = toggle(['Подсказка слов сервису: да', 'Подсказка слов сервису: нет'], () => this.keyterms, (v) => (this.keyterms = v));

    const level = h('div', { class: 'stt-level' });
    const count = h('div', { class: 'stt-count' }, '');
    const mic = h(
      'button',
      { class: 'stt-mic', 'aria-label': 'Записать ответ' },
      level,
      h('span', { class: 'stt-mic-icon', html: MIC }),
      count,
    );
    const result = h('pre', { class: 'stt-result' }, 'Выберите фразу и нажмите микрофон. Запись — 4 секунды.');
    const hist = h('pre', { class: 'stt-hist' });

    mic.addEventListener('click', () => {
      if (this.busy) return;
      this.busy = true;
      mic.classList.add('rec');
      const t0 = performance.now();
      const tick = window.setInterval(() => {
        count.textContent = String(Math.max(1, Math.ceil((REC_MS - (performance.now() - t0)) / 1000)));
      }, 100);
      count.textContent = '4';
      const target = this.target;
      // record() — прямо в обработчике click: AudioContext и аудиосессия переключаются в жесте
      record(REC_MS, this.mode, (v) => level.style.setProperty('--lv', String(Math.min(1, v * 3))))
        .then(async (rec) => {
          clearInterval(tick);
          mic.classList.remove('rec');
          mic.classList.add('wait');
          count.textContent = '…';
          result.textContent = `Запись: ${rec.type}, ${kb(rec.blob.size)}, ${sec(rec.ms)}, пик ${db(rec.peak)}. Проверяю…`;
          const r = await recognize(rec.blob, rec.type, { terms: target.id, keyterms: this.keyterms });
          const m = r.ok ? matchAnswer(r.text, target) : null;
          const verdict = !r.ok ? `ошибка: ${ERRORS[r.error ?? ''] ?? r.error} (${r.status})` : m?.ok ? `ЗАСЧИТАНО ✓ (${HOW[m.how ?? '']}: «${m.via}»)` : 'НЕ засчитано';
          result.textContent = [
            `Фраза: ${target.phrase}`,
            `Услышал сервис: ${r.ok ? `«${r.text}»` : '—'}`,
            `Итог: ${verdict}`,
            `Проверка заняла: ${sec(r.totalMs)} (из них ElevenLabs ${sec(r.sttMs)}, удаление расшифровки ${sec(r.delMs)}${r.deleted === false ? ' — не удалилась' : ''})`,
            `Звук: ${rec.type}, ${kb(rec.blob.size)}, ${sec(rec.ms)}, ${rec.sampleRate} Гц, пик ${db(rec.peak)}`,
            `Подсказка слов: ${r.keyterms === 'on' ? 'да' : r.keyterms === 'rejected' ? 'сервис не принял, проверено без неё' : 'нет'}`,
          ].join('\n');
          this.history.unshift({
            at: new Date().toLocaleTimeString(),
            phrase: target.phrase,
            text: r.ok ? r.text : '—',
            verdict: !r.ok ? 'ошибка' : m?.ok ? '✓' : '✗',
            total: sec(r.totalMs),
          });
          this.history.length = Math.min(this.history.length, 20);
          hist.textContent = this.history.map((a) => `${a.at}  ${a.verdict}  ${a.phrase} → «${a.text}»  ${a.total}`).join('\n');
        })
        .catch((e: unknown) => {
          clearInterval(tick);
          mic.classList.remove('rec');
          const err = e as Error;
          result.textContent = `Микрофон не включился: ${err?.name ?? ''} ${err?.message ?? e}\n(NotAllowedError — нет разрешения на микрофон: Настройки → Safari → Микрофон)`;
        })
        .finally(() => {
          this.busy = false;
          mic.classList.remove('wait');
          count.textContent = '';
          level.style.setProperty('--lv', '0');
        });
    });

    const tolerance = h(
      'pre',
      { class: 'stt-tol' },
      [
        'Как засчитываем: без регистра и знаков; засчитано, если в ответе есть ключевое слово, его детский вариант,',
        'слово с одной ошибкой в букве (для beaver и friend) или мягкий допуск. Ребёнок «неправильно» не слышит никогда.',
        '',
        ...TARGETS.flatMap((t) => [
          `${t.phrase} → ${t.keyword}`,
          `  детские варианты: ${t.variants.join(', ')}`,
          `  мягкие допуски: ${t.loose.join(', ')}`,
          `  одна буква: ${t.fuzzy ? 'да' : 'нет (слово короткое)'}`,
        ]),
      ].join('\n'),
    );

    this.el = h(
      'div',
      { class: 'screen diag stt' },
      h('h1', {}, 'Проба распознавания речи'),
      h(
        'pre',
        {},
        [
          `сборка: ${__BUILD__}`,
          `открыто: ${standalone ? 'с экрана «Домой»' : 'в браузере'}`,
          `микрофон: ${sup.gum ? 'есть' : 'НЕТ'}; MediaRecorder: ${sup.media === null ? 'нет' : sup.media || 'есть, формат не сообщает'}; аудиосессия: ${sup.session ?? 'нет'}`,
        ].join('\n'),
      ),
      phrases,
      mic,
      result,
      h('div', { class: 'diag-btns' }, modeBtn, ktBtn),
      h(
        'div',
        { class: 'diag-btns' },
        this.btn('Звук после записи: сигнал', async () => {
          const ok = await this.app.audio.play([{ url: beepUrl, text: '' }]);
          result.textContent += `\nСигнал после записи: ${ok ? 'проигран' : 'прерван'} (громко ли, из основного динамика?)`;
        }),
        this.btn('Выйти в приложение', () => {
          location.href = location.pathname;
        }),
      ),
      h('h2', {}, 'Попытки (только на этой странице)'),
      hist,
      h('h2', {}, 'Допуски'),
      tolerance,
    );
  }

  private btn(label: string, fn: () => void | Promise<void>) {
    const b = h('button', { class: 'diag-btn' }, label);
    b.addEventListener('click', () => void Promise.resolve().then(fn).catch(() => {}));
    return b;
  }

  destroy() {}
}

const MIC =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 17v5"/><path d="M8 22h8"/></svg>';

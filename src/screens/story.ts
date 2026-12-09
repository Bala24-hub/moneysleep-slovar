// Экран сказки (путь запуска v2, макет 2-skazka-srazu, утверждён Герхардом 09.12.2026).
// Открывается сразу: уровень приходит с плитки первого экрана, сказка и место — где ребёнок остановился
// (отдельно для каждого уровня; после конца сказки — сначала). Переключателя уровней здесь нет.
// Сверху: крестик (на первый экран), «N из 13» — номер картинки; кнопка полки скрыта (полка ждёт макета).
// Картинка — по кадрам (Дополнение 2, 10.12.2026, src/ui/story-picture.ts): на каждое предложение (бит из shots.json)
// свой неподвижный кадр, смена растворением 280 мс, дождь и моргание кодом. Листание и подсветка — по битам shots.json
// (реплика автора склеена с цитатой). Рассказчик звучит на скорости из voice.json (0,85), оригиналы 1,0 — рядом.
// Звучащее предложение — чёрным, остальные — серым;
// слово по нажатию — подсказка с переводом (без значка звука, пока нет записей слов). Строка перевода
// под текстом; внизу — перевод вкл/выкл, назад, пауза/плей, вперёд, скорость.
// «Вперёд»/«назад» листают по предложению. Рассказчик (если записан для уровня — content/stories/<lang>/<id>.voice.json):
// сказка читается сама сразу при открытии, с текущего предложения; звучащее слово подсвечивается по таймингам,
// текущее предложение и перевод идут за голосом; после реплики — следующая. Пауза/плей — стоп/продолжить с начала
// текущего предложения. Скорость пока приглушена и без действия. Механика «твоя очередь» — позже (сейчас чтение целиком).
// Нет записи у реплики — плей приглушён, листание по нажатию. В конце — storyEnding() (временная монета → карта).
import type { App, Screen } from '../app.ts';
import { url } from '../content/loader.ts';
import { PARENT_LANG, t } from '../i18n.ts';
import { getKv, setKv } from '../progress/db.ts';
import { helloDone, savePos, savedPos, setHelloDone, storyFile, storyShots, storyToOpen, storyVoice } from '../stories/load.ts';
import {
  START, WORD, firstWordOf, lineText, linesOf, lookup, narration, narrationUrl, nextPos, pictureUrl, prepare, prevPos,
  sentenceOfWord, validPos, wordAt, wordCounts,
  type Level, type Pos, type ShownLine, type StoryFile, type StoryMeta, type StoryShots, type StoryVoice, type StoryVoiceLine,
} from '../stories/story.ts';
import { StoryPicture } from '../ui/story-picture.ts';
import { h, nextFrame, onTap, sleep } from '../ui/dom.ts';
import { PI } from '../ui/put-icons.ts';
import { layoutPut } from './put-layout.ts';
import { storyEnding } from './story-end.ts';
import './put.css';

const TR_KV = 'story.tr';
/** Подсказка слова сама прячется через … мс. */
const TIP_MS = 6000;
/** Пауза между репликами рассказчика, мс. */
const GAP_MS = 900;

export class StoryScreen implements Screen {
  el: HTMLElement;
  private lines: ShownLine[];
  private pos: Pos;
  private picture: StoryPicture;
  private body: HTMLDivElement;
  /** Все реплики обоих уровней — по ним считается высота поля текста. */
  private allLines: ShownLine[];
  private cnt: HTMLElement;
  private en: HTMLParagraphElement;
  private tr: HTMLDivElement;
  private trText: HTMLSpanElement;
  private trBtn: HTMLButtonElement;
  private prevBtn: HTMLButtonElement;
  private tip: HTMLDivElement;
  private tipWord: HTMLElement | null = null;
  private tipTimer = 0;
  private ending = false;
  private gone = false;
  private playBtn: HTMLButtonElement;
  private playing = false;
  /** Номер прохода чтения: смена (пауза, листание, уход) обрывает прежний. */
  private run = 0;
  private raf = 0;
  private texts: string[];

  /** Заранее загрузить сказку уровня 1 (первый экран): по нажатию она откроется сразу. */
  static async preload(app: App): Promise<void> {
    try {
      await storyFile(await storyToOpen(1, app.content.pack.lang));
    } catch {
      /* откроется по нажатию */
    }
  }

  static async open(app: App, level: Level): Promise<StoryScreen> {
    const meta = await storyToOpen(level, app.content.pack.lang);
    const [file, pos, showTr, voice, shots] = await Promise.all([
      storyFile(meta), savedPos(meta.id, level), getKv(TR_KV, true), storyVoice(meta), storyShots(meta),
    ]);
    return new StoryScreen(app, meta, file, level, pos, showTr, voice, shots);
  }

  constructor(
    private app: App,
    private meta: StoryMeta,
    private file: StoryFile,
    private level: Level,
    saved: Pos | null,
    private showTr: boolean,
    private voice: StoryVoice | null = null,
    shots: StoryShots | null = null,
  ) {
    this.lines = prepare(linesOf(file, level), PARENT_LANG, shots, level);
    this.allLines = ([1, 2] as const).flatMap((lv) => (lv === level ? this.lines : prepare(linesOf(file, lv), PARENT_LANG, shots, lv)));
    this.picture = new StoryPicture(meta, shots);
    this.texts = linesOf(file, level).map(lineText);
    this.pos = validPos(this.lines, saved);

    const btn = (cls: string, icon: string, label: string, fn?: () => void) => {
      const b = h('button', { class: `st-b ${cls}`, 'aria-label': label, html: icon });
      if (fn) onTap(b, () => {
        app.touched();
        fn();
      });
      else b.setAttribute('aria-disabled', 'true');
      return b;
    };
    this.cnt = h('b', { class: 'st-cnt' });
    const shelf = btn('st-round st-shelf', PI.shelf, t('story.shelf'));
    shelf.hidden = true; // полка сказок ждёт макета
    const top = h('div', { class: 'st-top' }, btn('st-round', PI.close, t('story.close'), () => void this.close()), this.cnt, shelf);

    const picBox = this.picture.el;

    this.en = h('p', { class: 'st-en' });
    onTap(this.en, (ev) => {
      const w = (ev.target as Element).closest('.st-w') as HTMLElement | null;
      if (w) this.showTip(w);
    });
    this.trText = h('span');
    this.tr = h('div', { class: 'st-tr' }, h('u', {}, PARENT_LANG.toUpperCase()), this.trText);
    const body = h('div', { class: 'st-body' }, this.en, this.tr);
    this.body = body;

    this.trBtn = btn('st-trb', PI.translate, t('story.tr'), () => void this.toggleTr());
    this.prevBtn = btn('st-nav', PI.prev, t('story.prev'), () => this.go(-1));
    this.playBtn = btn('st-play', PI.play, t('story.play'), () => (this.playing ? this.pause() : void this.read()));
    const ctl = h('div', { class: 'st-ctl' },
      this.trBtn,
      this.prevBtn,
      this.playBtn,
      btn('st-nav', PI.next, t('story.next'), () => this.go(1)),
      btn('st-round dim', PI.speed, t('story.speed'))); // скорость — вместе с рассказчиком

    this.tip = h('div', { class: 'st-tip' });
    this.el = h('div', { class: 'screen put story' }, h('div', { class: 'st-wrap' }, top, picBox, body, ctl), this.tip);
    // нажатие мимо слова прячет подсказку
    this.el.addEventListener('pointerdown', (e) => {
      if (!(e.target as Element).closest('.st-w, .st-tip')) this.hideTip();
    });
    this.render();
    void this.intro();
  }

  layout() {
    layoutPut(this.el);
    this.fitTextField();
    // шрифт мог догрузиться позже: пересчитать поле
    void document.fonts?.ready.then(() => this.fitTextField());
    if (this.tipWord) this.placeTip(this.tipWord);
  }

  /** Самый первый запуск: приветствие Мо перед первой сказкой; потом — подсказка экрана. */
  private async intro() {
    await nextFrame();
    if (!(await helloDone())) {
      await setHelloDone();
      const hello = this.app.speech.greeting();
      if (hello.url && !this.gone) await this.app.audio.play([hello]);
    }
    if (this.gone) return;
    await this.app.hints.play(this.app.audio, 'hint.story');
    // «нажал — сразу идёт сказка»: если рассказчик записан, читаем сами
    if (!this.gone && !this.playing && !this.ending && this.rec(this.pos.r)) void this.read();
  }

  // ------------------------------------------------------------------ рассказчик
  /** Запись реплики r (по нынешнему тексту, на скорости из voice.json) или null. */
  private rec(r: number): StoryVoiceLine | null {
    return narration(this.voice, this.level, r, this.texts[r])?.line ?? null;
  }

  /** Файл записи реплики r (замедленный, если есть). */
  private recUrl(r: number): string {
    return url(narrationUrl(this.meta, this.level, r, narration(this.voice, this.level, r, this.texts[r])?.rate));
  }

  private setPlaying(on: boolean) {
    this.playing = on;
    this.playBtn.innerHTML = on ? PI.pause : PI.play;
    this.playBtn.classList.toggle('on', on);
  }

  /** Читать с текущего предложения: реплика за репликой до конца сказки (или до паузы / листания). */
  private async read() {
    const my = ++this.run;
    this.setPlaying(true);
    this.app.touched();
    this.app.audio.unlock();
    this.hideTip();
    this.follow(my);
    while (my === this.run && !this.gone) {
      const r = this.pos.r;
      const rec = this.rec(r);
      if (!rec) break;
      const counts = wordCounts(this.lines[r].sentences);
      const w = firstWordOf(counts, this.pos.s);
      const from = this.pos.s > 0 && rec.wt[w] ? Math.max(0, rec.wt[w][0] - 0.12) : 0;
      const ok = await this.app.audio.play([{ url: this.recUrl(r), text: '', from }]);
      if (!ok || my !== this.run || this.gone) return;
      const next = this.lines[r + 1] ? { r: r + 1, s: 0 } : null;
      if (!next) {
        this.stopReading();
        void this.finish();
        return;
      }
      await sleep(GAP_MS);
      if (my !== this.run || this.gone) return;
      this.pos = next;
      this.render();
      void savePos(this.meta.id, this.level, next);
    }
    if (my === this.run) this.stopReading();
  }

  /** Подсветка звучащего слова; предложение и перевод идут за голосом. */
  private follow(my: number) {
    cancelAnimationFrame(this.raf);
    const tick = () => {
      if (my !== this.run || this.gone) return;
      const c = this.app.audio.clock();
      const r = this.pos.r;
      const rec = this.rec(r);
      if (c && rec && c.url === this.recUrl(r)) {
        const i = wordAt(rec.wt, c.t);
        if (i >= 0) {
          const s = sentenceOfWord(wordCounts(this.lines[r].sentences), i);
          if (s !== this.pos.s) {
            this.pos = { r, s };
            this.render();
            void savePos(this.meta.id, this.level, this.pos);
          }
          this.markWord(i);
        }
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private markWord(i: number) {
    const cur = this.en.querySelector('.st-x.now');
    const want = this.en.querySelector(`.st-x[data-i="${i}"]`);
    if (cur === want) return;
    cur?.classList.remove('now');
    want?.classList.add('now');
  }

  private stopReading() {
    this.run++;
    cancelAnimationFrame(this.raf);
    this.setPlaying(false);
    this.en.querySelector('.st-x.now')?.classList.remove('now');
  }

  private pause() {
    this.app.touched();
    this.stopReading();
    this.app.audio.stop();
  }

  // ------------------------------------------------------------------ показ
  private render() {
    const line = this.lines[this.pos.r];
    this.cnt.textContent = t('story.count', { n: line.p, m: this.meta.pictures });
    this.picture.show(line.p, line.shots[this.pos.s] ?? 'wide');
    const counts = wordCounts(line.sentences);
    this.en.replaceChildren(...line.sentences.map((s, i) => this.sentence(s, i === this.pos.s, firstWordOf(counts, i))));
    const tr = line.tr[this.pos.s] ?? '';
    this.trText.textContent = tr;
    this.tr.classList.toggle('off', !this.showTr || !tr);
    this.trBtn.classList.toggle('on', this.showTr);
    this.trBtn.setAttribute('aria-pressed', String(this.showTr));
    this.prevBtn.classList.toggle('dim', !prevPos(this.lines, this.pos));
    this.playBtn.classList.toggle('dim', !this.rec(this.pos.r));
    // следующие картинки — заранее
    for (const l of this.lines.slice(this.pos.r + 1, this.pos.r + 4)) if (l.p !== line.p) new Image().src = url(pictureUrl(this.meta, l.p));
  }

  /**
   * Постоянная рамка картинки (решение Герхарда 10.12.2026: «Да, закрепить»): поле текста под картинкой одной высоты —
   * по самой длинной реплике обоих уровней (английский текст + самая длинная строка перевода). Рамка и кнопки не двигаются.
   * На маленьком экране поле не отнимает у картинки больше, чем нужно для её минимальной высоты: тогда оно листается.
   */
  private fitTextField() {
    const wrap = this.body.parentElement;
    if (!wrap || !this.body.clientWidth) return;
    const m = h('div', { class: 'st-body st-measure', style: `width:${this.body.getBoundingClientRect().width}px` });
    const en = h('p', { class: 'st-en' });
    const tr = h('div', { class: 'st-tr' }, h('u', {}, PARENT_LANG.toUpperCase()), h('span'));
    m.append(en, tr);
    wrap.append(m);
    let max = 0;
    for (const l of this.allLines) {
      en.textContent = l.sentences.join(' ');
      const enH = m.scrollHeight - tr.offsetHeight;
      let trH = 0;
      for (const t of new Set(l.tr)) {
        (tr.lastElementChild as HTMLElement).textContent = t;
        trH = Math.max(trH, tr.offsetHeight);
      }
      max = Math.max(max, enH + trH);
    }
    m.remove();
    const land = this.el.classList.contains('land');
    // портрет: картинке остаётся не меньше её минимальной высоты, иначе поле листается
    const pic = wrap.querySelector('.st-pic') as HTMLElement;
    const picMin = parseFloat(getComputedStyle(pic).minHeight) || 0;
    const room = land ? max : wrap.clientHeight - (wrap.querySelector('.st-top') as HTMLElement).offsetHeight - (wrap.querySelector('.st-ctl') as HTMLElement).offsetHeight - picMin
      - parseFloat(getComputedStyle(wrap).paddingBottom || '0');
    this.body.style.height = `${Math.ceil(Math.min(max + 2, room))}px`;
  }

  /** Предложение: каждое слово — span с номером в реплике (подсветка голоса); слова из словаря нажимаются. */
  private sentence(text: string, cur: boolean, first: number): HTMLElement {
    const el = h('span', { class: `st-s${cur ? ' cur' : ''}` });
    let last = 0;
    let i = first;
    for (const m of text.matchAll(WORD)) {
      const at = m.index ?? 0;
      if (at > last) el.append(text.slice(last, at));
      el.append(h('span', { class: `st-x${lookup(this.file.dict, m[0]) ? ' st-w' : ''}`, 'data-i': String(i++) }, m[0]));
      last = at + m[0].length;
    }
    if (last < text.length) el.append(text.slice(last));
    el.append(' ');
    return el;
  }

  // ------------------------------------------------------------------ листание
  private go(d: 1 | -1) {
    if (this.ending) return;
    this.hideTip();
    const was = this.playing;
    if (was) {
      this.stopReading();
      this.app.audio.stop();
    }
    const p = d > 0 ? nextPos(this.lines, this.pos) : prevPos(this.lines, this.pos);
    if (!p) {
      if (d > 0) void this.finish();
      return;
    }
    this.pos = p;
    this.render();
    void savePos(this.meta.id, this.level, p);
    // читали — читаем дальше с нового предложения
    if (was && this.rec(p.r)) void this.read();
  }

  /** Конец сказки: следующий вход — сначала; монета (временная концовка) и карта. */
  private async finish() {
    if (this.ending) return;
    this.ending = true;
    this.stopReading();
    this.el.classList.add('ending');
    await savePos(this.meta.id, this.level, START);
    await storyEnding(this.app, this.el);
  }

  private async toggleTr() {
    this.showTr = !this.showTr;
    this.render();
    await setKv(TR_KV, this.showTr);
  }

  private async close() {
    this.hideTip();
    this.stopReading();
    this.app.audio.stop();
    const { FirstScreen } = await import('./first.ts');
    this.app.show(new FirstScreen(this.app));
  }

  // ------------------------------------------------------------------ перевод слова
  private showTip(w: HTMLElement) {
    const e = lookup(this.file.dict, w.textContent ?? '');
    if (!e) return;
    this.app.touched();
    this.tipWord?.classList.remove('sel');
    this.tipWord = w;
    w.classList.add('sel');
    // как в макете — только перевод; пояснение в скобках в конце не показываем
    this.tip.textContent = e[1].replace(/\s*\([^()]*\)\s*$/, '') || e[1];
    this.tip.classList.add('on');
    this.placeTip(w);
    clearTimeout(this.tipTimer);
    this.tipTimer = window.setTimeout(() => this.hideTip(), TIP_MS);
  }

  private placeTip(w: HTMLElement) {
    const box = this.el.getBoundingClientRect();
    const r = w.getBoundingClientRect();
    const tw = this.tip.offsetWidth;
    const th = this.tip.offsetHeight;
    const pad = 8;
    const cx = r.left + r.width / 2 - box.left;
    const left = Math.max(pad, Math.min(box.width - tw - pad, cx - tw / 2));
    this.tip.style.left = `${left}px`;
    this.tip.style.top = `${r.top - box.top - th - 10}px`;
    this.tip.style.setProperty('--ax', `${cx - left}px`);
  }

  private hideTip() {
    clearTimeout(this.tipTimer);
    this.tip.classList.remove('on');
    this.tipWord?.classList.remove('sel');
    this.tipWord = null;
  }

  destroy() {
    this.gone = true;
    this.run++;
    cancelAnimationFrame(this.raf);
    this.picture.destroy();
    this.hideTip();
  }
}

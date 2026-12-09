// Экран сказки (путь запуска v2, макет 2-skazka-srazu, утверждён Герхардом 09.12.2026).
// Открывается сразу: уровень приходит с плитки первого экрана, сказка и место — где ребёнок остановился
// (отдельно для каждого уровня; после конца сказки — сначала). Переключателя уровней здесь нет.
// Сверху: крестик (на первый экран), «N из 13» — номер картинки; кнопка полки скрыта (полка ждёт макета).
// Картинка целиком (fit) с размытым фоном по бокам. Звучащее предложение — чёрным, остальные — серым;
// слово по нажатию — подсказка с переводом (без значка звука, пока нет записей слов). Строка перевода
// под текстом; внизу — перевод вкл/выкл, назад, пауза/плей, вперёд, скорость.
// Пока рассказчика нет: «вперёд»/«назад» листают по предложению; пауза/плей и скорость приглушены и без действия.
// В конце — storyEnding() (временная монета → карта My Journey).
import type { App, Screen } from '../app.ts';
import { url } from '../content/loader.ts';
import { PARENT_LANG, t } from '../i18n.ts';
import { getKv, setKv } from '../progress/db.ts';
import { helloDone, savePos, savedPos, setHelloDone, storyFile, storyToOpen } from '../stories/load.ts';
import {
  START, WORD, linesOf, lookup, nextPos, pictureUrl, prepare, prevPos, validPos,
  type Level, type Pos, type ShownLine, type StoryFile, type StoryMeta,
} from '../stories/story.ts';
import { h, nextFrame, onTap } from '../ui/dom.ts';
import { PI } from '../ui/put-icons.ts';
import { layoutPut } from './put-layout.ts';
import { storyEnding } from './story-end.ts';
import './put.css';

const TR_KV = 'story.tr';
/** Подсказка слова сама прячется через … мс. */
const TIP_MS = 6000;

export class StoryScreen implements Screen {
  el: HTMLElement;
  private lines: ShownLine[];
  private pos: Pos;
  private pic = 0;
  private layers: HTMLDivElement[];
  private front = 0;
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
    const [file, pos, showTr] = await Promise.all([storyFile(meta), savedPos(meta.id, level), getKv(TR_KV, true)]);
    return new StoryScreen(app, meta, file, level, pos, showTr);
  }

  constructor(
    private app: App,
    private meta: StoryMeta,
    private file: StoryFile,
    private level: Level,
    saved: Pos | null,
    private showTr: boolean,
  ) {
    this.lines = prepare(linesOf(file, level), PARENT_LANG);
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

    this.layers = [0, 1].map(() => h('div', { class: 'st-layer' }, h('div', { class: 'st-blur' }), h('img', { class: 'st-img', alt: '', draggable: 'false' })));
    const picBox = h('div', { class: 'st-pic' }, ...this.layers);

    this.en = h('p', { class: 'st-en' });
    onTap(this.en, (ev) => {
      const w = (ev.target as Element).closest('.st-w') as HTMLElement | null;
      if (w) this.showTip(w);
    });
    this.trText = h('span');
    this.tr = h('div', { class: 'st-tr' }, h('u', {}, PARENT_LANG.toUpperCase()), this.trText);
    const body = h('div', { class: 'st-body' }, this.en, this.tr);

    this.trBtn = btn('st-trb', PI.translate, t('story.tr'), () => void this.toggleTr());
    this.prevBtn = btn('st-nav', PI.prev, t('story.prev'), () => this.go(-1));
    const ctl = h('div', { class: 'st-ctl' },
      this.trBtn,
      this.prevBtn,
      btn('st-play dim', PI.play, t('story.play')), // рассказчика пока нет: без действия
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
    if (!this.gone) void this.app.hints.play(this.app.audio, 'hint.story');
  }

  // ------------------------------------------------------------------ показ
  private render() {
    const line = this.lines[this.pos.r];
    this.cnt.textContent = t('story.count', { n: line.p, m: this.meta.pictures });
    this.setPicture(line.p);
    this.en.replaceChildren(...line.sentences.map((s, i) => this.sentence(s, i === this.pos.s)));
    const tr = line.tr[this.pos.s] ?? '';
    this.trText.textContent = tr;
    this.tr.classList.toggle('off', !this.showTr || !tr);
    this.trBtn.classList.toggle('on', this.showTr);
    this.trBtn.setAttribute('aria-pressed', String(this.showTr));
    this.prevBtn.classList.toggle('dim', !prevPos(this.lines, this.pos));
    // следующие картинки — заранее
    for (const l of this.lines.slice(this.pos.r + 1, this.pos.r + 4)) if (l.p !== line.p) new Image().src = url(pictureUrl(this.meta, l.p));
  }

  /** Предложение: слова из словаря — нажимаются (подсказка с переводом). */
  private sentence(text: string, cur: boolean): HTMLElement {
    const el = h('span', { class: `st-s${cur ? ' cur' : ''}` });
    let last = 0;
    for (const m of text.matchAll(WORD)) {
      const at = m.index ?? 0;
      if (at > last) el.append(text.slice(last, at));
      el.append(lookup(this.file.dict, m[0]) ? h('span', { class: 'st-w' }, m[0]) : m[0]);
      last = at + m[0].length;
    }
    if (last < text.length) el.append(text.slice(last));
    el.append(' ');
    return el;
  }

  private setPicture(p: number) {
    if (p === this.pic) return;
    const first = this.pic === 0;
    this.pic = p;
    const src = url(pictureUrl(this.meta, p));
    const next = this.layers[first ? this.front : 1 - this.front];
    (next.querySelector('.st-blur') as HTMLElement).style.backgroundImage = `url("${src}")`;
    const img = next.querySelector('img')!;
    img.src = src;
    if (first) {
      next.classList.add('on');
      return;
    }
    const show = () => {
      this.layers[this.front].classList.remove('on');
      next.classList.add('on');
      this.front = 1 - this.front;
    };
    if (img.complete) show();
    else img.decode().then(show, show);
  }

  // ------------------------------------------------------------------ листание
  private go(d: 1 | -1) {
    if (this.ending) return;
    this.hideTip();
    const p = d > 0 ? nextPos(this.lines, this.pos) : prevPos(this.lines, this.pos);
    if (!p) {
      if (d > 0) void this.finish();
      return;
    }
    this.pos = p;
    this.render();
    void savePos(this.meta.id, this.level, p);
  }

  /** Конец сказки: следующий вход — сначала; монета (временная концовка) и карта. */
  private async finish() {
    this.ending = true;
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
    this.hideTip();
  }
}

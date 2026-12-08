// Рот Мо под голос: дорожка рта считается заранее (scripts/mouth-tracks.mjs) и лежит рядом с mp3 — <имя>.mouth.json.
// Приложение только идёт по ней по времени звука, поэтому рот одинаков на всех устройствах.
// MoTalker — для двора и карты: в покое Мо стоит в своей позе (wave, happy…), на время реплики его место занимает
// стоящий Мо с ртом (ступни в той же точке, тот же рост), после реплики возвращается прежняя поза.
import type { AudioEngine } from '../audio/engine.ts';
import { MoFigure, POSE, feetOf, poseOfSrc, type PoseId } from './mo-figure.ts';

export interface MouthTrack {
  v: 1;
  /** Длина кадра, мс. */
  ms: number;
  /** Длина звука, с. */
  dur: number;
  /** sha1 mp3, по которому сделана дорожка (тест проверяет, что она не устарела). */
  sha1: string;
  /** Рот по кадрам: 0 закрыт, 1 small, 2 medium, 3 o, 4 a. */
  m: string;
}

export const trackUrl = (audioUrl: string) => audioUrl.replace(/\.(mp3|m4a)(\?.*)?$/, '.mouth.json');

const tracks = new Map<string, Promise<MouthTrack | null>>();
const ready = new Map<string, MouthTrack | null>();
export function loadTrack(audioUrl: string): Promise<MouthTrack | null> {
  let p = tracks.get(audioUrl);
  if (!p) {
    p = fetch(trackUrl(audioUrl))
      .then((r) => (r.ok ? (r.json() as Promise<MouthTrack>) : null))
      .catch(() => null)
      .then((t) => {
        ready.set(audioUrl, t);
        return t;
      });
    tracks.set(audioUrl, p);
  }
  return p;
}

/** Дорожка, если уже загружена; если нет — начинает загрузку и пока отвечает undefined. */
export function trackNow(audioUrl: string): MouthTrack | null | undefined {
  if (!tracks.has(audioUrl)) void loadTrack(audioUrl);
  return ready.get(audioUrl);
}

/** Рот сейчас по тому, что звучит: 0, если звук без дорожки (эффект) или тишина. */
export function mouthNow(audio: AudioEngine): number {
  const c = audio.clock();
  if (!c) return 0;
  const t = trackNow(c.url);
  return t ? mouthAt(t, c.t) : 0;
}

/** Рот в момент t (с от начала звука). */
export function mouthAt(t: MouthTrack, sec: number): number {
  const i = Math.floor((sec * 1000) / t.ms);
  return i < 0 || i >= t.m.length ? 0 : t.m.charCodeAt(i) - 48;
}

/** Жест во время речи — поза стоящего Мо с поднятыми руками; без жеста Мо просто стоит. У всех есть рот. */
export type TalkGesture = 'up' | 'point' | 'open';
const TALK_POSES: readonly PoseId[] = ['stand', 'gest_up', 'gest_point', 'gest_open'];
const talkPose = (g: TalkGesture | null): PoseId => (g ? (`gest_${g}` as PoseId) : 'stand');

/** Лёгкий подскок при смене позы: два кадра вверх (2,5 % и 1,25 % роста), без изменения размера. */
export function hop(el: HTMLElement, body: number) {
  const a = Math.max(3, body * 0.025);
  el.animate([{ translate: `0 ${-a}px` }, { translate: `0 ${-a / 2}px`, offset: 0.5 }, { translate: '0 0' }], { duration: 120, easing: 'linear' });
}

export class MoTalker {
  private fig: MoFigure | null = null;
  private rest: HTMLElement | null = null;
  private raf = 0;
  private timer = 0;
  private track: MouthTrack | null = null;
  private voice = '';

  constructor(private audio: AudioEngine) {}

  /**
   * Голос реплики начался. rest — картинка Мо в покое; voice — url голоса (как в audio.play);
   * gesture — жест на время реплики (null — стоит и говорит).
   */
  begin(rest: HTMLImageElement, voice: string, track: Promise<MouthTrack | null>, gesture: TalkGesture | null = null) {
    this.end();
    const id = poseOfSrc(rest.getAttribute('src') ?? '');
    if (!id || !rest.isConnected || getComputedStyle(rest).visibility === 'hidden' || getComputedStyle(rest).display === 'none') return;
    const d = POSE[id];
    const box = { left: rest.offsetLeft, top: rest.offsetTop, width: rest.offsetWidth };
    if (!box.width) return;
    const f = feetOf(d, box);
    const fig = (this.fig ??= new MoFigure(TALK_POSES, 'mo-fig-talk'));
    fig.setPose(talkPose(gesture));
    fig.setMouth(0);
    Object.assign(fig.el.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${(box.width * d.h) / d.w}px`, zIndex: rest.style.zIndex });
    fig.fit(f.x - box.left, f.y - box.top, f.body);
    rest.after(fig.el);
    rest.classList.add('mo-talk-off');
    hop(fig.el, f.body);
    this.rest = rest;
    this.voice = voice;
    this.track = null;
    void track.then((t) => {
      if (this.rest === rest && this.voice === voice) this.track = t;
    });
    const tick = () => {
      // оживление может само спрятать Мо (скамейка: Мо садится) — тогда и говорящего не видно
      fig.el.style.visibility = rest.style.visibility === 'hidden' ? 'hidden' : '';
      const c = this.audio.clock();
      fig.setMouth(this.track && c && c.url === voice ? mouthAt(this.track, c.t) : 0);
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  /** Реплика кончилась: через afterMs (рот уже закрыт) — прежняя поза. */
  end(afterMs = 0) {
    clearTimeout(this.timer);
    if (afterMs > 0 && this.rest) {
      this.timer = window.setTimeout(() => this.end(), afterMs);
      return;
    }
    cancelAnimationFrame(this.raf);
    this.fig?.el.remove();
    this.rest?.classList.remove('mo-talk-off');
    this.rest = null;
    this.track = null;
    this.voice = '';
  }
}

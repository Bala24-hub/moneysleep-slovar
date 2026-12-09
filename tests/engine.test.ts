// AudioEngine не должен висеть, если iOS не дала запустить звук (стартовый экран зависал на play).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine, RESUME_MS, TAIL_MS, TICK_MS } from '../src/audio/engine.ts';

/** Поддельный AudioContext: resume и onended ведут себя так, как скажет тест. */
class FakeCtx {
  static resumes: 'never' | 'ok' = 'never';
  static ends: 'never' | 'ok' = 'ok';
  static log: string[] | null = null;
  /** Сколько мс после запуска часы контекста ещё стоят (так бывает на iPhone). */
  static frozenMs = 0;
  /** Когда запущен последний источник (Date.now()). */
  static startedAt = -1;
  constructor() {
    FakeCtx.log?.push('ctx');
  }
  state: 'suspended' | 'running' = 'suspended';
  onstatechange: null | (() => void) = null;
  private runAt = 0;
  get currentTime() {
    if (this.state !== 'running') return 0;
    const t = Date.now() - this.runAt - FakeCtx.frozenMs;
    return t > 0 ? t / 1000 : 0;
  }
  sampleRate = 44100;
  baseLatency = 0;
  destination = {};
  createAnalyser() {
    return { fftSize: 0, smoothingTimeConstant: 0, frequencyBinCount: 512, connect() {}, getByteFrequencyData() {} };
  }
  createBuffer() {
    return {};
  }
  createBufferSource() {
    const src = {
      buffer: null as unknown,
      onended: null as null | (() => void),
      connect() {},
      start() {
        FakeCtx.startedAt = Date.now();
        if (FakeCtx.ends === 'ok') setTimeout(() => src.onended?.(), 300);
      },
      stop() {},
    };
    return src;
  }
  resume() {
    FakeCtx.log?.push('resume');
    if (FakeCtx.resumes === 'never') return new Promise<void>(() => {});
    if (this.state !== 'running') this.runAt = Date.now();
    this.state = 'running';
    return Promise.resolve();
  }
  decodeAudioData() {
    return Promise.resolve({ duration: 0.3 });
  }
}

const seg = { url: '/a.mp3', text: 'Learn English with me!' };

beforeEach(() => {
  vi.useFakeTimers();
  const g = globalThis as unknown as Record<string, unknown>;
  g.window = globalThis;
  g.AudioContext = FakeCtx;
  g.fetch = () => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
});
afterEach(() => {
  vi.useRealTimers();
  const g = globalThis as unknown as Record<string, unknown>;
  delete g.Audio;
  delete g.document;
  FakeCtx.log = null;
  FakeCtx.frozenMs = 0;
  if ('audioSession' in navigator) delete (navigator as unknown as Record<string, unknown>).audioSession;
});

/** Сколько миллисекунд (по поддельным часам) прошло до конца play(). */
async function timePlay(a: AudioEngine): Promise<{ ms: number; ok: boolean }> {
  let done: boolean | null = null;
  const t0 = Date.now();
  void a.play([seg]).then((v) => (done = v));
  for (let i = 0; i < 100 && done === null; i++) await vi.advanceTimersByTimeAsync(50);
  return { ms: Date.now() - t0, ok: done === true };
}

describe('звук без зависаний (iOS)', () => {
  it('resume() не заканчивается (нет жеста): play() идёт дальше через ~1 с + длину реплики', async () => {
    FakeCtx.resumes = 'never';
    const a = new AudioEngine();
    a.unlock(); // вне жеста: контекст создан, но не запущен
    const r = await timePlay(a);
    expect(r.ok).toBe(true);
    expect(r.ms).toBeGreaterThanOrEqual(RESUME_MS);
    expect(r.ms).toBeLessThan(RESUME_MS + 300 + 200);
  });

  it('onended не пришёл: сегмент заканчивается не позже длины буфера + 0,5 с', async () => {
    FakeCtx.resumes = 'ok';
    FakeCtx.ends = 'never';
    const a = new AudioEngine();
    a.unlock();
    const r = await timePlay(a);
    expect(r.ok).toBe(true);
    expect(r.ms).toBeLessThanOrEqual(300 + TAIL_MS + 100);
  });

  it('обычный случай: звук играет до onended', async () => {
    FakeCtx.resumes = 'ok';
    FakeCtx.ends = 'ok';
    const a = new AudioEngine();
    a.unlock();
    const r = await timePlay(a);
    expect(r.ok).toBe(true);
    expect(r.ms).toBeLessThan(300 + TAIL_MS);
  });

  it('stop() во время звука сразу отпускает play()', async () => {
    FakeCtx.resumes = 'ok';
    FakeCtx.ends = 'never';
    const a = new AudioEngine();
    a.unlock();
    let done: boolean | null = null;
    void a.play([seg]).then((v) => (done = v));
    await vi.advanceTimersByTimeAsync(100);
    a.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
  });

  it('звук включается на pointerup / touchend / click, а не на pointerdown', () => {
    FakeCtx.resumes = 'ok';
    const a = new AudioEngine();
    const t = new EventTarget();
    a.listenForGestures(t);
    t.dispatchEvent(new Event('pointerdown'));
    expect(a.unlocked).toBe(false);
    t.dispatchEvent(new Event('pointerup'));
    expect(a.unlocked).toBe(true);
  });

  it('беззвучный режим iPhone: тип сессии и тихий audio включаются ДО создания и resume AudioContext', () => {
    const log: string[] = [];
    FakeCtx.log = log;
    FakeCtx.resumes = 'ok';
    const listeners: Record<string, () => void> = {};
    const doc = { hidden: false, addEventListener: (t: string, f: () => void) => (listeners[t] = f) };
    class FakeAudio {
      paused = true;
      loop = false;
      preload = '';
      src = '';
      setAttribute() {}
      play() {
        log.push(`audio.play loop=${this.loop}`);
        this.paused = false;
        return Promise.resolve();
      }
      pause() {
        log.push('audio.pause');
        this.paused = true;
      }
    }
    let type = 'auto';
    Object.defineProperty(navigator, 'audioSession', {
      configurable: true,
      value: {
        get type() {
          return type;
        },
        set type(v: string) {
          log.push(`session=${v}`);
          type = v;
        },
      },
    });
    const g = globalThis as unknown as Record<string, unknown>;
    g.Audio = FakeAudio;
    g.document = doc;
    const a = new AudioEngine();
    a.listenForGestures(new EventTarget());
    a.unlock();
    expect(log).toEqual(['session=playback', 'audio.play loop=true', 'ctx', 'resume']);
    // ушли с экрана — тихий audio на паузу; следующий жест запускает снова
    doc.hidden = true;
    listeners.visibilitychange();
    doc.hidden = false;
    a.unlock();
    expect(log.slice(4)).toEqual(['audio.pause', 'audio.play loop=true']);
  });

  it('iPhone: running, но часы ещё стоят — звук стартует, только когда часы пошли (начало «Hello» не теряется)', async () => {
    FakeCtx.resumes = 'ok';
    FakeCtx.ends = 'ok';
    FakeCtx.frozenMs = 200;
    const a = new AudioEngine();
    a.unlock();
    const t0 = Date.now();
    const r = await timePlay(a);
    expect(r.ok).toBe(true);
    expect(FakeCtx.startedAt - t0).toBeGreaterThanOrEqual(200);
    expect(FakeCtx.startedAt - t0).toBeLessThan(200 + 50);
    // часы так и не пошли — не висим: через TICK_MS звук всё равно запускается
    FakeCtx.frozenMs = 1e9;
    const b = new AudioEngine();
    b.unlock();
    const t1 = Date.now();
    const r2 = await timePlay(b);
    expect(r2.ok).toBe(true);
    expect(FakeCtx.startedAt - t1).toBeGreaterThanOrEqual(TICK_MS);
  });
});

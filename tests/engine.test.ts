// AudioEngine не должен висеть, если iOS не дала запустить звук (стартовый экран зависал на play).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine, RESUME_MS, TAIL_MS } from '../src/audio/engine.ts';

/** Поддельный AudioContext: resume и onended ведут себя так, как скажет тест. */
class FakeCtx {
  static resumes: 'never' | 'ok' = 'never';
  static ends: 'never' | 'ok' = 'ok';
  static log: string[] | null = null;
  constructor() {
    FakeCtx.log?.push('ctx');
  }
  state: 'suspended' | 'running' = 'suspended';
  currentTime = 0;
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
        if (FakeCtx.ends === 'ok') setTimeout(() => src.onended?.(), 300);
      },
      stop() {},
    };
    return src;
  }
  resume() {
    FakeCtx.log?.push('resume');
    if (FakeCtx.resumes === 'never') return new Promise<void>(() => {});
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
});

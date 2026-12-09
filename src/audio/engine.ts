// Звук через Web Audio: mp3/m4a → AudioBuffer → Analyser → динамики.
// Анализатор даёт громкость голоса в полосе 250–3000 Гц — по ней открывается рот Mo.
// iOS Safari запускает AudioContext только внутри жеста, и pointerdown касанием жестом НЕ считается
// (только pointerup / touchend / click). Поэтому listenForGestures() включает звук на этих событиях,
// а play() никогда не висит: resume ждёт не дольше 1 с, сегмент — не дольше своей длины + 0,5 с.

export interface Segment {
  /** URL файла или null, если озвучки ещё нет (тогда пауза по длине текста). */
  url: string | null;
  text: string;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private bins: Uint8Array<ArrayBuffer> | null = null;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private current: AudioBufferSourceNode | null = null;
  private token = 0;
  private lo = 0;
  private hi = 0;
  /** Что звучит сейчас и когда началось (время AudioContext) — для дорожки рта. */
  private playing: { url: string; at: number } | null = null;
  speaking = false;
  /** Досрочно закончить текущий сегмент (stop): ожидание в play() не остаётся висеть. */
  private cut: (() => void) | null = null;

  constructor() {
    if (typeof navigator !== 'undefined') playbackSession();
  }

  /** Включать звук на каждом жесте, который iOS принимает (pointerup / touchend / click / keydown). Вызвать один раз. */
  listenForGestures(target: EventTarget = document): void {
    const fn = () => this.unlock();
    for (const t of GESTURES) target.addEventListener(t, fn, { capture: true, passive: true });
  }

  /** Создать и запустить AudioContext. Сработает только внутри жеста; вне жеста контекст создаётся и ждёт. */
  unlock(): void {
    playbackSession();
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.35;
      this.analyser.connect(this.ctx.destination);
      this.bins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      const hz = this.ctx.sampleRate / this.analyser.fftSize;
      this.lo = Math.max(1, Math.floor(250 / hz));
      this.hi = Math.min(this.analyser.frequencyBinCount - 1, Math.ceil(3000 / hz));
    }
    if (this.ctx.state !== 'running') {
      // «пустой» звук и resume — внутри жеста iOS разрешает дальнейшее воспроизведение
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = this.ctx.createBuffer(1, 1, 22050);
        src.connect(this.ctx.destination);
        src.start(0);
      } catch {
        /* контекст закрыт */
      }
      void this.ctx.resume().catch(() => {});
    }
  }

  get unlocked(): boolean {
    return !!this.ctx;
  }

  load(url: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(url);
    if (!p) {
      p = fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((data) => this.decode(data))
        .catch((e) => {
          console.warn('[audio] не загрузился', url, e);
          this.buffers.delete(url);
          return null;
        });
      this.buffers.set(url, p);
    }
    return p;
  }

  private decode(data: ArrayBuffer): Promise<AudioBuffer> {
    if (!this.ctx) {
      // до unlock() декодируем во временном оффлайн-контексте
      const off = new OfflineAudioContext(1, 1, 44100);
      return off.decodeAudioData(data);
    }
    return this.ctx.decodeAudioData(data);
  }

  preload(urls: (string | null)[]): void {
    for (const u of urls) if (u) void this.load(u);
  }

  stop(): void {
    this.token++;
    const cut = this.cut;
    this.cut = null;
    cut?.();
    if (this.current) {
      try {
        this.current.onended = null;
        this.current.stop();
      } catch {
        /* уже остановлен */
      }
    }
    this.current = null;
    this.playing = null;
    this.speaking = false;
  }

  /** Какой файл звучит и сколько секунд от его начала слышно (с поправкой на задержку вывода). */
  clock(): { url: string; t: number } | null {
    if (!this.playing || !this.ctx) return null;
    const lat = (this.ctx as AudioContext & { outputLatency?: number }).outputLatency || this.ctx.baseLatency || 0;
    return { url: this.playing.url, t: this.ctx.currentTime - this.playing.at - lat };
  }

  /**
   * Проиграть сегменты подряд. onSegment(i) — перед i-м сегментом (для подсветки).
   * Возвращает false, если прервано новым play()/stop().
   */
  async play(segs: Segment[], onSegment?: (i: number) => void): Promise<boolean> {
    this.stop();
    const my = this.token;
    const bufs = await Promise.all(segs.map((s) => (s.url ? within(this.load(s.url), LOAD_MS, null) : Promise.resolve(null))));
    if (my !== this.token) return false;
    for (let i = 0; i < segs.length; i++) {
      if (my !== this.token) return false;
      onSegment?.(i);
      const buf = bufs[i];
      if (buf && this.ctx && this.analyser) {
        // вне жеста iOS не даёт запустить контекст, и resume() может не закончиться никогда
        if (this.ctx.state !== 'running') await within(this.ctx.resume().then(() => true), RESUME_MS, false);
        if (my !== this.token) return false;
        if (this.ctx.state !== 'running') {
          // звук не включился — не висим: пауза длиной с реплику, дальше по сценарию
          await wait(Math.min(buf.duration * 1000, 3000));
          continue;
        }
        await new Promise<void>((resolve) => {
          const src = this.ctx!.createBufferSource();
          let timer = 0;
          const finish = () => {
            clearTimeout(timer);
            if (this.cut === finish) this.cut = null;
            resolve();
          };
          src.buffer = buf;
          src.connect(this.analyser!);
          src.onended = finish;
          // onended может не прийти (контекст прервали): не дольше длины буфера + 0,5 с
          timer = window.setTimeout(() => {
            try {
              src.stop();
            } catch {
              /* уже остановлен */
            }
            finish();
          }, buf.duration * 1000 + TAIL_MS);
          this.cut = finish;
          this.current = src;
          this.speaking = true;
          const at = this.ctx!.currentTime;
          src.start(at);
          this.playing = { url: segs[i].url!, at };
        });
        this.speaking = false;
        if (my === this.token) this.playing = null;
        if (my !== this.token) return false;
        if (i < segs.length - 1) await wait(90);
      } else {
        // озвучки нет — держим паузу по длине текста, чтобы подпись успели увидеть
        await wait(Math.min(2600, 450 + 55 * segs[i].text.length));
      }
    }
    return my === this.token;
  }

  /** Громкость голоса 0..1 в полосе 250–3000 Гц. */
  level(): number {
    if (!this.analyser || !this.bins || !this.speaking) return 0;
    this.analyser.getByteFrequencyData(this.bins);
    let sum = 0;
    for (let i = this.lo; i <= this.hi; i++) sum += this.bins[i];
    const avg = sum / (this.hi - this.lo + 1);
    return Math.max(0, Math.min(1, (avg - 90) / 100));
  }
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Обещание или value по истечении ms — что раньше. */
function within<T>(p: Promise<T>, ms: number, value: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const t = setTimeout(() => resolve(value), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      () => (clearTimeout(t), resolve(value)),
    );
  });
}

/** События, которые iOS Safari считает жестом для запуска звука. */
const GESTURES = ['pointerup', 'touchend', 'click', 'keydown'] as const;
export const RESUME_MS = 1000;
export const TAIL_MS = 500;
const LOAD_MS = 6000;

/**
 * Звук как у плеера, а не «рингтона»: Web Audio на iPhone иначе молчит при выключенном звонке.
 * navigator.audioSession — Safari 16.4+; где его нет, ничего не делаем.
 */
function playbackSession(): void {
  const s = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (!s || s.type === 'playback') return;
  try {
    s.type = 'playback';
  } catch {
    /* не поддерживается */
  }
}

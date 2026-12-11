// Запись короткого ответа ребёнка с микрофона (тикет 08). Два способа, проба показывает, какой работает на iPhone:
//   pcm   — Web Audio: сырой звук → 16 кГц, 16 бит, моно (у ElevenLabs для него быстрый режим pcm_s16le_16);
//   media — MediaRecorder: audio/mp4 (AAC) в Safari, audio/webm (Opus) в Chrome.
// iOS: приложение держит аудиосессию в режиме плеера ('playback'), а для микрофона нужен 'play-and-record'.
// На время записи переключаем, после — возвращаем 'playback' (иначе звук Мо пойдёт в разговорный динамик и тише).

export type RecMode = 'pcm' | 'media';

export interface Recording {
  blob: Blob;
  /** Content-Type для /api/stt. */
  type: string;
  mode: RecMode;
  /** Сколько длилась запись, мс. */
  ms: number;
  /** Пиковая громкость 0…1 (0 — тишина, микрофон молчал). */
  peak: number;
  sampleRate: number;
}

export const PCM_TYPE = 'audio/x-pcm-s16le-16k';
const MEDIA_TYPES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];

type Session = { type: string };
const session = (): Session | undefined => (navigator as Navigator & { audioSession?: Session }).audioSession;

export function setSession(type: 'playback' | 'play-and-record'): void {
  const s = session();
  if (!s || s.type === type) return;
  try {
    s.type = type;
  } catch {
    /* не поддерживается */
  }
}

/** Что умеет браузер: микрофон, MediaRecorder и его формат, тип аудиосессии. */
export function recorderSupport() {
  const gum = !!navigator.mediaDevices?.getUserMedia;
  const MR = (globalThis as { MediaRecorder?: typeof MediaRecorder }).MediaRecorder;
  const media = MR?.isTypeSupported ? (MEDIA_TYPES.find((t) => MR.isTypeSupported(t)) ?? null) : MR ? '' : null;
  return { gum, media, session: session()?.type ?? null };
}

/** Записать ms миллисекунд. Вызывать прямо из обработчика нажатия (AudioContext создаётся в жесте). */
export async function record(ms: number, mode: RecMode, onLevel?: (v: number) => void): Promise<Recording> {
  // всё, что требует жеста iOS, — синхронно до первого await
  setSession('play-and-record');
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  void ctx.resume().catch(() => {});
  let stream: MediaStream | null = null;
  let raf = 0;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    if (ctx.state !== 'running') await ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    src.connect(analyser);
    let peak = 0;
    const buf = new Float32Array(analyser.fftSize);
    const meter = () => {
      analyser.getFloatTimeDomainData(buf);
      let m = 0;
      for (const v of buf) m = Math.max(m, Math.abs(v));
      peak = Math.max(peak, m);
      onLevel?.(m);
      raf = requestAnimationFrame(meter);
    };
    meter();
    const started = performance.now();

    if (mode === 'pcm') {
      // ScriptProcessor есть во всех Safari; выход в тишину, но подключён — иначе Safari не вызывает обработчик
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      const chunks: Float32Array[] = [];
      proc.onaudioprocess = (e) => {
        chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
        e.outputBuffer.getChannelData(0).fill(0);
      };
      src.connect(proc);
      proc.connect(ctx.destination);
      await new Promise((r) => setTimeout(r, ms));
      proc.disconnect();
      src.disconnect();
      const pcm = toPcm16k(chunks, ctx.sampleRate);
      return { blob: new Blob([pcm.buffer as ArrayBuffer], { type: PCM_TYPE }), type: PCM_TYPE, mode, ms: performance.now() - started, peak, sampleRate: ctx.sampleRate };
    }

    const wanted = recorderSupport().media;
    const rec = new MediaRecorder(stream, wanted ? { mimeType: wanted } : undefined);
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) parts.push(e.data);
    };
    const stopped = new Promise<void>((r) => (rec.onstop = () => r()));
    rec.start();
    await new Promise((r) => setTimeout(r, ms));
    rec.stop();
    await stopped;
    const type = (rec.mimeType || wanted || parts[0]?.type || 'audio/mp4').split(';')[0];
    return { blob: new Blob(parts, { type }), type, mode, ms: performance.now() - started, peak, sampleRate: ctx.sampleRate };
  } finally {
    cancelAnimationFrame(raf);
    stream?.getTracks().forEach((t) => t.stop());
    void ctx.close().catch(() => {});
    setSession('playback');
  }
}

/** Склеить куски, понизить частоту до 16 кГц (среднее по окну — заодно фильтр) и перевести в 16 бит LE. */
export function toPcm16k(chunks: Float32Array[], rate: number): Int16Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const all = new Float32Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  const ratio = rate / 16000;
  const n = Math.floor(total / ratio);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * ratio);
    const b = Math.max(a + 1, Math.floor((i + 1) * ratio));
    let s = 0;
    for (let k = a; k < b && k < total; k++) s += all[k];
    const v = Math.max(-1, Math.min(1, s / (b - a)));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return out;
}

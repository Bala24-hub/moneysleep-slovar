// Проверка речи ребёнка (тикет 08): короткая запись ответа → ElevenLabs Speech to Text → текст.
// Ничего не хранит и ничего не пишет в логи: ни звук, ни текст. Расшифровку у ElevenLabs удаляем сразу после ответа
// (режим «без хранения» у них только для enterprise). Ключ — только переменная окружения Vercel ELEVENLABS_API_KEY,
// в клиентскую сборку он не попадает. Файл самостоятельный (без импортов из src/): его собирает Vercel отдельно.
//
// Запрос: POST /api/stt?k=<набор подсказок>&kt=0|1, тело — сама запись, Content-Type — её формат:
//   audio/mp4, audio/webm, audio/ogg, audio/wav (MediaRecorder и т. п.) или audio/x-pcm-s16le-16k
//   (сырой PCM 16 бит, 16 кГц, моно — у ElevenLabs для него отдельный быстрый режим file_format=pcm_s16le_16).
// Ответ: { text, ms: { stt, del }, deleted, keyterms, lang } или { error } с кодом 4xx/5xx.

const UPSTREAM = 'https://api.elevenlabs.io/v1/speech-to-text';
/** Модель и поля сверены с OpenAPI ElevenLabs 11.12.2026: scribe_v2, scribe_v2_medical, scribe_v3. */
export const MODEL = 'scribe_v3';
export const LANGUAGE = 'en';
/** До 6 с записи с запасом: PCM 16 кГц 6 с = 192 КБ, m4a/webm — десятки КБ. */
export const MAX_BYTES = 400_000;
/** Меньше — это не запись (у ElevenLabs минимум 100 мс; PCM 100 мс = 3,2 КБ). */
export const MIN_BYTES = 1_000;
/** Сколько проверок в сутки (UTC) с одного устройства, с одного адреса и на один экземпляр функции. */
export const LIMITS = { device: 60, ip: 300, instance: 3000 };
const STT_TIMEOUT_MS = 10_000;
const DELETE_TIMEOUT_MS = 1_500;

/** Подсказки сервису (keyterms) — только из этого списка, клиент присылает лишь имя набора. */
export const KEYTERMS: Record<string, string[]> = {
  beaver: ['beaver', 'the beaver'],
  cap: ['cap', 'a cap'],
  friend: ['friend', 'best friend'],
};

const FORMATS: Record<string, { name: string; pcm?: true }> = {
  'audio/mp4': { name: 'answer.m4a' },
  'audio/x-m4a': { name: 'answer.m4a' },
  'audio/aac': { name: 'answer.aac' },
  'audio/webm': { name: 'answer.webm' },
  'audio/ogg': { name: 'answer.ogg' },
  'audio/wav': { name: 'answer.wav' },
  'audio/x-pcm-s16le-16k': { name: 'answer.pcm', pcm: true },
};

export interface Deps {
  fetch?: typeof fetch;
  env?: Record<string, string | undefined>;
  now?: () => number;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });

/** Запрос со своего сайта: Origin совпадает с адресом, на который пришёл запрос. */
function sameSite(req: Request): boolean {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return false;
  const origin = req.headers.get('origin');
  if (!origin) return false;
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? new URL(req.url).host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Тело целиком, но не больше max байт (иначе null — дальше не читаем). */
async function readLimited(req: Request, max: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

export function createHandler(deps: Deps = {}) {
  const doFetch = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const env = deps.env ?? process.env;
  const now = deps.now ?? Date.now;
  // счётчики живут только в памяти экземпляра и обнуляются каждые сутки; ничего не пишется на диск
  let day = '';
  const counts = new Map<string, number>();
  const take = (key: string, max: number) => {
    const n = counts.get(key) ?? 0;
    if (n >= max) return false;
    counts.set(key, n + 1);
    return true;
  };

  return async function handle(req: Request): Promise<Response> {
    if (req.method !== 'POST') return json(405, { error: 'method' });
    if (!sameSite(req)) return json(403, { error: 'origin' });

    const type = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const format = FORMATS[type];
    if (!format) return json(415, { error: 'format' });
    const declared = Number(req.headers.get('content-length') ?? '0');
    if (declared > MAX_BYTES) return json(413, { error: 'size' });

    const today = new Date(now()).toISOString().slice(0, 10);
    if (today !== day) {
      day = today;
      counts.clear();
    }
    const device = req.headers.get('x-ms-device') ?? '';
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
    const deviceKey = /^[A-Za-z0-9-]{8,64}$/.test(device) ? `d:${device}` : `a:${ip}`;
    if ((counts.get(deviceKey) ?? 0) >= LIMITS.device || (ip && (counts.get(`i:${ip}`) ?? 0) >= LIMITS.ip) || (counts.get('all') ?? 0) >= LIMITS.instance)
      return json(429, { error: 'limit' });

    const key = env.ELEVENLABS_API_KEY;
    if (!key) return json(503, { error: 'nokey' });

    const audio = await readLimited(req, MAX_BYTES);
    if (!audio) return json(413, { error: 'size' });
    if (audio.byteLength < MIN_BYTES) return json(400, { error: 'empty' });

    take(deviceKey, LIMITS.device);
    if (ip) take(`i:${ip}`, LIMITS.ip);
    take('all', LIMITS.instance);

    const url = new URL(req.url);
    const terms = url.searchParams.get('kt') === '0' ? undefined : KEYTERMS[url.searchParams.get('k') ?? ''];
    const send = (withTerms: boolean) => {
      const form = new FormData();
      form.append('model_id', MODEL);
      form.append('language_code', LANGUAGE);
      form.append('tag_audio_events', 'false');
      form.append('timestamps_granularity', 'none');
      if (format.pcm) form.append('file_format', 'pcm_s16le_16');
      if (withTerms && terms) for (const t of terms) form.append('keyterms', t);
      form.append('file', new Blob([audio as BlobPart], { type }), format.name);
      return doFetch(UPSTREAM, { method: 'POST', headers: { 'xi-api-key': key }, body: form, signal: AbortSignal.timeout(STT_TIMEOUT_MS) });
    };

    const t0 = now();
    let keyterms: 'on' | 'off' | 'rejected' = terms ? 'on' : 'off';
    let res: Response;
    try {
      res = await send(!!terms);
      // подсказки не приняли (422) — один раз без них, чтобы ребёнок всё равно получил ответ
      if (res.status === 422 && terms) {
        keyterms = 'rejected';
        res = await send(false);
      }
    } catch (e) {
      return json((e as Error)?.name === 'TimeoutError' ? 504 : 502, { error: 'upstream' });
    }
    const stt = now() - t0;
    if (!res.ok) return json(502, { error: 'upstream', status: res.status });

    let data: { text?: unknown; language_code?: unknown; transcription_id?: unknown };
    try {
      data = (await res.json()) as typeof data;
    } catch {
      return json(502, { error: 'upstream' });
    }
    const text = typeof data.text === 'string' ? data.text : '';

    // расшифровку у ElevenLabs удаляем сразу; не вышло за 1,5 с — ответ всё равно отдаём
    let deleted = false;
    const t1 = now();
    if (typeof data.transcription_id === 'string' && data.transcription_id) {
      try {
        const del = await doFetch(`${UPSTREAM}/transcripts/${encodeURIComponent(data.transcription_id)}`, {
          method: 'DELETE',
          headers: { 'xi-api-key': key },
          signal: AbortSignal.timeout(DELETE_TIMEOUT_MS),
        });
        deleted = del.ok;
      } catch {
        deleted = false;
      }
    }
    const delMs = now() - t1;

    return json(200, {
      text,
      lang: typeof data.language_code === 'string' ? data.language_code : null,
      keyterms,
      deleted,
      ms: { stt, del: delMs },
    });
  };
}

const handler = createHandler();

/** Vercel Functions (Node.js, веб-сигнатура): POST /api/stt. */
export function POST(req: Request): Promise<Response> {
  return handler(req);
}

export function GET(): Response {
  return json(405, { error: 'method' });
}

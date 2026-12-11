// Отправка записи в нашу функцию /api/stt (тикет 08). Ключа ElevenLabs здесь нет и быть не может: он только
// в переменной окружения Vercel. Устройство отмечается случайным id (только для дневного лимита на сервере,
// в памяти функции; нигде не хранится и не связан с ребёнком).

export interface SttReply {
  ok: boolean;
  text: string;
  /** Код ошибки функции: origin, format, size, empty, limit, nokey, upstream, network. */
  error?: string;
  status: number;
  /** Сколько заняла проверка целиком (отправка + сервис + ответ), мс. */
  totalMs: number;
  /** Сервис распознавания и удаление расшифровки у ElevenLabs, мс. */
  sttMs?: number;
  delMs?: number;
  deleted?: boolean;
  keyterms?: 'on' | 'off' | 'rejected';
}

const DEVICE_KEY = 'ms-stt-device';

function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

export async function recognize(blob: Blob, type: string, opts: { terms?: string; keyterms?: boolean; timeoutMs?: number } = {}): Promise<SttReply> {
  const q = new URLSearchParams();
  if (opts.terms) q.set('k', opts.terms);
  if (opts.keyterms === false) q.set('kt', '0');
  const t0 = performance.now();
  try {
    const res = await fetch(`/api/stt?${q}`, {
      method: 'POST',
      headers: { 'Content-Type': type, 'X-Ms-Device': deviceId() },
      body: blob,
      cache: 'no-store',
      signal: AbortSignal.timeout?.(opts.timeoutMs ?? 12_000),
    });
    const totalMs = performance.now() - t0;
    const data = (await res.json().catch(() => ({}))) as {
      text?: string;
      error?: string;
      ms?: { stt?: number; del?: number };
      deleted?: boolean;
      keyterms?: SttReply['keyterms'];
    };
    return {
      ok: res.ok,
      text: data.text ?? '',
      error: res.ok ? undefined : (data.error ?? String(res.status)),
      status: res.status,
      totalMs,
      sttMs: data.ms?.stt,
      delMs: data.ms?.del,
      deleted: data.deleted,
      keyterms: data.keyterms,
    };
  } catch {
    return { ok: false, text: '', error: 'network', status: 0, totalMs: performance.now() - t0 };
  }
}

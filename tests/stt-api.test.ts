import { describe, expect, it, vi } from 'vitest';
import { createHandler, LIMITS, MAX_BYTES, MODEL } from '../api/stt.ts';

const SITE = 'https://moneysleep-slovar.vercel.app';
const audio = (n = 5000) => new Uint8Array(n).fill(7);

function req(opts: { method?: string; origin?: string | null; type?: string; body?: Uint8Array; q?: string; device?: string; ip?: string; site?: string } = {}) {
  const headers = new Headers({ host: 'moneysleep-slovar.vercel.app' });
  if (opts.origin !== null) headers.set('origin', opts.origin ?? SITE);
  headers.set('content-type', opts.type ?? 'audio/mp4');
  if (opts.device) headers.set('x-ms-device', opts.device);
  if (opts.ip) headers.set('x-forwarded-for', opts.ip);
  if (opts.site) headers.set('sec-fetch-site', opts.site);
  const method = opts.method ?? 'POST';
  return new Request(`${SITE}/api/stt${opts.q ?? '?k=beaver'}`, { method, headers, body: method === 'POST' ? ((opts.body ?? audio()) as BodyInit) : undefined });
}

function upstream(text = 'The beaver.', status = 200) {
  return vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    if (init?.method === 'DELETE') return new Response('{}', { status: 200 });
    return new Response(JSON.stringify({ text, language_code: 'eng', language_probability: 0.99, words: [], transcription_id: 'tr_1' }), { status });
  });
}

describe('/api/stt (тикет 08)', () => {
  it('отправляет запись в ElevenLabs и возвращает только текст', async () => {
    const f = upstream();
    const h = createHandler({ fetch: f as typeof fetch, env: { ELEVENLABS_API_KEY: 'k' } });
    const res = await h(req());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body).toMatchObject({ text: 'The beaver.', keyterms: 'on', deleted: true });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://api.elevenlabs.io/v1/speech-to-text');
    expect((init!.headers as Record<string, string>)['xi-api-key']).toBe('k');
    const form = init!.body as FormData;
    expect(form.get('model_id')).toBe(MODEL);
    expect(form.get('language_code')).toBe('en');
    expect(form.get('tag_audio_events')).toBe('false');
    expect(form.getAll('keyterms')).toEqual(['beaver', 'the beaver']);
    expect((form.get('file') as File).size).toBe(5000);
    expect(form.get('file_format')).toBeNull();
    // расшифровку сразу удалили
    expect(f.mock.calls[1][0]).toBe('https://api.elevenlabs.io/v1/speech-to-text/transcripts/tr_1');
    expect(f.mock.calls[1][1]!.method).toBe('DELETE');
  });

  it('сырой PCM 16 кГц — быстрый режим pcm_s16le_16; без подсказок по kt=0', async () => {
    const f = upstream();
    const h = createHandler({ fetch: f as typeof fetch, env: { ELEVENLABS_API_KEY: 'k' } });
    await h(req({ type: 'audio/x-pcm-s16le-16k', q: '?k=cap&kt=0' }));
    const form = f.mock.calls[0][1]!.body as FormData;
    expect(form.get('file_format')).toBe('pcm_s16le_16');
    expect(form.getAll('keyterms')).toEqual([]);
  });

  it('подсказки не приняли (422) — повтор без них', async () => {
    let n = 0;
    const f = vi.fn(async (_u: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'DELETE') return new Response('{}');
      return ++n === 1 ? new Response('{}', { status: 422 }) : new Response(JSON.stringify({ text: 'a cap' }));
    });
    const h = createHandler({ fetch: f as typeof fetch, env: { ELEVENLABS_API_KEY: 'k' } });
    const body = await (await h(req({ q: '?k=cap' }))).json();
    expect(body).toMatchObject({ text: 'a cap', keyterms: 'rejected' });
    expect((f.mock.calls[1][1]!.body as FormData).getAll('keyterms')).toEqual([]);
  });

  it('только со своего сайта', async () => {
    const h = createHandler({ fetch: upstream() as typeof fetch, env: { ELEVENLABS_API_KEY: 'k' } });
    expect((await h(req({ origin: 'https://evil.example' }))).status).toBe(403);
    expect((await h(req({ origin: null }))).status).toBe(403);
    expect((await h(req({ site: 'cross-site' }))).status).toBe(403);
    expect((await h(req({ method: 'GET' }))).status).toBe(405);
  });

  it('формат, размер, пустая запись, нет ключа', async () => {
    const f = upstream();
    const h = createHandler({ fetch: f as typeof fetch, env: { ELEVENLABS_API_KEY: 'k' } });
    expect((await h(req({ type: 'text/plain' }))).status).toBe(415);
    expect((await h(req({ body: audio(MAX_BYTES + 1) }))).status).toBe(413);
    expect((await h(req({ body: audio(10) }))).status).toBe(400);
    const nokey = createHandler({ fetch: f as typeof fetch, env: {} });
    expect(await (await nokey(req())).json()).toEqual({ error: 'nokey' });
    expect(f).not.toHaveBeenCalled();
  });

  it('лимит в день с одного устройства, на следующий день снова можно', async () => {
    let now = Date.parse('2026-12-11T10:00:00Z');
    const h = createHandler({ fetch: upstream() as typeof fetch, env: { ELEVENLABS_API_KEY: 'k' }, now: () => now });
    const device = 'dev-12345678';
    for (let i = 0; i < LIMITS.device; i++) expect((await h(req({ device, ip: `10.0.0.${i % 200}` }))).status).toBe(200);
    expect((await h(req({ device, ip: '10.0.1.1' }))).status).toBe(429);
    expect((await h(req({ device: 'other-device-1', ip: '10.0.1.1' }))).status).toBe(200);
    now += 24 * 3600_000;
    expect((await h(req({ device, ip: '10.0.1.1' }))).status).toBe(200);
  });

  it('ничего не пишет в логи', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const h = createHandler({ fetch: upstream() as typeof fetch, env: { ELEVENLABS_API_KEY: 'k' } });
    await h(req());
    await h(req({ origin: 'https://evil.example' }));
    const broken = createHandler({ fetch: (async () => { throw new Error('down'); }) as typeof fetch, env: { ELEVENLABS_API_KEY: 'k' } });
    expect((await broken(req())).status).toBe(502);
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    spies.forEach((s) => s.mockRestore());
  });
});

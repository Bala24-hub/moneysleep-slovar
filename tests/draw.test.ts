import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error — скрипт на JS без типов
import { checkTicket, costOf, inspect, scrub } from '../scripts/draw.mjs';
import config from '../art/config.json';

const dir = mkdtempSync(join(tmpdir(), 'draw-'));
/** Тестовый PNG: color — «clear» (прозрачный), «haze<a>» (вся картинка с альфой a из 255) или цвет без прозрачности. */
const png = (name: string, size: string, color: string) => {
  const f = join(dir, name);
  const haze = color.match(/^haze(\d+)$/);
  const aa = color === 'clear' ? 0 : haze ? Number(haze[1]) / 255 : null;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${aa !== null ? 'black' : color}:s=${size}`, '-vf', `format=rgba${aa !== null ? `,colorchannelmixer=aa=${aa}` : ''}`, '-frames:v', '1', f]);
  return f;
};

describe('станок картинок (scripts/draw.mjs)', () => {
  it('потолок 15 $ и лучшая модель с образцами и прозрачным фоном', () => {
    expect(config.capUsd).toBe(15);
    expect(config.model).toBe('gpt-image-2.6-sunburst');
    expect(config.quality).toBe('high');
  });
  it('стоимость — по usage из ответа: текст 5 $, картинки на входе 8 $, на выходе 30 $ за 1 млн токенов', () => {
    const c = costOf({ usage: { input_tokens: 1600, input_tokens_details: { text_tokens: 100, image_tokens: 1500 }, output_tokens: 1756 } }, '1024x1024');
    expect(c.usd).toBeCloseTo((100 * 5 + 1500 * 8 + 1756 * 30) / 1e6, 4);
    expect(costOf({}, '1024x1536').usd).toBe(config.estimatePerImageUsd['1024x1536']);
  });
  it('кромка: дымка до 8 из 255 — не брак, выше — брак (Доп-12)', () => {
    const t = { size: '64x64', background: 'transparent' };
    expect(inspect(png('haze2.png', '64x64', 'haze2'), t).ok).toBe(true);
    expect(inspect(png('haze8.png', '64x64', 'haze8'), t).ok).toBe(true);
    const h = inspect(png('haze20.png', '64x64', 'haze20'), t);
    expect(h.ok).toBe(false);
    expect(h.why).toContain('кромке');
  });
  it('проверка: размер и прозрачная кромка; непрозрачный фон или чужой размер — брак', () => {
    const t = { size: '64x64', background: 'transparent' };
    expect(inspect(png('clear.png', '64x64', 'clear'), t).ok).toBe(true);
    const solid = inspect(png('solid.png', '64x64', 'white'), t);
    expect(solid.ok).toBe(false);
    expect(solid.why).toContain('фон не прозрачный');
    expect(inspect(png('big.png', '32x48', 'clear'), t).why).toContain('размер');
    expect(inspect(png('op.png', '64x64', 'white'), { size: '64x64', background: 'opaque' }).ok).toBe(true);
  });
  it('задание с Мо: нужны наши позы в refs, строка про нашего Мо добавляется сама', () => {
    const base = { file: 'x.json', id: 'x', size: '1024x1024', background: 'transparent', prompt: 'Mo waves hello.' };
    expect(checkTicket({ ...base, refs: [] }).errs.join()).toContain('наш Мо в refs');
    const ok = checkTicket({ ...base, refs: ['assets/myhome/mo_stand.webp'] });
    expect(ok.errs).toEqual([]);
    expect(ok.prompt).toContain('yellow letter M');
    expect(ok.prompt).toContain('red pompom');
    expect(ok.prompt).toContain('always wearing the hat');
    // своей строки про Мо в задании нет: общая строка дописывается всегда
    expect(checkTicket({ ...base, refs: ['assets/myhome/mo_stand.webp'], moRule: 'x' }).prompt).toContain('always wearing the hat');
  });
  it('ключ в тексте ошибки маскируется', () => {
    expect(scrub('Incorrect API key provided: sk-proj-abc123****wxyz.')).not.toMatch(/abc123|wxyz/);
  });
  it('пробные задания на месте и проходят проверку', () => {
    for (const id of ['test-01-beaver', 'test-02-berries']) {
      const t = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'art/tickets', `${id}.json`), 'utf8'));
      expect(checkTicket({ ...t, file: `${id}.json` }).errs).toEqual([]);
    }
  });
});

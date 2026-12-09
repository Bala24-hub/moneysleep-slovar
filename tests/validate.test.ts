import { describe, expect, it } from 'vitest';
import { validateLang } from '../scripts/validate-packs.ts';

describe('валидатор пакетов', () => {
  it('en-US: все тексты и вся озвучка есть (голос Мо, 08.12.2026)', () => {
    const r = validateLang('en-US');
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it('пустой de-DE: нет ни текстов, ни аудио', () => {
    const r = validateLang('de-DE');
    expect(r.complete).toBe(0);
    expect(r.errors.some((e) => e.what === 'text' && e.id === 'kitchen.cup')).toBe(true);
    expect(r.errors.some((e) => e.what === 'audio' && e.id === 'mo.try_again')).toBe(true);
  });

  it('неизвестный язык — ошибка «нет пакета»', () => {
    expect(validateLang('xx-XX').errors[0].what).toBe('pack');
  });
});

describe('es-419 по таблице Герхарда (кухня; действия, матрица и ванная — позже)', () => {
  it('слова, формы и вопросы есть, артикли слова (el/la) и формы (un/una) верные', () => {
    const r = validateLang('es-419');
    // испанские фразы-действия и новые реплики Mo Герхард пришлёт отдельно
    const pending = (id: string) =>
      id.startsWith('action.') || id.startsWith('matrix.') || id.includes('bathroom.') || id === 'mo.whats_next' || id === 'mo.now_you_tell_mo' ||
      // испанский на запуск отложен (Герхард, 09.12.2026): нового приветствия в es-419 нет
      id === 'mo.hello';
    expect(r.errors.filter((e) => e.what !== 'audio' && !pending(e.id))).toEqual([]);
    expect(r.errors.filter((e) => e.what === 'text').map((e) => e.id)).toContain('action.kitchen.open_fridge');
  });
});

describe('структура комнат', () => {
  it('действия, состояния, пары и цепочка кухни согласованы', async () => {
    const { validateRooms } = await import('../scripts/validate-packs.ts');
    expect(validateRooms()).toEqual([]);
  });
});

describe('текст-матрица', () => {
  it('en-US: все предложения и целиком есть, слова кухни встречаются в своих предложениях', () => {
    const r = validateLang('en-US');
    expect(r.errors.filter((e) => e.id.startsWith('matrix.'))).toEqual([]);
  });
});

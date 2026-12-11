import { describe, expect, it } from 'vitest';
import { toPcm16k } from '../src/audio/recorder.ts';

describe('запись: PCM 16 кГц (тикет 08)', () => {
  it('48 кГц → 16 кГц, 16 бит, без перегрузки', () => {
    const one = new Float32Array(48000).fill(0.5);
    const out = toPcm16k([one.subarray(0, 20000), one.subarray(20000)], 48000);
    expect(out.length).toBe(16000);
    for (const i of [0, 100, 15999]) expect(Math.abs(out[i] - 16383)).toBeLessThanOrEqual(1);
    const loud = toPcm16k([new Float32Array(441).fill(-3)], 44100);
    expect(loud.length).toBe(160);
    expect(loud[5]).toBe(-32768);
  });
});

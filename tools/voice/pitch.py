"""Высота голоса и длина речи для файлов озвучки: python3 pitch.py a.mp3 b.mp3 … → JSON.

f0 — медиана основного тона по Praat (To Pitch (ac), 75–500 Гц), Гц; speech — от первого до последнего
кадра громче −35 дБ от пика (10 мс), с; edges — громкость первых и последних 20 мс относительно самого
громкого кадра, дБ (после обрезки тишины края тихие; громкий край — слово обрезано).
Нужен пакет praat-parselmouth; mp3 читается через ffmpeg.
"""
import json
import math
import subprocess
import sys

import numpy as np
import parselmouth
from parselmouth.praat import call


def measure(path):
    pcm = subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-i', path, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(pcm, np.float32).astype(np.float64)
    snd = parselmouth.Sound(x, sampling_frequency=16000)
    f0 = call(snd.to_pitch_ac(pitch_floor=75, pitch_ceiling=500), 'Get quantile', 0, 0, 0.5, 'Hertz')
    n = len(x) // 160
    r = np.sqrt(np.mean(x[:n * 160].reshape(n, 160) ** 2, axis=1)) + 1e-12
    loud = np.nonzero(20 * np.log10(r / r.max()) > -35)[0]
    speech = (loud[-1] - loud[0] + 1) / 100 if len(loud) else 0.0
    edge = lambda seg: round(float(20 * np.log10((np.sqrt(np.mean(seg ** 2)) + 1e-12) / r.max())), 1)
    return {'file': path, 'f0': None if math.isnan(f0) else round(f0, 1), 'speech': round(float(speech), 2),
            'edges': [edge(x[:320]), edge(x[-320:])]}


print(json.dumps([measure(p) for p in sys.argv[1:]]))

"""Глава 1 «My Home»: состояния дома по частям (запускается вручную, в приложение не входит).

  python3 tools/prepare_myhome.py [--check]

Из assets/myhome/house_done.webp делает house_1, house_2, house_4 (.webp): неоплаченные части бледные,
тем же способом, что handoff reference/prep_assets.py (бледность + контур). Порядок частей по монетам:
  1 стены, 2 дверь, 3 окно, 4 крыша, 5 труба.
house_0 (всё бледное) и house_35 (= 3 монеты: бледные крыша и труба) — готовые из handoff.
--check: сравнить свой вариант «3 монеты» с house_35 (должны почти совпасть).
"""
import os
import sys

import cv2
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ROOT, 'assets/myhome')

CROSS = cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3))


def hsv(a):
    r, g, b = [a[..., i] / 255. for i in range(3)]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    d = mx - mn
    dd = np.where(d > 1e-6, d, 1)
    rc, gc, bc = (mx - r) / dd, (mx - g) / dd, (mx - b) / dd
    h = np.where(mx == r, bc - gc, np.where(mx == g, 2 + rc - bc, 4 + gc - rc))
    h = np.where(d > 1e-6, (h / 6.) % 1.0, 0)
    return h * 360, np.where(mx > 0, d / np.where(mx > 0, mx, 1), 0), mx


def gauss(m, sigma=1.0):
    return cv2.GaussianBlur(m.astype(np.float32), (0, 0), sigma)


def dilate(m, it):
    return cv2.dilate(m.astype(np.uint8), CROSS, iterations=it) > 0


def erode(m, it):
    return cv2.erode(m.astype(np.uint8), CROSS, iterations=it) > 0


def fill_holes(m):
    m8 = m.astype(np.uint8) * 255
    h, w = m8.shape
    pad = np.zeros((h + 2, w + 2), np.uint8)
    pad[1:-1, 1:-1] = m8
    flood = pad.copy()
    cv2.floodFill(flood, np.zeros((h + 4, w + 4), np.uint8), (0, 0), 255)
    return (pad | (255 - flood))[1:-1, 1:-1] > 0


def pale(a, mask, keep=.2, contrast=.6, line=(150., 160., 196.)):
    """Как в prep_assets.py: часть под mask выцветает и получает голубоватый контур."""
    a = a.astype(np.float32)
    rgb = a[..., :3]
    al = a[..., 3] > 40
    g = (0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2])[..., None]
    p = 255 - (255 - (keep * rgb + (1 - keep) * g)) * contrast
    m = mask & al
    soft = gauss(m)[..., None]
    out = rgb * (1 - soft) + p * soft
    edge = dilate(m, 2) & ~erode(m, 2) & al
    es = gauss(edge)[..., None]
    out = out * (1 - es * .85) + np.array(line, np.float32) * es * .85
    return Image.fromarray(np.dstack([out, a[..., 3]]).clip(0, 255).astype('uint8'), 'RGBA')


def parts(h):
    """Маски частей дома: стены, дверь, окно, крыша, труба."""
    H, S, V = hsv(h[..., :3].astype(np.float32))
    al = h[..., 3] > 40
    roof = ((H < 20) | (H > 345)) & (S > 0.35) & al
    cream = (S < 0.32) & (V > 0.7) & al & ~roof
    n, lab, stats, cent = cv2.connectedComponentsWithStats(cv2.morphologyEx(cream.astype(np.uint8), cv2.MORPH_OPEN, CROSS, iterations=2))
    chim_ids = [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] > 400 and cent[i][1] < 0.45 * h.shape[0]]
    chim = dilate(np.isin(lab, chim_ids), 3) & al & ~roof
    # крыша + труба как в prep_assets (для сверки с house_35)
    top = roof | chim
    padded = np.pad(top, 12).astype(np.uint8)
    closed = cv2.morphologyEx(padded, cv2.MORPH_CLOSE, CROSS, iterations=9)[12:-12, 12:-12] > 0
    top = fill_holes(closed) & al
    # оранжевое: рама окна (слева) и дверь (справа); стекло окна — внутри рамы
    orange = (H > 18) & (H < 45) & (S > 0.55) & al & ~top
    n, lab, stats, cent = cv2.connectedComponentsWithStats(cv2.morphologyEx(orange.astype(np.uint8), cv2.MORPH_CLOSE, CROSS, iterations=2))
    big = sorted([i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] > 1500], key=lambda i: cent[i][0])
    assert len(big) >= 2, f'не нашла раму окна и дверь: {len(big)}'
    window = dilate(fill_holes(lab == big[0]), 2) & al & ~top
    door = dilate(fill_holes(lab == big[-1]), 2) & al & ~top
    chimney_only = top & ~roof_closed(roof, al)
    roof_only = top & ~chimney_only
    walls = al & ~top & ~window & ~door
    return {'walls': walls, 'door': door, 'window': window, 'roof': roof_only, 'chimney': chimney_only, 'top': top}


def roof_closed(roof, al):
    padded = np.pad(roof, 12).astype(np.uint8)
    closed = cv2.morphologyEx(padded, cv2.MORPH_CLOSE, CROSS, iterations=9)[12:-12, 12:-12] > 0
    return fill_holes(closed) & al


ORDER = ['walls', 'door', 'window', 'roof', 'chimney']


def main():
    done = np.asarray(Image.open(os.path.join(DIR, 'house_done.webp')).convert('RGBA'))
    P = parts(done)
    if '--check' in sys.argv:
        mine = np.asarray(pale(done, P['top'])).astype(int)
        ref = np.asarray(Image.open(os.path.join(DIR, 'house_35.webp')).convert('RGBA')).astype(int)
        diff = np.abs(mine - ref)[..., :3].mean(axis=2)
        print(f'«3 монеты» против house_35: средняя разница {diff.mean():.2f}, пикселей с разницей > 24: {(diff > 24).mean() * 100:.2f}%')
        for k in ORDER:
            print(f'  {k}: {int(P[k].sum())} px')
        return
    for coins in (1, 2, 4):
        unpaid = np.zeros(done.shape[:2], bool)
        for k in ORDER[coins:]:
            unpaid |= P[k]
        pale(done, unpaid).save(os.path.join(DIR, f'house_{coins}.webp'), 'WEBP', quality=92, method=6)
        print(f'house_{coins}.webp: бледные {", ".join(ORDER[coins:])}')


if __name__ == '__main__':
    main()

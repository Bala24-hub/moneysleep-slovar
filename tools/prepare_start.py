"""Первый экран телефона (Доп-12): картинки станка (art/out) → webp для приложения (запускается вручную).

  python3 tools/prepare_start.py

- assets/start/v2/bg.webp — фон на весь экран (start2-01-bg, 1024×1536, без обрезки).
- assets/start/v2/<имя>.webp — солнце, облако, дерево и пять зверей: обрезка по фигуре (альфа > 16) + 4 px,
  не выше 420 px. Места в content/start/scene.json заданы для обрезанных картинок (как в разметке макета).
- assets/home/tile_one.webp, tile_two.webp — цифры 1 и 2 для плиток: та же обрезка, не выше 320 px.
Мо (start2-10-mo-front) готовит tools/prepare_myhome.py --mo-front.
"""
import os

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'art/out')
V2 = os.path.join(ROOT, 'assets/start/v2')

ITEMS = {
    'sun': 'start2-02-sun', 'cloud': 'start2-03-cloud', 'tree': 'start2-04-tree', 'bird': 'start2-05-bird',
    'frog': 'start2-06-frog', 'rabbit': 'start2-07-rabbit', 'hedgehog': 'start2-08-hedgehog', 'butterfly': 'start2-09-butterfly',
}
TILES = {'tile_one': 'tile-01-one', 'tile_two': 'tile-02-two'}


def trimmed(name, max_h):
    im = Image.open(os.path.join(OUT, f'{name}.png')).convert('RGBA')
    ys, xs = np.where(np.asarray(im)[..., 3] > 16)
    box = (max(0, int(xs.min()) - 4), max(0, int(ys.min()) - 4), min(im.width, int(xs.max()) + 5), min(im.height, int(ys.max()) + 5))
    im = im.crop(box)
    if im.height > max_h:
        im = im.resize((round(im.width * max_h / im.height), max_h), Image.LANCZOS)
    return im


def main():
    os.makedirs(V2, exist_ok=True)
    bg = Image.open(os.path.join(OUT, 'start2-01-bg.png')).convert('RGB')
    bg.save(os.path.join(V2, 'bg.webp'), 'WEBP', quality=85, method=6)
    print(f'bg.webp {bg.width}×{bg.height}')
    for key, name in ITEMS.items():
        im = trimmed(name, 420)
        im.save(os.path.join(V2, f'{key}.webp'), 'WEBP', quality=90, method=6)
        print(f'{key}.webp {im.width}×{im.height}')
    for key, name in TILES.items():
        im = trimmed(name, 320)
        im.save(os.path.join(ROOT, 'assets/home', f'{key}.webp'), 'WEBP', quality=90, method=6)
        print(f'{key}.webp {im.width}×{im.height}')


if __name__ == '__main__':
    main()

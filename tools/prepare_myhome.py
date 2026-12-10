"""Глава 1 «My Home»: состояния дома по частям (запускается вручную, в приложение не входит).

  python3 tools/prepare_myhome.py [--check | --zones | --bike | --mo <папка Mo-talk> | --mo-poses <папка Mo-rty-pozy-zanyatij>
                                   | --mo-gest <папка Mo-zhesty>]

Из assets/myhome/house_done.webp делает house_1, house_2, house_4 (.webp): неоплаченные части бледные,
тем же способом, что handoff reference/prep_assets.py (бледность + контур). Порядок частей по монетам:
  1 стены, 2 дверь, 3 окно, 4 крыша, 5 труба.
house_0 (всё бледное) и house_35 (= 3 монеты: бледные крыша и труба) — готовые из handoff.
--check: сравнить свой вариант «3 монеты» с house_35 (должны почти совпасть).
--zones: зоны тапа частей дома (src/meta/house-parts.json), door.webp + door_gap.webp, window_light.webp.
--bike: колёса велосипеда для оживления (src/meta/bike-wheels.json): середина колеса со спицами без рамы
  (bike_wheel1/2.webp, закрытое рамой восстановлено по симметрии спиц) и велосипед без середины колёс (bike_spin.webp):
  во время оживления колёса крутятся под ним, рама остаётся сверху.
--mo <папка>: стоящий Мо с ртом из кадров Mo-talk (mo_stand, mo_talk_small/_o/_medium/_a, 1024×1024).
  Кадры одинаковы везде, кроме области рта x 523–631, y 475–579 (кадр 1024), — шум webp вне её не в счёт.
  mo_stand.webp — тело (обрезка как у других поз, высота 720); mo_stand_mouth.webp — накладки рта
  (small, medium, o, a) в ряд: прямоугольник области рта + 2 px мягкой кромки.
  src/ui/mo-poses.json — у каждой позы размер картинки, середина ступней, рост (помпон–ступни) и,
  если есть, где на ней накладка рта. По ступням и росту стоящий Мо встаёт на место позы в покое.
--mo-poses <папка>: рты поз занятий (think, oops, thanks, coin) по mouths.json из той же папки: кадр покоя
  (mo_<поза>.webp, свой рот) кладётся как есть, накладки — mo_<поза>_mouth.webp (кадры talk_* по порядку из
  mouths.json, прямоугольник рта + 2 px кромки). Записи в src/ui/mo-poses.json обновляются, остальные не трогаются.
--mo-gest <папка>: жесты стоящего Мо (up, point, open) из Mo-zhesty: тот же холст 1024 и та же область рта, что у
  Mo-talk; обрезка по контуру жеста в том же масштабе, что mo_stand (рост и ступни совпадают), mo_gest_<жест>.webp
  и накладки рта mo_gest_<жест>_mouth.webp.
--mo-front <png>: Мо смотрит на ребёнка (art/out/start2-10-mo-front.png, Доп-12): обрезка как у стоящего → mo_front.webp.
  Своих кадров рта у этой позы нет: формы рта (small, medium, o, a) берутся из накладок стоящего Мо, масштабируются по
  ширине улыбки и ложатся на кожу этой позы (улыбка под ними закрашена гладкой кожей) → mo_front_mouth.webp.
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


def poly(mask, eps=2.5):
    cnts, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    c = max(cnts, key=cv2.contourArea)
    return cv2.approxPolyDP(c, eps, True)[:, 0, :].tolist()


def zones(done, P):
    """Зоны тапа частей дома (координаты картинки дома 720×693), вырезка двери, свет в окне, точки привязки."""
    import json
    al = done[..., 3] > 40
    out = {'size': [done.shape[1], done.shape[0]]}
    for k in ['door', 'window', 'roof', 'chimney']:
        out[k] = poly(P[k])
    out['walls'] = poly(al)  # стены — весь контур дома; дверь, окно, крыша и труба лежат поверх
    # дверь отдельным слоем (открывается), проём под ней — тёмный
    door = P['door'] & al
    ys, xs = np.where(door)
    x0, y0, x1, y1 = int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1
    a = done.copy()
    a[..., 3] = np.where(door, done[..., 3], 0)
    Image.fromarray(a[y0:y1, x0:x1]).save(os.path.join(DIR, 'door.webp'), 'WEBP', quality=92)
    gap = np.zeros_like(done)
    gap[..., :3] = (58, 36, 18)
    gap[..., 3] = np.where(door, 255, 0)
    Image.fromarray(gap[y0:y1, x0:x1]).save(os.path.join(DIR, 'door_gap.webp'), 'WEBP', quality=92)
    out['doorBox'] = [x0, y0, x1 - x0, y1 - y0]
    # тёплый свет в окне: только стёкла (голубые), мягкий край
    H, S, V = hsv(done[..., :3].astype(np.float32))
    glass = (H > 180) & (H < 220) & (S > 0.25) & P['window']
    soft = gauss(dilate(glass, 1), 2.0)
    light = np.zeros_like(done)
    light[..., :3] = (255, 214, 110)
    light[..., 3] = np.clip(soft * 255, 0, 255).astype(np.uint8)
    ys, xs = np.where(P['window'])
    wx0, wy0, wx1, wy1 = int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1
    Image.fromarray(light[wy0:wy1, wx0:wx1]).save(os.path.join(DIR, 'window_light.webp'), 'WEBP', quality=92)
    out['windowBox'] = [wx0, wy0, wx1 - wx0, wy1 - wy0]
    ys, xs = np.where(P['chimney'])
    out['chimneyTop'] = [int(xs.mean()), int(ys.min())]
    ys, xs = np.where(P['roof'])
    top = ys.min()
    out['roofTop'] = [int(xs[ys < top + 6].mean()), int(top)]
    path = os.path.join(ROOT, 'src/meta/house-parts.json')
    with open(path, 'w') as fh:
        fh.write(json.dumps(out, separators=(',', ':')) + '\n')
    print('зоны:', path, {k: len(v) for k, v in out.items() if isinstance(v, list) and v and isinstance(v[0], list)})


def bike():
    """Колёса велосипеда: середина колеса крутится в плоскости колеса, рама над ней стоит на месте."""
    import json
    im = np.asarray(Image.open(os.path.join(DIR, 'bike.webp')).convert('RGBA'))
    rgb, al = im[..., :3], im[..., 3]
    hsv8 = cv2.cvtColor(np.ascontiguousarray(rgb[..., ::-1]), cv2.COLOR_BGR2HSV).astype(int)
    hh, ss, vv = hsv8[..., 0], hsv8[..., 1], hsv8[..., 2]
    tire = (vv < 140) & (ss > 50) & (hh > 100) & (hh < 130) & (al > 128)
    frame = dilate((ss > 110) & (vv > 140) & (al > 128), 2)
    n, lab, st, _ = cv2.connectedComponentsWithStats(tire.astype(np.uint8))
    comps = sorted(np.argsort(-st[1:, 4])[:2] + 1, key=lambda i: st[i, 0])  # слева направо
    out = []
    clear = np.zeros(al.shape, bool)
    for wi, ci in enumerate(comps, 1):
        # шина → внешний эллипс; середина колеса — светлое внутри него (рама и шина не в счёт)
        eo = cv2.fitEllipse(cv2.convexHull(np.column_stack(np.where(lab == ci))[:, ::-1].astype(np.float32)))
        outer = np.zeros(al.shape, np.uint8)
        cv2.ellipse(outer, eo, 1, -1)
        light = (outer > 0) & ~tire & ~frame & (vv > 150) & (ss < 80) & (al > 128)
        nn, l2, s2, _ = cv2.connectedComponentsWithStats(light.astype(np.uint8))
        hole = l2 == (np.argmax(s2[1:, 4]) + 1)
        (cx, cy), (ew, eh), ang = cv2.fitEllipse(cv2.convexHull(np.column_stack(np.where(hole))[:, ::-1].astype(np.float32)))
        ew, eh = ew + 3, eh + 3  # до края шины, без щели
        inner = np.zeros(al.shape, np.uint8)
        cv2.ellipse(inner, ((cx, cy), (ew, eh), ang), 1, -1)
        inner = inner > 0
        # круг ↔ эллипс колеса
        t = np.deg2rad(ang)
        R = np.array([[np.cos(t), -np.sin(t)], [np.sin(t), np.cos(t)]])
        M = R @ np.diag([ew / 2, eh / 2])  # единичный круг → эллипс
        N = 256
        # картинка колеса в круге N×N (развёрнутая в плоскость колеса)
        A = np.hstack([M * (2 / N), np.array([[cx], [cy]]) - M @ np.array([[1], [1]])])  # круг (px) → картинка
        warp = lambda img, flags=cv2.INTER_LINEAR: cv2.warpAffine(img, A, (N, N), flags=flags | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
        # премультиплицированный RGBA, чтобы прозрачные щели между спицами не давали каймы
        pm = np.dstack([rgb.astype(np.float32) * (al[..., None] / 255.), al.astype(np.float32)])
        c_pm = warp(np.ascontiguousarray(pm))
        c_hole = warp((frame & inner).astype(np.uint8) * 255, cv2.INTER_NEAREST) > 0
        yy, xx = np.mgrid[0:N, 0:N]
        rr = np.hypot(xx - N / 2 + .5, yy - N / 2 + .5)
        circle = rr < N / 2 - 1
        ctr = (N / 2 - .5, N / 2 - .5)
        # число спиц: поворот на 360/k лучше всего совпадает сам с собой
        best = None
        for k in range(4, 13):
            Rm = cv2.getRotationMatrix2D(ctr, 360 / k, 1)
            rot = cv2.warpAffine(c_pm, Rm, (N, N))
            rh = cv2.warpAffine(c_hole.astype(np.uint8), Rm, (N, N), borderValue=1) > 0
            ok = circle & ~c_hole & ~rh & (rr < N / 2 - 8) & (rr > 12)
            d = np.abs(rot - c_pm)[ok].mean()
            if best is None or d < best[0]:
                best = (d, k)
        k = best[1]
        # закрытое рамой — по симметрии спиц
        fill = c_pm.copy()
        left = c_hole.copy()
        for j in range(1, k):
            Rm = cv2.getRotationMatrix2D(ctr, 360 * j / k, 1)
            rot = cv2.warpAffine(c_pm, Rm, (N, N))
            rh = cv2.warpAffine(c_hole.astype(np.uint8), Rm, (N, N), borderValue=1) > 0
            take = left & ~rh
            fill[take] = rot[take]
            left &= ~take
        if left.any():  # середина (под втулкой) — по соседям
            lm = dilate(left, 2).astype(np.uint8)
            fill = np.dstack([cv2.inpaint(np.clip(fill[..., :3], 0, 255).astype(np.uint8), lm, 5, cv2.INPAINT_TELEA).astype(np.float32),
                              np.where(lm > 0, 255, fill[..., 3])])
        # кадр колеса: bbox эллипса + 2; круг → кадр
        ys, xs = np.where(inner)
        x0, y0, x1, y1 = xs.min() - 2, ys.min() - 2, xs.max() + 3, ys.max() + 3
        to_crop = (np.array([[1, 0, -x0], [0, 1, -y0], [0, 0, 1]]) @ np.vstack([A, [0, 0, 1]]))[:2]
        wh = (int(x1 - x0), int(y1 - y0))
        w_pm = cv2.warpAffine(fill, to_crop, wh, flags=cv2.INTER_LINEAR)
        edge = cv2.warpAffine(gauss(circle, .8), to_crop, wh, flags=cv2.INTER_LINEAR)
        a = np.clip(w_pm[..., 3] * edge, 0, 255)
        col = np.where(w_pm[..., 3:4] > 1, w_pm[..., :3] / np.maximum(w_pm[..., 3:4], 1) * 255, 0)
        wheel = np.dstack([np.clip(col, 0, 255), a]).astype(np.uint8)
        Image.fromarray(wheel).save(os.path.join(DIR, f'bike_wheel{wi}.webp'), 'WEBP', quality=92, method=6)
        clear |= erode(inner, 1) & ~frame
        out.append({'box': [int(x0), int(y0), int(x1 - x0), int(y1 - y0)], 'c': [round(cx - x0, 1), round(cy - y0, 1)],
                    'angle': round(ang, 2), 'k': round(eh / ew, 4), 'spokes': k})
        print(f'колесо {wi}: центр ({cx:.0f}, {cy:.0f}), оси {ew:.0f}×{eh:.0f}, наклон {ang:.1f}°, спиц {k}, под рамой {int(c_hole.sum())} px')
    # велосипед без середины колёс (рама остаётся): во время оживления колёса лежат под ним
    spin = im.copy()
    spin[..., 3] = (spin[..., 3] * (1 - np.clip(gauss(clear, .6), 0, 1))).astype(np.uint8)
    Image.fromarray(spin).save(os.path.join(DIR, 'bike_spin.webp'), 'WEBP', quality=92, method=6)
    path = os.path.join(ROOT, 'src/meta/bike-wheels.json')
    with open(path, 'w') as fh:
        fh.write(json.dumps(out, separators=(',', ':')) + '\n')


MOUTH = (523, 475, 632, 580)  # x0, y0, x1, y1 (x1, y1 не включая), кадр 1024
MOUTHS = ('small', 'medium', 'o', 'a')  # номера 1–4 в дорожке рта; 0 — рот закрыт (накладки нет)
POSES = ('stand', 'gest_up', 'gest_point', 'gest_open', 'wave', 'happy', 'think', 'oops', 'thanks', 'coin', 'front')
FEATHER = 2


def pose_info(a):
    """Рост и середина ступней по альфе: низ — ступни, середина — по нижним 5 % роста."""
    al = a[..., 3] > 128
    ys, xs = np.where(al)
    top, bot = int(ys.min()), int(ys.max())
    hgt = bot - top + 1
    fy, fx = np.where(al[bot - int(hgt * 0.05):bot + 1])
    return {'w': a.shape[1], 'h': a.shape[0], 'feet': [round(float(fx.mean()), 1), bot + 1], 'height': hgt}


def mouth_sheet(base, talk, box, name):
    """Накладки рта: из каждого кадра talk — прямоугольник box (x0, y0, x1, y1, не включая) + FEATHER px мягкой кромки.
    Кадры совпадают с base везде, кроме рта (шум webp вне области не в счёт)."""
    x0, y0 = max(0, box[0] - FEATHER), max(0, box[1] - FEATHER)
    x1, y1 = min(base.shape[1], box[2] + FEATHER), min(base.shape[0], box[3] + FEATHER)
    mw, mh = x1 - x0, y1 - y0
    ramp = lambda n: np.minimum(1, np.minimum(np.arange(n) + 1, np.arange(n)[::-1] + 1) / (FEATHER + 1))
    alpha = np.outer(ramp(mh), ramp(mw))
    sheet = np.zeros((mh, mw * len(talk), 4), np.uint8)
    for i, t in enumerate(talk):
        assert t.shape == base.shape, 'кадр рта другого размера'
        c = t[y0:y1, x0:x1].astype(float)
        c[..., 3] *= alpha
        sheet[:, i * mw:(i + 1) * mw] = np.round(c).astype(np.uint8)
    Image.fromarray(sheet).save(os.path.join(DIR, name), 'WEBP', quality=95, method=6)
    return {'src': f'assets/myhome/{name}', 'x': x0, 'y': y0, 'w': mw, 'h': mh}


POSES_JSON = os.path.join(ROOT, 'src/ui/mo-poses.json')


def save_poses(update):
    """mo-poses.json: позы по POSES; размер, ступни и рост — заново по картинкам; рты — из update или прежние."""
    import json
    old = json.load(open(POSES_JSON)) if os.path.exists(POSES_JSON) else {}
    poses = {}
    for p in POSES:
        a = np.asarray(Image.open(os.path.join(DIR, f'mo_{p}.webp')).convert('RGBA'))
        poses[p] = {'src': f'assets/myhome/mo_{p}.webp', **pose_info(a)}
        mouth = update.get(p, old.get(p, {}).get('mouth'))
        if mouth:
            poses[p]['mouth'] = mouth
    with open(POSES_JSON, 'w') as f:
        f.write('{\n' + ',\n'.join(f' {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}' for k, v in poses.items()) + '\n}\n')
    for p, v in poses.items():
        m = v.get('mouth')
        print(f'  {p}: {v["w"]}×{v["h"]}, ступни {v["feet"]}, рост {v["height"]}' + (f', рот {m["w"]}×{m["h"]} в ({m["x"]}, {m["y"]}): {", ".join(m["frames"])}' if m else ''))


def stand_like(base, talk, name):
    """Стоящий Мо на холсте 1024 (Mo-talk, Mo-zhesty): обрезка по контуру ±5 px, высота 720 — помпон и ступни у всех
    кадров на одних и тех же строках, поэтому масштаб у всех одинаковый. Кладёт mo_<name>.webp и накладки рта."""
    assert base.size == (1024, 1024) and all(t.size == (1024, 1024) for t in talk), 'кадры должны быть 1024×1024'
    ys, xs = np.where(np.asarray(base)[..., 3] > 128)
    box = (int(xs.min()) - 5, int(ys.min()) - 5, int(xs.max()) + 6, int(ys.max()) + 6)
    k = 720 / (box[3] - box[1])
    size = (round((box[2] - box[0]) * k), 720)
    sc = lambda f: np.asarray(f.crop(box).resize(size, Image.LANCZOS))
    b = sc(base)
    Image.fromarray(b).save(os.path.join(DIR, f'mo_{name}.webp'), 'WEBP', quality=92, method=6)
    mb = (int(np.floor((MOUTH[0] - box[0]) * k)), int(np.floor((MOUTH[1] - box[1]) * k)),
          int(np.ceil((MOUTH[2] - box[0]) * k)), int(np.ceil((MOUTH[3] - box[1]) * k)))
    print(f'mo_{name}.webp {size[0]}×{size[1]}, масштаб {k:.5f}')
    return {**mouth_sheet(b, [sc(t) for t in talk], mb, f'mo_{name}_mouth.webp'), 'frames': list(MOUTHS)}


def mo_talk(src):
    rgba = lambda n: Image.open(os.path.join(src, f'mo_{n}.webp')).convert('RGBA')
    save_poses({'stand': stand_like(rgba('stand'), [rgba(f'talk_{m}') for m in MOUTHS], 'stand')})


def mo_gest(src):
    """Жесты из Mo-zhesty/assets: mo_gest_<g>.webp (рот закрыт) и mo_gest_<g>_<рот>.webp."""
    rgba = lambda n: Image.open(os.path.join(src, 'assets', f'{n}.webp')).convert('RGBA')
    upd = {}
    for g in ('up', 'point', 'open'):
        upd[f'gest_{g}'] = stand_like(rgba(f'mo_gest_{g}'), [rgba(f'mo_gest_{g}_{m}') for m in MOUTHS], f'gest_{g}')
    save_poses(upd)


def mo_poses(src):
    """Рты поз занятий из Mo-rty-pozy-zanyatij: mouths.json + assets/mo_<поза>[_talk_<рот>].webp."""
    import json
    import shutil
    spec = json.load(open(os.path.join(src, 'mouths.json')))
    upd = {}
    for key, d in spec.items():
        p = key.removeprefix('mo_')
        base_path = os.path.join(src, 'assets', f'{key}.webp')
        base = np.asarray(Image.open(base_path).convert('RGBA'))
        assert [base.shape[1], base.shape[0]] == d['size'], f'{key}: размер не тот'
        shutil.copyfile(base_path, os.path.join(DIR, f'{key}.webp'))  # кадр покоя со своим ртом — как прислан
        talk = [m for m in d['frames'] if m != 'closed']
        frames = [np.asarray(Image.open(os.path.join(src, 'assets', f'{key}_talk_{m}.webp')).convert('RGBA')) for m in talk]
        x0, y0, x1, y1 = d['mouth_box_xyxy']
        upd[p] = {**mouth_sheet(base, frames, (x0, y0, x1 + 1, y1 + 1), f'{key}_mouth.webp'), 'frames': talk}
    save_poses(upd)


def skin_fit(p, bad):
    """Гладкая кожа: квадратичная поверхность по пикселям вне маски bad (для каждого канала)."""
    h, w = p.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    X = np.stack([np.ones_like(xx), xx, yy, xx * xx, yy * yy, xx * yy], -1).reshape(-1, 6).astype(float)
    good = ~bad.reshape(-1)
    out = np.empty((h, w, 3))
    for c in range(3):
        coef, *_ = np.linalg.lstsq(X[good], p[..., c].reshape(-1)[good], rcond=None)
        out[..., c] = (X @ coef).reshape(h, w)
    return out


def smile_box(img, region):
    """Закрытая улыбка: самое широкое тёмное пятно (шире двух своих высот) в области region → (x, y, w, h)."""
    x0, y0, x1, y1 = region
    p = img[y0:y1, x0:x1]
    dark = ((p[..., :3].mean(axis=2) < 90) & (p[..., 3] > 200)).astype(np.uint8)
    n, _, st, _ = cv2.connectedComponentsWithStats(dark)
    i = max(range(1, n), key=lambda i: st[i, 2] * (st[i, 2] > 2 * st[i, 3]))
    x, y, w, h = st[i, :4]
    return x0 + int(x), y0 + int(y), int(w), int(h)


def no_smile(p):
    """Участок лица без улыбки: тёмное (с запасом 3 px) заменено гладкой кожей, переход мягкий."""
    bad = cv2.dilate((p[..., :3].mean(axis=2) < 120).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
    soft = cv2.GaussianBlur(bad.astype(float), (0, 0), 1.5)[..., None]
    return p[..., :3] * (1 - soft) + skin_fit(p[..., :3], bad) * soft


def mo_front(png):
    src = Image.open(png).convert('RGBA')
    ys, xs = np.where(np.asarray(src)[..., 3] > 128)
    box = (int(xs.min()) - 5, int(ys.min()) - 5, int(xs.max()) + 6, int(ys.max()) + 6)
    k = 720 / (box[3] - box[1])
    front = src.crop(box).resize((round((box[2] - box[0]) * k), 720), Image.LANCZOS)
    front.save(os.path.join(DIR, 'mo_front.webp'), 'WEBP', quality=92, method=6)
    F = np.asarray(front).astype(float)
    # стоящий Мо: его накладки рта (кадры small, medium, o, a) поверх кожи без улыбки
    st = POSE_DEF('stand')['mouth']
    S = np.asarray(Image.open(os.path.join(DIR, 'mo_stand.webp')).convert('RGBA')).astype(float)
    sheet = np.asarray(Image.open(os.path.join(ROOT, st['src'])).convert('RGBA')).astype(float)
    MX, MY, MW, MH = st['x'], st['y'], st['w'], st['h']
    sx, sy, sw, sh = smile_box(S, (MX, MY, MX + MW, MY + MH))
    fx, fy, fw, fh = smile_box(F, (int(F.shape[1] * 0.3), int(720 * 0.38), int(F.shape[1] * 0.75), int(720 * 0.6)))
    scale = fw / sw
    skin_s = no_smile(S[MY:MY + MH, MX:MX + MW])
    shapes = []
    for i in range(len(st['frames'])):
        ov = sheet[:, i * MW:(i + 1) * MW]
        a = ov[..., 3:4] / 255
        pix = skin_s * (1 - a) + ov[..., :3] * a
        bad = np.linalg.norm(pix - np.median(pix.reshape(-1, 3), axis=0), axis=-1) > 40
        alpha = np.clip((np.linalg.norm(pix - skin_fit(pix, bad), axis=-1) - 22) / 50, 0, 1)
        shapes.append((pix, alpha))
    # накладка у этой позы: тот же участок вокруг улыбки, что у стоящего, в масштабе улыбок, + 4 px запаса
    cs = (sx + sw / 2 - MX, sy + sh / 2 - MY)
    cf = (fx + fw / 2, fy + fh / 2)
    PW, PH = int(np.ceil(MW * scale)) + 8, int(np.ceil(MH * scale)) + 8
    X0, Y0 = int(round(cf[0] - cs[0] * scale)) - 4, int(round(cf[1] - cs[1] * scale)) - 4
    clean = no_smile(F[Y0:Y0 + PH, X0:X0 + PW])
    M = np.float32([[scale, 0, cf[0] - X0 - cs[0] * scale], [0, scale, cf[1] - Y0 - cs[1] * scale]])
    ramp = lambda n: np.minimum(1, np.minimum(np.arange(n) + 1, np.arange(n)[::-1] + 1) / (FEATHER + 1))
    edge = np.outer(ramp(PH), ramp(PW))
    out = np.zeros((PH, PW * len(shapes), 4), np.uint8)
    for i, (pix, alpha) in enumerate(shapes):
        sp = cv2.warpAffine(pix.astype(np.float32), M, (PW, PH), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        sa = cv2.warpAffine(alpha.astype(np.float32), M, (PW, PH), flags=cv2.INTER_LINEAR)[..., None]
        out[:, i * PW:(i + 1) * PW, :3] = np.clip(clean * (1 - sa) + sp * sa, 0, 255).astype(np.uint8)
        out[:, i * PW:(i + 1) * PW, 3] = np.round(255 * edge).astype(np.uint8)
    Image.fromarray(out).save(os.path.join(DIR, 'mo_front_mouth.webp'), 'WEBP', quality=95, method=6)
    print(f'mo_front.webp {front.size[0]}×720; улыбка {fw} px (у стоящего {sw}), масштаб рта {scale:.3f}')
    save_poses({'front': {'src': 'assets/myhome/mo_front_mouth.webp', 'x': X0, 'y': Y0, 'w': PW, 'h': PH, 'frames': list(st['frames'])}})


def POSE_DEF(p):
    import json
    return json.load(open(POSES_JSON))[p]


def main():
    if '--mo-front' in sys.argv:
        mo_front(sys.argv[sys.argv.index('--mo-front') + 1])
        return
    if '--mo' in sys.argv:
        mo_talk(sys.argv[sys.argv.index('--mo') + 1])
        return
    if '--mo-gest' in sys.argv:
        mo_gest(sys.argv[sys.argv.index('--mo-gest') + 1])
        return
    if '--mo-poses' in sys.argv:
        mo_poses(sys.argv[sys.argv.index('--mo-poses') + 1])
        return
    if '--bike' in sys.argv:
        bike()
        return
    done = np.asarray(Image.open(os.path.join(DIR, 'house_done.webp')).convert('RGBA'))
    P = parts(done)
    if '--zones' in sys.argv:
        zones(done, P)
        return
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

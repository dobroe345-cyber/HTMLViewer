#!/usr/bin/env python3
"""Рисует все иконки приложения в PNG (нужен Pillow): python3 tools/icons.py"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'icons'
OUT.mkdir(exist_ok=True)
S = 1024                    # рисуем крупно, потом уменьшаем — края получаются гладкими
W, C = 255, 0               # белое и «вырезать»


def icon(name, draw_fn, size=96):
    a = Image.new('L', (S, S), 0)
    draw_fn(ImageDraw.Draw(a))
    im = Image.new('RGBA', (S, S), (255, 255, 255, 0))
    im.putalpha(a)
    im.resize((size, size), Image.LANCZOS).save(OUT / f'{name}.png', optimize=True)


def line(d, pts, w=80, fill=W):
    d.line(pts, fill=fill, width=w, joint='curve')
    for x, y in (pts[0], pts[-1]):
        d.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=fill)


def box(d, xy, r=40, fill=W, outline=None, width=80):
    d.rounded_rectangle(xy, radius=r, fill=fill, outline=outline, width=width)


def sheet(d):
    d.polygon([(200, 80), (620, 80), (824, 290), (824, 944), (200, 944)], fill=W)
    d.polygon([(600, 80), (600, 310), (824, 310)], fill=C)
    d.polygon([(652, 130), (652, 262), (778, 262)], fill=W)


def folder(d):
    d.polygon([(80, 190), (400, 190), (500, 300), (80, 300)], fill=W)
    box(d, [80, 270, 944, 840], r=50)


def plus(d, cx, cy, r=190):
    d.ellipse([cx - r - 60, cy - r - 60, cx + r + 60, cy + r + 60], fill=C)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=W)
    line(d, [(cx - 70, cy), (cx + 70, cy)], 46, C)
    line(d, [(cx, cy - 70), (cx, cy + 70)], 46, C)


icon('play', lambda d: d.polygon([(220, 110), (900, 512), (220, 914)], fill=W))
icon('file-add', lambda d: (sheet(d), plus(d, 730, 750)))
icon('folder-add', lambda d: (folder(d), plus(d, 730, 720)))
icon('import', lambda d: (
    line(d, [(512, 640), (512, 140)], 100),
    line(d, [(320, 320), (512, 128), (704, 320)], 100),
    line(d, [(160, 600), (160, 880), (864, 880), (864, 600)], 100)))
icon('code', lambda d: (
    line(d, [(310, 280), (100, 512), (310, 744)], 100),
    line(d, [(714, 280), (924, 512), (714, 744)], 100),
    line(d, [(590, 190), (434, 834)], 90)))
icon('folder', folder)
icon('html', lambda d: (
    sheet(d),
    line(d, [(420, 500), (310, 620), (420, 740)], 62, C),
    line(d, [(604, 500), (714, 620), (604, 740)], 62, C)))
icon('file', lambda d: (
    sheet(d),
    [line(d, [(330, y), (690, y)], 56, C) for y in (500, 640, 780)]))
icon('zip', lambda d: (
    sheet(d),
    [d.rectangle([330 + (i % 2) * 80, 120 + i * 90, 410 + (i % 2) * 80, 210 + i * 90], fill=C) for i in range(6)],
    box(d, [320, 660, 500, 850], r=40, fill=C),
    box(d, [380, 740, 440, 800], r=10)))
icon('more', lambda d: [d.ellipse([432, y - 80, 592, y + 80], fill=W) for y in (200, 512, 824)])
icon('back', lambda d: line(d, [(640, 180), (320, 512), (640, 844)], 120))
icon('exit', lambda d: (
    line(d, [(560, 130), (170, 130), (170, 894), (560, 894)], 100),
    line(d, [(420, 512), (880, 512)], 100),
    line(d, [(700, 320), (890, 512), (700, 704)], 100)))
icon('restart', lambda d: (
    d.arc([160, 160, 864, 864], start=-20, end=280, fill=W, width=110),
    d.polygon([(540, 40), (800, 215), (540, 390)], fill=W)))
icon('rotate', lambda d: (
    box(d, [120, 420, 780, 800], r=70, fill=None, outline=W),
    d.arc([300, 110, 900, 710], start=270, end=350, fill=W, width=80),
    d.polygon([(450, 150), (640, 30), (640, 270)], fill=W)))
icon('joystick', lambda d: (
    d.ellipse([360, 80, 664, 384], fill=W),
    line(d, [(512, 340), (512, 660)], 100),
    box(d, [160, 640, 864, 900], r=100)))


icon('help', lambda d: (
    d.ellipse([60, 60, 964, 964], outline=W, width=90),
    d.arc([352, 250, 672, 560], start=180, end=90, fill=W, width=100),
    line(d, [(512, 510), (512, 620)], 100),
    d.ellipse([444, 696, 580, 832], fill=W)))


# значок приложения на экране «Домой»
def app_icon(size):
    n = 1024
    im = Image.new('RGB', (n, n))
    d = ImageDraw.Draw(im)
    for y in range(n):
        v = int(34 - 24 * y / n)
        d.line([(0, y), (n, y)], fill=(v, v, v + 2))
    shape = [(212, 250), (870, 250), (812, 774), (154, 774)]
    d.polygon(shape, fill=(238, 238, 241))
    d.polygon([(390, 350), (690, 512), (390, 674), (455, 512)], fill=(12, 12, 14))
    d.polygon([(212, 810), (808, 810), (802, 850), (206, 850)], fill=(120, 120, 126))
    im.resize((size, size), Image.LANCZOS).save(ROOT / f'icon-{size}.png', optimize=True)


for s in (180, 192, 512):
    app_icon(s)
print('готово:', ', '.join(sorted(p.name for p in OUT.iterdir())))

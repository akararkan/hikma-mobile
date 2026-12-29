#!/usr/bin/env python3
"""Every brand raster, generated from the Nibras masters.

    python3 scripts/brand-assets.py

Masters (from the brand kit): assets/brand/nibras-logo-white.png and
nibras-logo-blue.png — 2048x2048, transparent, the angular Kufic glyph.
Every canvas below is composed around the glyph's measured INK BOX, so it
sits optically centred. Opaque outputs carry no alpha channel (the App Store
rejects an icon that has one).

splash-icon.png keeps the ink at 0.74 of the canvas height: src/shared/lib/splash.ts
(NATIVE_MARK_HEIGHT) is derived from that number.
"""
import os
import shutil

from PIL import Image

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = lambda p: os.path.join(REPO, p)
WEB = os.path.expanduser('~/Documents/nibras-web')
ADMIN = os.path.expanduser('~/Documents/nibras-admin')

OXFORD = (0x00, 0x21, 0x47)
WHITE = (0xff, 0xff, 0xff)

white = Image.open(A('assets/brand/nibras-logo-white.png')).convert('RGBA')
blue = Image.open(A('assets/brand/nibras-logo-blue.png')).convert('RGBA')
BOX = white.getchannel('A').getbbox()


def render(master, size, height_fraction, ground=None, mono=None):
    glyph = master.crop(BOX)
    h = round(size * height_fraction)
    w = round(glyph.width * h / glyph.height)
    glyph = glyph.resize((w, h), Image.LANCZOS)
    if mono is not None:  # one flat colour, keep coverage
        flat = Image.new('RGBA', glyph.size, mono + (0,))
        flat.putalpha(glyph.getchannel('A'))
        glyph = flat
    canvas = Image.new('RGBA', (size, size), (ground + (255,)) if ground else (0, 0, 0, 0))
    canvas.alpha_composite(glyph, ((size - w) // 2, (size - h) // 2))
    return canvas.convert('RGB') if ground else canvas


def write(img, dest):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    img.save(dest, 'PNG', optimize=True)
    print(f'  ok {dest.replace(os.path.expanduser("~"), "~"):64} {img.size[0]}x{img.size[1]} {img.mode}')


def main():
    write(render(white, 1024, 0.56, ground=OXFORD), A('assets/images/icon.png'))
    write(render(white, 1024, 0.40), A('assets/images/android-icon-foreground.png'))
    write(render(white, 1024, 0.42, mono=(0, 0, 0)), A('assets/images/android-icon-monochrome.png'))
    write(render(white, 1024, 0.74), A('assets/images/splash-icon.png'))
    write(render(white, 512, 0.72), A('assets/images/notification-icon.png'))
    write(render(white, 256, 0.62, ground=OXFORD), A('assets/images/favicon.png'))
    write(render(blue, 1024, 0.62, ground=WHITE), A('assets/brand/icon-on-paper.png'))
    if os.path.isdir(WEB):  # filenames unchanged: index.html and share cards point at them
        write(render(white, 512, 0.62, ground=OXFORD), os.path.join(WEB, 'public/ika-logo.png'))
        for f in ('nibras-logo-white.svg', 'nibras-logo-blue.svg'):
            shutil.copyfile(A('assets/brand/' + f), os.path.join(WEB, 'public/brand', f))


if __name__ == '__main__':
    main()

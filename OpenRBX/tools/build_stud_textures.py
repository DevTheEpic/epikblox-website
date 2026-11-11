from math import hypot, sqrt
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[2]
CELL = 64


def ramp(value):
    t = max(0.0, min(1.0, value))
    return t * t * (3.0 - 2.0 * t)


def outline(x, y):
    dx, dy = abs(x - 32) - 11, abs(y - 32) - 11
    return hypot(max(dx, 0), max(dy, 0)) + min(max(dx, dy), 0) - 4


def coverage(distance):
    return ramp(0.5 - distance / 2)


def bake_cell(art, recessed):
    tile = Image.new("L", (CELL, CELL))
    gray = art.convert("L")
    for row in range(CELL):
        for column in range(CELL):
            x, y = column + 0.5, row + 0.5
            d = outline(x, y)
            inside = coverage(d)
            dx = outline(x + 0.5, y) - outline(x - 0.5, y)
            dy = outline(x, y + 0.5) - outline(x, y - 0.5)
            length = hypot(dx, dy)
            light = -(dx + dy) / (sqrt(2) * length) if length else 0
            edge = ramp(1 - abs(d + 1.1) / 3.1)
            offset = coverage(outline(x - 2.6, y - 3.2))
            artwork = gray.getpixel((column, row))
            interior = ramp((-d - 2.2) / 2.0)
            if recessed:
                value = 128 - 20 * inside - 48 * light * edge
                value -= 28 * inside * (1 - offset)
                value += (artwork - 95) * 0.35 * interior
            else:
                value = 128 + 9 * inside + 60 * light * edge
                value -= 49 * offset * (1 - inside)
                value += (artwork - 136) * 1.25 * interior
            tile.putpixel((column, row), max(0, min(255, round(value))))
    return tile.convert("RGB")


def pattern(cells):
    strip = Image.new("RGB", (CELL * 2, CELL * 4))
    for row in range(4):
        for column in range(2):
            strip.paste(cells[(row + column) % len(cells)], (column * CELL, row * CELL))
    return strip


def build(root=ROOT):
    refs = root / "reference/surfaces101"
    with Image.open(refs / "centered-edit.png") as edited:
        stud_art = edited.resize((CELL, CELL), Image.Resampling.LANCZOS,
                                 box=(0, 0, edited.width / 4, edited.height / 4))
    with Image.open(refs / "supplied.png") as supplied:
        inlet_art = supplied.resize((CELL, CELL), Image.Resampling.LANCZOS,
                                    box=(256, 0, 384, 128))
    stud, inlet = bake_cell(stud_art, False), bake_cell(inlet_art, True)
    bands = {0: pattern([stud]), 1: pattern([inlet]), 4: pattern([stud, inlet])}
    public = root / "epikblox-blank/public"
    for path, normals in [(public / "img/Surfaces-E101.png", True),
                          (public / "thumbnail-textures/surfaces.png", False)]:
        with Image.open(path) as original:
            image = original.convert("RGBA")
        if image.size != (128, 2560 if normals else 1280):
            raise ValueError(f"Unexpected dimensions for {path}")
        for section, band in bands.items():
            top = section * 256
            image.paste(band, (0, top))
            if normals:
                image.paste((128, 128, 255, 255), (0, 1280 + top, 128, 1536 + top))
        image.save(path, optimize=True)

    textures = root / "OpenRBX/assets/content/textures"
    for path, height, band_height in [
        (textures / "Surfaces.png", 512, 128),
        (textures / "SurfacesStrip.png", 256, 85),
        (root / "multiplayer-server/public/img/Surfaces.png", 512, 128),
    ]:
        with Image.open(path) as original:
            image = original.convert("RGB")
        if image.size != (64, height):
            raise ValueError(f"Unexpected dimensions for {path}")
        for section in (0, 1):
            image.paste(bands[section].resize((64, band_height), Image.Resampling.LANCZOS),
                        (0, section * band_height))
        image.save(path, optimize=True)


if __name__ == "__main__":
    build()

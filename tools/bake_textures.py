"""Bake seamless basalt, chased bronze, brush filaments and lit smoke impostors."""

from pathlib import Path
import numpy as np
from scipy.ndimage import map_coordinates, gaussian_filter
from scipy.spatial import cKDTree
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parents[1] / "assets"
rng = np.random.default_rng(319)


def noise(n, cells):
    lattice = rng.normal(size=(cells, cells))
    y, x = np.mgrid[:n, :n] * (cells / n)
    return map_coordinates(lattice, [y, x], order=3, mode="grid-wrap")


def save_rgb(name, pixels):
    Image.fromarray(np.uint8(np.clip(pixels, 0, 255))).save(OUT / name)


n = 1536
y, x = np.mgrid[:n, :n]
dx = noise(n, 8) * 13 + noise(n, 31) * 3.8 + noise(n, 125) * 1.2
dy = noise(n, 8) * 13 + noise(n, 31) * 3.8 + noise(n, 125) * 1.2
points = rng.random((180, 2)) * n
dist, idx = cKDTree(points, boxsize=n).query(
    np.dstack(((x + dx) % n, (y + dy) % n)), k=2
)
edge = dist[:, :, 1] - dist[:, :, 0]
grain = noise(n, 72) * 3.2 + noise(n, 190) * 2.8 + rng.normal(0, 2.5, (n, n))
basalt = (
    noise(n, 8) * 5 + noise(n, 24) * 4 + grain + rng.normal(0, 3.0, 180)[idx[:, :, 0]]
)
crack = np.exp(-edge / 2.5)
value = 60 + basalt - crack * 24 + 8 * np.exp(-(((edge - 5) / 3) ** 2))
save_rgb("basalt.jpg", np.stack([value * 0.96, value * 0.95, value * 1.04], 2))
height = grain * 0.32 + noise(n, 35) * 3 - 19 * crack


def normalmap(h, strength):
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    v = np.stack([-gx, gy, np.ones_like(gx)], 2)
    return (v / np.linalg.norm(v, axis=2, keepdims=True) + 1) * 127.5


save_rgb("basalt-normal.jpg", normalmap(height, 0.13))

# Repousse frieze. Repeat lotus petals, scrolling clouds and squared thunder motifs.
W, H = 2048, 768
mask = Image.new("L", (W, H))
d = ImageDraw.Draw(mask)


def line(pts, width=3, level=200):
    d.line(
        [(round(a), round(b)) for a, b in pts], fill=level, width=width, joint="curve"
    )


for j in range(-1, 17):
    xx = j * 128
    for top, bottom in [(85, 202), (520, 615)]:
        for side in (-1, 1):
            u = np.linspace(0, 1, 55)
            line(
                zip(
                    xx + side * (51 * np.sin(np.pi * u) ** 0.85 + 12 * u),
                    bottom - (bottom - top) * u,
                ),
                5,
            )
            line(
                zip(
                    xx + side * (32 * np.sin(np.pi * u) + 7 * u),
                    bottom - 8 - (bottom - top - 20) * u,
                ),
                2,
                140,
            )
    for row in [36, 645, 711]:
        line(
            [
                (xx, row),
                (xx + 48, row),
                (xx + 48, row + 24),
                (xx + 22, row + 24),
                (xx + 22, row + 10),
                (xx + 37, row + 10),
            ],
            4,
        )
        line(
            [
                (xx + 64, row + 24),
                (xx + 112, row + 24),
                (xx + 112, row),
                (xx + 86, row),
                (xx + 86, row + 14),
                (xx + 101, row + 14),
            ],
            4,
        )
    for sign in [-1, 1]:
        a = np.linspace(0, np.pi * 2.6, 100)
        r = 33 * (1 - a / 10)
        line(zip(xx + 64 + sign * (29 + r * np.cos(a)), 351 + r * np.sin(a)), 5)
        line(
            [
                (xx + 64, 427),
                (xx + 64 + sign * 49, 380),
                (xx + 64 + sign * 55, 336),
                (xx + 64 + sign * 17, 299),
                (xx + 64, 280),
            ],
            6,
        )
        line(
            [
                (xx + 64, 445),
                (xx + 64 + sign * 59, 390),
                (xx + 64 + sign * 63, 323),
                (xx + 64 + sign * 20, 274),
                (xx + 64, 253),
            ],
            2,
        )
for row in [23, 70, 78, 211, 220, 230, 490, 503, 512, 625, 632, 682, 699, 746]:
    line([(0, row), (W, row)], 4)
h = gaussian_filter(np.asarray(mask, dtype=float), 1.4) / 24
p = rng.normal(size=(H, W))
pat = (
    gaussian_filter(p, 12, mode="wrap") * 170
    + gaussian_filter(p, 2, mode="wrap") * 16
    + p * 2.9
)
base = 57 + pat + h * 4 + (np.roll(h, -2, 0) - np.roll(h, 2, 0)) * 4
save_rgb("bronze.jpg", np.stack([base * 1.14, base * 0.87 + 4, base * 0.66 + 7], 2))
save_rgb("bronze-normal.png", normalmap(h, 0.21))

# Front-to-back integration through a warped 3D density field with directional lighting.
n = 144
y, x = np.mgrid[-1 : 1 : complex(n), -1 : 1 : complex(n)]
for i in range(6):
    lattice = rng.normal(size=(40, 40, 40))
    opacity = np.zeros((n, n))
    lum = opacity.copy()
    lumps = rng.uniform(-0.40, 0.40, (8, 3))

    def field(x, y, z):
        def sample(k, a, b, c):
            return map_coordinates(
                lattice,
                [c * k + 16, b * k + 18, a * k + 14],
                order=1,
                mode="grid-wrap",
                prefilter=False,
            )

        warp = sample(2.4, x, y, z)
        a = x + 0.14 * warp
        b = y + 0.14 * sample(2.1, y, z, x)
        body = np.maximum.reduce(
            [
                0.57 - np.sqrt((a - l[0]) ** 2 + (b - l[1]) ** 2 + (z - l[2]) ** 2)
                for l in lumps
            ]
        )
        return np.maximum(
            0,
            body
            + 0.12 * sample(5, a, b, z)
            + 0.064 * sample(11, a, b, z)
            + 0.028 * sample(23, a, b, z),
        )

    for zz in np.linspace(-1, 1, 43):
        z = x * 0 + zz
        rho = field(x, y, z)
        light = np.clip(
            0.53 + 2.5 * (rho - field(x - 0.085, y - 0.12, z - 0.10)), 0.12, 1
        )
        a = 1 - np.exp(-rho * 0.65)
        lum += (1 - opacity) * a * light
        opacity += (1 - opacity) * a
    shade = np.clip(lum / np.maximum(0.001, opacity), 0, 1) * 255
    save_rgb(f"smoke-{i}.png", np.stack([shade, shade, shade, opacity * 255], 2))
w, h = 512, 128
v, u = np.mgrid[0 : 1 : complex(h), 0 : 1 : complex(w)]
bend = 0.045 * np.sin(u * 10 + v * 9)
s = v + bend
fibres = (0.5 + 0.5 * np.sin(s * 174 + 2 * np.sin(u * 11 + s * 15))) ** 6
band = (
    0.12 * np.sin(v * np.pi) ** 2
    + 0.33 * np.exp(-(((s - 0.68) / 0.17) ** 2))
    + 0.6 * np.exp(-(((s - 0.82) / 0.035) ** 2))
    + 0.25 * fibres
)
alpha = np.clip(band * np.sin(np.pi * v) ** 0.4 * np.sin(np.pi * u) ** 0.3, 0, 1)
save_rgb(
    "filament.png",
    np.stack(
        [
            255 * (0.40 + 0.60 * v),
            255 * (0.26 + 0.74 * v**2),
            255 * np.ones_like(v),
            255 * alpha,
        ],
        2,
    ),
)

"""Bake evolving density fields for the draw and separate falling smoke trails.
Coordinates in stage units. The renderer ray marches and relights these per frame."""

import gzip, json
from pathlib import Path
import numpy as np
from math import sin, cos, exp, pi

out = Path(__file__).resolve().parents[2] / "assets/showcase/volumes"


def bake(charge):
    name = "draw4" if charge else "fall4"
    start, end = (278, 334) if charge else (570, 648)
    lo = np.array([-5, 0, -4] if charge else [-9, 0, -3])
    hi = np.array([5, 4, 4] if charge else [3, 8, 4])
    size = np.array([136, 60, 104] if charge else [176, 120, 88])
    unit = size / (hi - lo)
    heads = []
    with gzip.open(out / (name + ".bin.gz"), "wb", compresslevel=4) as stream:
        for f in range(start, end + 1, 2):
            grid = np.zeros(size[::-1], np.float32)

            def puff(x, y, z, r, d):
                center = ((np.array([x, y, z]) - lo) * unit - 0.5)[::-1]
                w = unit[::-1] * r
                a = np.maximum(0, (center - 1.7 * w).astype(int))
                b = np.minimum(size[::-1], (center + 1.7 * w + 1).astype(int))
                if np.any(b <= a):
                    return
                Z, Y, X = [
                    ((np.arange(i, j) - p) / s) ** 2
                    for i, j, p, s in zip(a, b, center, w)
                ]
                q = Z[:, None, None] + Y[None, :, None] + X
                grid[tuple(slice(i, j) for i, j in zip(a, b))] += (
                    d * np.maximum(0, 1 - q * 0.35) ** 3
                )

            row = []
            if charge:
                # Packets leave the blade in staggered fans. Near packets cross the silhouette.
                for j, (ang, dist, height) in enumerate(
                    [
                        (0, 3.1, 1.42),
                        (0.55, 3, 1),
                        (0.98, 2.5, 0.6),
                        (1.67, 1.6, 0.94),
                        (2.53, 3.3, 0.8),
                        (3.05, 3.4, 1.2),
                        (4.2, 2.4, 1.55),
                        (5.51, 2.8, 1.8),
                    ]
                ):
                    rng = np.random.default_rng(981 + j)
                    for i in range(85):
                        t = max(0, f - 279 - rng.uniform(0, 7))
                        u = 1 - exp(-t / 11)
                        a = ang + 0.54 * u + rng.normal(0, 0.16)
                        d = dist * (0.24 + 0.83 * u) * rng.uniform(0.56, 1.19)
                        phase = i * 2.4 + t * 0.095
                        x = -0.37 + d * cos(a) + 0.23 * sin(phase)
                        z = 0.56 + d * sin(a) + 0.18 * cos(phase)
                        y = (
                            0.14
                            + height * rng.uniform(0.18, 1.07)
                            + 0.21 * sin(phase)
                            + t * 0.006
                        )
                        radius = rng.uniform(0.12, 0.37) * (0.56 + u * 0.8)
                        puff(x, y, z, radius, 0.17 + 0.27 * rng.random())
                        puff(
                            x + 0.13 * cos(phase),
                            y + 0.13,
                            z + 0.1 * sin(phase),
                            radius * 0.58,
                            0.24,
                        )
            else:
                # The top jets fan apart, curl over and fall at different speeds.
                for j, (dx, dy, dz, lag) in enumerate(
                    [
                        (-5.4, 5.57, -0.48, 0),
                        (-5.99, 4.96, 0.32, 1),
                        (-4.67, 4.1, 0.94, 2),
                        (-4.03, 3.48, 1.33, 0),
                        (-6.1, 1.35, 0.4, 1),
                        (-5.53, 0.56, 1.8, 2),
                        (-4.21, 0.36, 2.3, 0),
                        (-6.4, 0.84, 1.4, 1),
                        (-5.1, 1.05, 2.12, 3),
                        (-3.9, 0.47, 2.8, 2),
                    ]
                ):
                    rng = np.random.default_rng(774 + j)
                    t = max(0, f - start - lag)
                    high = j < 4
                    reach = 1 - exp(-t / 6.1)
                    for i, u in enumerate(np.linspace(0, 1, 85)):
                        v = u * reach
                        phase = 12 * v + j * 2.17 + t * 0.034
                        x = -0.45 + (dx + 0.45) * v - 0.027 * max(0, t - 17) * u
                        y = (
                            (3.31 if high else 0.69) * (1 - v)
                            + dy * v
                            + (0.85 if high else 0.24) * sin(pi * v)
                        )
                        y -= max(0, t - 12) ** 1.58 * (0.026 + 0.002 * j) * u**1.74
                        y = max(0.16, y + 0.075 * sin(phase * 1.4))
                        z = dz * v + 0.16 * sin(phase * 0.68)
                        if i == 84:
                            row.append([x, y, z])
                        r = (
                            (0.255 if high else 0.32)
                            * (1 - 0.69 * u)
                            * (0.94 + 0.27 * sin(phase * 2.5) + 0.11 * sin(phase * 6.7))
                            + 0.032
                            + 0.0024 * max(0, t - 16)
                        )
                        for _ in range(3):
                            ox, oy, oz = rng.normal(0, 0.52, 3) * r
                            puff(
                                x + ox,
                                y + oy,
                                z + oz,
                                r * rng.uniform(0.54, 1.18),
                                rng.uniform(0.21, 0.62)
                                * (0.36 + 0.64 * abs(sin(phase * 2.7)))
                                * max(0.12, 1 - t / 83),
                            )
                # Asymmetric billows join the high trails to the warmer lower lobe.
                rng = np.random.default_rng(118)
                for _ in range(290):
                    x, y, z = rng.normal(0, 1, 3)
                    u = 1 - exp(-(f - 570) / 8)
                    puff(
                        -0.33 + x * 0.72 * u - 0.34 * y * u,
                        max(0.12, (2.22 + 1.02 * y) * u),
                        z * 0.62 * u,
                        0.27 + u * rng.uniform(0.17, 0.57),
                        0.39,
                    )
                # A rolling ground bank occludes the rubble briefly. Keep it below
                # the falling fingers, which remain individually readable in silhouette.
                for i in range(360):
                    q = rng.uniform(-1, 1)
                    a = rng.uniform(0, 2 * pi)
                    k = rng.random()
                    t = max(0, f - 571)
                    u = 1 - exp(-t / 7)
                    x = (-0.68 + 2.43 * q) * u + 0.12 * sin(a + t * 0.08)
                    z = (0.96 + 1.36 * cos(a)) * u
                    y = (
                        0.19
                        + (0.24 + 0.94 * k) * (1 - 0.53 * abs(q)) * u
                        + 0.11 * sin(2 * a + t * 0.12)
                    )
                    puff(
                        x,
                        y,
                        z,
                        0.17 + u * (0.17 + 0.27 * k),
                        0.67 * max(0.08, 1 - t / 61),
                    )
                for i in range(42):
                    a = rng.uniform(0, 2 * pi)
                    u = 1 - exp(-max(0, f - 571) / 8)
                    puff(
                        (0.79 + 0.68 * cos(a)) * u,
                        (0.72 + 1.08 * rng.random()) * u,
                        (1.33 + 0.52 * sin(a)) * u,
                        0.32 + 0.19 * rng.random(),
                        0.67,
                    )
            heads.append(row)
            stream.write((255 * np.sqrt(np.clip(grid, 0, 1))).astype("u1").tobytes())
    meta = dict(
        name=name,
        size=size.tolist(),
        frames=len(heads),
        channels=1,
        encoding="sqrt",
        start=start,
        step=2,
        box=dict(min=lo.tolist(), max=hi.tolist()),
        heads=heads,
    )
    (out / (name + ".json")).write_text(json.dumps(meta, separators=(",", ":")))
    print(name, len(heads), flush=True)


if __name__ == "__main__":
    bake(True)
    bake(False)

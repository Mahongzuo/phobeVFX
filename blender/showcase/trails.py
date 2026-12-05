"""Bake filament density in world space. Run with desktop Python and NumPy.
Each swept parcel leaves small rolling lobes. The oldest tips fall first, while
the slower gas separates and disperses. Output uses the Mantaflow player format.
"""

from pathlib import Path
import numpy as np, json, gzip

out = Path(__file__).resolve().parents[2] / "assets/showcase/volumes"


def sat(t):
    return np.clip(t, 0, 1)


def bake(fall):
    name = "fall" if fall else "rise"
    lo = np.array([-9, 0, -3] if fall else [-4, 0, -2])
    hi = np.array([2, 9, 4] if fall else [3, 6, 2])
    size = np.array([144, 112, 72] if fall else [112, 96, 58])
    unit = size / (hi - lo)
    start, end, step = (570, 648, 2) if fall else (521, 571, 2)
    heads = []
    filled = []
    with gzip.open(out / (name + ".bin.gz"), "wb", compresslevel=4) as stream:
        for f in range(start, end + 1, step):
            rng = np.random.default_rng(436)
            grid = np.zeros(size[::-1], np.float32)

            def puff(p, r, d):
                xyz = ((np.asarray(p) - lo) * unit - 0.5)[::-1]
                s = (unit * r)[::-1]
                a = np.maximum(0, np.floor(xyz - 2 * s).astype(int))
                b = np.minimum(size[::-1], np.ceil(xyz + 2 * s).astype(int) + 1)
                if np.any(b <= a):
                    return
                z, y, x = [
                    ((np.arange(i, j) - p) / w) ** 2 for i, j, p, w in zip(a, b, xyz, s)
                ]
                q = z[:, None, None] + y[None, :, None] + x
                grid[tuple(slice(i, j) for i, j in zip(a, b))] += (
                    np.maximum(0, 1 - q * 0.25) ** 3 * d
                )

            row = []
            targets = (
                [
                    (-6.4, 6.3, -0.35),
                    (-7.6, 5.65, 0.25),
                    (-5.8, 4.56, 1.1),
                    (-5.05, 4.12, 1.36),
                    (-7.2, 1.14, 0.91),
                    (-6.5, 0.58, 1.9),
                    (-5.3, 0.53, 2.5),
                ]
                if fall
                else [
                    (-1.15, 3.82, 0.38),
                    (-0.06, 4.27, 0.21),
                    (-1.52, 3.46, 0.11),
                    (-2.26, 1.38, 0.57),
                    (1.43, 2.47, 0.61),
                ]
            )
            for j, (tx, ty, tz) in enumerate(targets):
                age = max(0, f - start - j % 3)
                reach = 1 - np.exp(-age / (8 if fall else 17))
                gravity = max(0, age - 10) ** 1.46 * 0.017 if fall else 0
                for i, u in enumerate(np.linspace(0, 1, 73)):
                    v = u * reach
                    phase = 11 * v + j * 2 + age * 0.042
                    if fall:
                        x = -0.55 + (tx + 0.55) * v - 0.019 * max(0, age - 22) * u
                        y = (
                            (3.45 if j < 4 else 0.72) * (1 - v)
                            + ty * v
                            + (1.12 if j < 4 else 0.32) * np.sin(v * np.pi)
                            - gravity * u**2
                        )
                        z = tz * v + 0.25 * np.sin(phase * 0.43)
                        y = max(0.19, y) + 0.105 * np.sin(phase * 1.6)
                        radius = (0.33 if j < 4 else 0.42) * (1 - 0.59 * u) * (
                            0.86 + 0.14 * np.sin(phase * 2)
                        ) + 0.024
                        density = (0.45 if j < 4 else 0.35) * max(0.05, 1 - age / 103)
                    else:
                        y = 1.04 + (ty - 1.04) * v + 0.17 * np.sin(phase * 1.4) * v
                        x = (
                            tx * v
                            + 0.24 * np.sin(phase) * v
                            + 0.14 * np.cos(phase * 0.41)
                        )
                        z = tz + 0.52 + 0.24 * np.cos(phase)
                        radius = (0.085 + 0.106 * v) * (
                            0.85 + 0.32 * np.sin(phase * 1.7)
                        )
                        density = 0.32
                    if i == 72:
                        row.append([round(float(q), 3) for q in (x, y, z)])
                    for n in range(3):
                        dx, dy, dz = rng.normal(size=3) * radius * 0.44
                        puff(
                            (x + dx, y + dy, z + dz),
                            radius * rng.uniform(0.52, 1.19),
                            density * rng.uniform(0.25, 1),
                        )
            heads.append(row)
            filled.append(round(float((grid > 0.015).mean()), 5))
            stream.write((255 * np.sqrt(sat(grid))).astype("u1").tobytes())
    meta = dict(
        name=name,
        size=size.tolist(),
        frames=len(heads),
        channels=1,
        encoding="sqrt",
        start=start,
        step=step,
        box=dict(min=lo.tolist(), max=hi.tolist()),
        filled=filled,
        heads=heads,
    )
    (out / (name + ".json")).write_text(json.dumps(meta, separators=(",", ":")))
    print(name, len(heads), max(filled), flush=True)


if __name__ == "__main__":
    bake(True)
    bake(False)

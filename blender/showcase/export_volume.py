"""Turn a Mantaflow OpenVDB cache into the 3D texture sequence the web player reads.

Used by sims.py after each bake. Writes assets/showcase/volumes/<name>.bin.gz (uint8, every
exported frame after the other, each frame in three.js texture order: x fastest, then y up,
then z toward the viewer, channels interleaved: density, then flame when the sim burns) and
<name>.json (size, frames, timing in film frames, the box in three.js axes relative to the
sim's origin on the ground).
"""

import gzip, json
import numpy as np
import openvdb as vdb
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "assets" / "showcase" / "volumes"


def grid_array(grids, name, res):
    grid = next((g for g in grids if g.name == name), None)
    arr = np.zeros(res, dtype=np.float32)
    if grid is not None:
        grid.copyToArray(arr, ijk=(0, 0, 0))
    return arr


def export(name, cache, res, centre, size, sim_frames, film_start, film_step, fire):
    """res: cells along Blender x, y, z. centre/size: the domain in Blender axes.
    sim_frames: cache frames to export. film_start/film_step: when they play."""
    OUT.mkdir(parents=True, exist_ok=True)
    frames = []
    for n in sim_frames:
        path = Path(cache) / "data" / f"fluid_data_{n:04d}.vdb"
        if not path.exists():
            raise SystemExit(f"{name}: cache frame {n} is missing ({path})")
        grids = vdb.readAll(str(path))[0]
        chans = [grid_array(grids, "density", res)]
        if fire:
            chans.append(
                np.maximum(
                    grid_array(grids, "flame", res),
                    0.36 * np.maximum(grid_array(grids, "heat", res), 0),
                )
            )
        frames.append(chans)
    # Scale by the 99.5th percentile of the voxels that hold something: a thin ring of smoke is
    # a fraction of a percent of the grid, so a percentile over all voxels is zero.
    peak = []
    for c in range(len(frames[0])):
        values = np.concatenate([f[c][f[c] > 1e-3] for f in frames])
        peak.append(float(np.percentile(values, 99.5)) if values.size else 0.0)
    if peak[0] < 1e-3:
        raise SystemExit(
            f"{name}: the cache holds no smoke (largest density {max(float(f[0].max()) for f in frames):.2g})"
        )
    filled = [float((f[0] > 0.02 * peak[0]).mean()) for f in frames]
    out = []
    for f in frames:
        # Blender [x, y, z] -> three.js texture [z3 = -y, y3 = z, x3 = x], channels last.
        chans = [
            np.sqrt(np.clip(c / max(p, 1e-6), 0, 1)).transpose(1, 2, 0)[::-1]
            for c, p in zip(f, peak)
        ]
        out.append((np.stack(chans, axis=-1) * 255 + 0.5).astype(np.uint8))
    data = np.stack(out)
    with gzip.open(OUT / f"{name}.bin.gz", "wb", compresslevel=6) as fh:
        fh.write(data.tobytes())
    cx, cy, cz = centre
    sx, sy, sz = size
    meta = {
        "encoding": "sqrt",
        "name": name,
        "size": [res[0], res[2], res[1]],
        "frames": len(out),
        "channels": len(frames[0]),
        "start": film_start,
        "step": film_step,
        "box": {
            "min": [cx - sx / 2, cz - sz / 2, -(cy + sy / 2)],
            "max": [cx + sx / 2, cz + sz / 2, -(cy - sy / 2)],
        },
        "peak": [round(p, 4) for p in peak],
        "filled": [round(v, 4) for v in filled],
    }
    (OUT / f"{name}.json").write_text(json.dumps(meta, separators=(",", ":")), "utf8")
    print(
        f"{name}: {len(out)} frames of {meta['size']} x {meta['channels']} channels, {data.nbytes / 1e6:.1f} MB raw, "
        f"{(OUT / (name + '.bin.gz')).stat().st_size / 1e6:.1f} MB on disk; peak {meta['peak']}; "
        f"filled first/most/last {filled[0]:.3f}/{max(filled):.3f}/{filled[-1]:.3f}",
        flush=True,
    )
    return meta

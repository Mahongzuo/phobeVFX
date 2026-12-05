"""Fit the showcase camera to the reference film.

  python blender/showcase/camera_solve.py            fit and write assets/showcase/camera.json
  blender -P blender/showcase/camera_solve.py        load camera.json beside the reference film

The fit needs NumPy and SciPy. Marks come from reference/anchors.json: screen positions, as
fractions of the frame, of points whose place in the world is known or shared between frames.
Each anchor frame has an orbit camera (azimuth, elevation, distance, ground target, field of
view) with no roll. The actors' ground positions and sizes are shared by every frame.
"""
import json, math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEST = ROOT / "assets" / "showcase" / "camera.json"
FRAMES, FPS, ASPECT = 836, 60, 16 / 9
BELL_R, BELL_H = 1.28, 3.065  # crown top; fracture_vat.py lifts the bell 0.075 so the scalloped lip rests on the ground
CASTER_H, SWORD_H = 1.84, 1.94
# Elevation in degrees where the frame itself shows it: the ground sigil's ellipse at f214,
# the low time-stop angle, and the steep closing view of the cracked floor.
ELEVATION = {200: 24.3, 214: 24.7, 440: 27.0, 532: 11.0, 606: 22.0, 652: 32.0, 700: 40.0, 790: 40.0}
# The opening is a locked-off shot, so f20 shares the camera fitted at f160.
SHARED = {20: 160}
# The time stop is a close wide-angle shot; these anchors may leave the shared field of view.
FREE_FOV = {532, 606, 652}
# Shot keys as (frame, anchor frame to copy, optional tweaks). Holds and whip pans are
# written here; everything between keys is a monotone cubic.
KEYS = [
    (0, 160, {}), (184, 160, {}), (200, 200, {}), (214, 214, {}), (230, 230, {}), (276, 276, {}), (320, 320, {}),
    (326, 320, {}), (334, 334, {}), (350, 350, {}), (360, 360, {}), (372, 372, {}), (387, 387, {}),
    (395, 387, {"dist": 0.94}), (440, 440, {}), (464, 440, {}), (475, 532, {"dist": 1.06}),
    (532, 532, {}), (567, 532, {"dist": 0.955}), (572, 532, {"dist": 0.93}), (606, 606, {}),
    (652, 652, {}), (700, 700, {}), (790, 790, {}), (835, 790, {"dist": 1.012}),
]


def camera_axes(az, el, dist, tx, tz):
    ce, se = math.cos(el), math.sin(el)
    back = (ce * math.sin(az), se, ce * math.cos(az))
    pos = (tx + dist * back[0], dist * back[1], tz + dist * back[2])
    right = (math.cos(az), 0.0, -math.sin(az))
    up = (-se * math.sin(az), ce, -se * math.cos(az))
    return pos, right, up, back


def project(cam, fov, p):
    pos, right, up, back = cam
    d = [p[i] - pos[i] for i in range(3)]
    x = sum(d[i] * right[i] for i in range(3))
    y = sum(d[i] * up[i] for i in range(3))
    z = -sum(d[i] * back[i] for i in range(3))
    t = math.tan(math.radians(fov) / 2)
    return 0.5 + 0.5 * x / (z * t * ASPECT), 0.5 - 0.5 * y / (z * t)


def world_points(cam, marks, caster=1.0, sword=1.0):
    """Where each named mark sits in the world for one camera."""
    pos, right, up, back = cam
    flat = math.hypot(back[0], back[2])
    toward = (back[0] / flat, 0.0, back[2] / flat)
    near, s0, s1, s2, c0 = marks["near"], marks["sword0"], marks["sword1"], marks["sword2"], marks["caster0"]
    far = (-near[0], -near[1])

    def bell(c, prefix):
        x, z = c
        return {prefix + "Base": (x, 0, z), prefix + "Top": (x, BELL_H, z),
                prefix + "L": (x - BELL_R * right[0], 0.08, z - BELL_R * right[2]),
                prefix + "R": (x + BELL_R * right[0], 0.08, z + BELL_R * right[2]),
                prefix + "Front": (x + BELL_R * toward[0], 0, z + BELL_R * toward[2])}

    out = {}
    out.update(bell(near, "near"))
    out.update(bell(far, "far"))
    whole = bell((0, 0), "bell")
    out.update({"bellBase": whole["bellBase"], "bellTop": whole["bellTop"], "lipL": whole["bellL"],
                "lipR": whole["bellR"], "lipFront": whole["bellFront"]})
    out.update({"casterFeet": (0, 0, 0), "casterHead": (0, CASTER_H * caster, 0), "pile": (0, 0, 0),
                "caster0Feet": (c0[0], 0, c0[1]), "caster0Head": (c0[0], CASTER_H * caster, c0[1])})
    for name, (x, z) in (("sword0", s0), ("sword1", s1), ("sword2", s2)):
        out[name + "Feet"] = (x, 0, z)
        out[name + "Head"] = (x, SWORD_H * sword, z)
        out[name + "Mid"] = (x, SWORD_H * sword * (0.35 if name != "sword2" else 0.5), z)
    return out


def solve():
    import numpy as np
    from scipy.interpolate import PchipInterpolator
    from scipy.optimize import least_squares

    anchors = {int(k): v for k, v in json.loads((ROOT / "reference" / "anchors.json").read_text("utf8")).items()}
    frames = sorted(f for f in anchors if f not in SHARED)
    G = 13  # shared values ahead of the per-anchor cameras

    def unpack(v):
        marks = {"near": v[1:3], "sword0": v[3:5], "sword1": v[5:7], "sword2": v[7:9], "caster0": v[11:13]}
        cams = {f: v[G + 6 * i:G + 6 + 6 * i] for i, f in enumerate(frames)}
        return v[0], marks, cams, v[9], v[10]

    def residuals(v):
        fov0, marks, cams, caster, sword = unpack(v)
        out = []
        for f in anchors:
            az, el, dist, tx, tz, fov = cams[SHARED.get(f, f)]
            cam = camera_axes(az, el, dist, tx, tz)
            world = world_points(cam, marks, caster, sword)
            for name, (x, y) in anchors[f].items():
                sx, sy = project(cam, fov, world[name])
                if x is not None:
                    out.append((sx - x) * ASPECT)
                if y is not None:
                    out.append(sy - y)
        for f in frames:
            if f in ELEVATION:
                out.append(0.35 * (cams[f][1] - math.radians(ELEVATION[f])))
            out.append((0.0004 if f in FREE_FOV else 0.05) * (cams[f][5] - fov0))
        # The bell alone cannot show an orbit or a dolly, so neighbouring anchors share
        # their azimuth and distance unless the marks say otherwise.
        for a, b in zip(frames, frames[1:]):
            out.append(0.1 * (cams[b][0] - cams[a][0]))
            if a > 150 and b < 450:
                out.append(0.1 * (cams[b][1] - cams[a][1]))
            out.append(0.01 * math.log(cams[b][2] / cams[a][2]))
        # Lens and distance trade against each other; the half-bells' size ratio is the only
        # perspective cue in the long shots, so keep the lens near what it alone suggests.
        out.append(0.003 * (fov0 - 25))
        return np.array(out)

    start = [28, -1.6, 2.0, 6.0, 3.0, 3.0, 0.6, -5.0, -3.5, 1.4, 1.1, -0.5, 0.5]
    low = [18, -8, -8, -20, -20, -20, -20, -30, -30, 1.0, 1.0, -4, -4]
    high = [60, 8, 8, 20, 20, 20, 20, 30, 30, 1.7, 1.3, 4, 4]
    for f in frames:
        close = 460 < f < 580
        start += [0.15, math.radians(ELEVATION.get(f, 27)), 9 if close else 26, 0.5, 0.2, 60 if close else 28]
        low += [-1.2, math.radians(6), 3, -25, -25, 18]
        high += [1.2, math.radians(75), 80, 25, 25, 80]
    fit = least_squares(residuals, start, bounds=(low, high), loss="soft_l1", f_scale=0.01, max_nfev=6000)
    fov0, marks, cams, caster, sword = unpack(fit.x)
    worst = []
    for f in anchors:
        az, el, dist, tx, tz, fov = cams[SHARED.get(f, f)]
        cam = camera_axes(az, el, dist, tx, tz)
        world = world_points(cam, marks, caster, sword)
        for name, (x, y) in anchors[f].items():
            sx, sy = project(cam, fov, world[name])
            d = math.hypot((sx - x) if x is not None else 0, ((sy - y) if y is not None else 0) / ASPECT)
            worst.append((round(d, 4), f, name))
    worst.sort(reverse=True)
    print("shared field of view %.2f, caster scale %.3f, swordsman scale %.3f" % (fov0, caster, sword))
    for name, p in marks.items():
        print("%-7s x %.2f z %.2f" % (name, p[0], p[1]))
    for f in frames:
        az, el, dist, tx, tz, fov = cams[f]
        print("f%-4d azimuth %6.1f elevation %5.1f distance %6.2f target %6.2f %6.2f fov %5.1f" %
              (f, math.degrees(az), math.degrees(el), dist, tx, tz, fov))
    print("mean offset %.4f of frame width, worst %s" % (sum(w[0] for w in worst) / len(worst), worst[:5]))

    # Monotone cubic through the shot keys, sampled at every frame.
    ks = np.array([k[0] for k in KEYS], dtype=float)
    rows = []
    for _, source, tweak in KEYS:
        az, el, dist, tx, tz, fov = cams[source]
        rows.append([az, el, dist * tweak.get("dist", 1), tx, tz, fov])
    curve = PchipInterpolator(ks, np.array(rows), axis=0)
    samples = []
    for f in range(FRAMES):
        az, el, dist, tx, tz, fov = curve(min(f, ks[-1]))
        pos, right, up, back = camera_axes(az, el, dist, tx, tz)
        samples.append([round(float(v), 4) for v in (*pos, tx, 0.0, tz, fov)])
    DEST.parent.mkdir(parents=True, exist_ok=True)
    data = {"fps": FPS, "aspect": round(ASPECT, 5),
            "scale": {"caster": round(float(caster), 3), "swordsman": round(float(sword), 3)},
            "marks": {k: [round(float(v[0]), 3), round(float(v[1]), 3)] for k, v in marks.items()},
            "fit": {"mean_offset": round(sum(w[0] for w in worst) / len(worst), 4), "worst_offset": worst[0][0],
                    "anchors": sorted(anchors)},
            "frames": samples}
    DEST.write_text(json.dumps(data, separators=(",", ":")), "utf8")
    print(DEST)


def blender_check():
    """Camera, bell stand-in and the reference film as the camera background."""
    import bpy
    from mathutils import Vector

    data = json.loads(DEST.read_text("utf8"))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps, scene.frame_start, scene.frame_end = FPS, 0, FRAMES - 1
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    cam_data = bpy.data.cameras.new("Solved camera")
    cam_data.sensor_fit = "VERTICAL"
    cam = bpy.data.objects.new("Solved camera", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    # Three.js is Y up; Blender is Z up: (x, y, z) -> (x, -z, y).
    for f, (px, py, pz, tx, ty, tz, fov) in enumerate(data["frames"]):
        eye, aim = Vector((px, -pz, py)), Vector((tx, -tz, ty))
        cam.location = eye
        cam.rotation_euler = (aim - eye).to_track_quat("-Z", "Y").to_euler()
        cam_data.angle_y = math.radians(fov)
        cam.keyframe_insert("location", frame=f)
        cam.keyframe_insert("rotation_euler", frame=f)
        cam_data.keyframe_insert("lens", frame=f)
    bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=BELL_R, radius2=0.9, depth=2.58, location=(0, 0, 1.29))
    bpy.context.object.name = "Bell stand-in"
    bpy.context.object.display_type = "WIRE"
    bpy.ops.mesh.primitive_plane_add(size=40)
    bpy.context.object.display_type = "WIRE"
    for name, (x, z) in data["marks"].items():
        o = bpy.data.objects.new(name, None)
        o.location = (x, -z, 0)
        o.empty_display_type = "SINGLE_ARROW"
        o.empty_display_size = 1.9
        scene.collection.objects.link(o)
    first = ROOT / "reference" / "frames" / "f0000.jpg"
    if first.exists():
        clip = bpy.data.images.load(str(first))
        clip.source = "SEQUENCE"
        cam_data.show_background_images = True
        bg = cam_data.background_images.new()
        bg.image = clip
        bg.image_user.frame_duration = FRAMES
        bg.image_user.frame_start = 0
        bg.image_user.frame_offset = -1
        bg.image_user.use_auto_refresh = True
        bg.alpha = 0.6
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "blender" / "showcase" / "camera-check.blend"))


if __name__ == "__main__":
    try:
        import bpy  # noqa: F401  Only present when Blender runs this file.
    except ImportError:
        solve()
    else:
        blender_check()

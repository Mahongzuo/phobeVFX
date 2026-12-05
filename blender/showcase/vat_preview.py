"""Render the baked shard animation through the solved camera, for checking against the film.

  blender -b --factory-startup --python-exit-code 1 -P blender/showcase/vat_preview.py -- 394,416,440

Reads assets/showcase/bell-shards.glb, bell-vat.bin.gz, bell-vat.json and camera.json exactly as
the web player does (three.js axes), and writes reference/vat/fNNNN.png at 640x360. Plain
shading only: this shows where the pieces are, not how they are lit.
"""
import bpy, gzip, json, sys
import numpy as np
from math import radians
from mathutils import Vector, Quaternion
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SHOW = ROOT / "assets" / "showcase"
OUT = ROOT / "reference" / "vat"
OUT.mkdir(parents=True, exist_ok=True)
frames = [int(v) for v in sys.argv[sys.argv.index("--") + 1].split(",")]

meta = json.loads((SHOW / "bell-vat.json").read_text("utf8"))
if not meta["passed"]:
    raise SystemExit("bell-vat.json is marked as failed: " + "; ".join(meta["problems"]))
vat = np.frombuffer(gzip.open(SHOW / "bell-vat.bin.gz").read(), dtype=np.float32).reshape(meta["frames"], meta["pieces"], 8)
camera = json.loads((SHOW / "camera.json").read_text("utf8"))

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(SHOW / "bell-shards.glb"))
scene = bpy.context.scene
missing = [n for n in meta["names"] if n not in bpy.data.objects]
if missing:
    raise SystemExit(f"{len(missing)} pieces named in bell-vat.json are not in bell-shards.glb, e.g. {missing[:5]}")
pieces = [bpy.data.objects[n] for n in meta["names"]]
for o in bpy.data.objects:
    if o.type == "MESH" and o not in pieces:
        o.hide_render = True  # halves, cuts and fissures belong to other beats
for i, o in enumerate(pieces):
    o.rotation_mode = "QUATERNION"
    o.color = (0.55, 0.36, 0.2, 1) if i < meta["shards"] else (0.1, 0.9, 1.0, 1)

bpy.ops.mesh.primitive_plane_add(size=400)
bpy.context.object.color = (0.1, 0.09, 0.1, 1)
cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.sensor_fit = "VERTICAL"
cam.data.clip_end = 500
cam.rotation_mode = "QUATERNION"

# The engine enum under-reports what is installed, so the name is tried rather than looked up;
# a wrong name raises a TypeError that lists the valid ones.
scene.render.engine = "BLENDER_WORKBENCH"
scene.display.shading.light = "STUDIO"
scene.display.shading.color_type = "OBJECT"
scene.display.shading.show_shadows = True
scene.render.resolution_x, scene.render.resolution_y = 640, 360
scene.render.image_settings.file_format = "PNG"


def blender(x, y, z):
    """three.js position to Blender."""
    return Vector((x, -z, y))


for f in frames:
    row = vat[min(max(f - meta["start"], 0), meta["frames"] - 1)]
    for o, (x, y, z, shown, qx, qy, qz, qw) in zip(pieces, row.tolist()):
        o.location = blender(x, y, z)
        o.rotation_quaternion = Quaternion((qw, qx, -qz, qy))
        o.scale = (shown,) * 3
        o.hide_render = shown == 0
    px, py, pz, tx, ty, tz, fov = camera["frames"][f]
    cam.location = blender(px, py, pz)
    cam.rotation_quaternion = (blender(tx, ty, tz) - cam.location).to_track_quat("-Z", "Y")
    cam.data.angle_y = radians(fov)
    scene.render.filepath = str(OUT / f"f{f:04d}.png")
    bpy.ops.render.render(write_still=True)
    print("rendered", f, flush=True)

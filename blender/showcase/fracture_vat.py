"""Fracture the bell, simulate its three breaks and write the vertex animation data.

  blender -b --factory-startup --python-exit-code 1 -P blender/showcase/fracture_vat.py

Writes assets/showcase/bell-shards.glb (rest pose: shards, crown, the plates and chips left
after the detonation, the two summoning halves, slash cuts and fissures), assets/showcase/bell-vat.bin.gz (per frame and piece:
position, scale, quaternion as float32 in three.js axes) and bell-vat.json, and saves the
simulated scene as blender/showcase/Fracture.blend.

Frames are film frames at 60 fps. Bodies are steered by making them animated for two frames
and moving them by one frame of the wanted velocity; Bullet keeps that velocity on release,
provided the move is not on the first step after the world's start frame (see START).

The script ends with checks measured on the baked data against the film and exits with an
error when one fails, so a broken bake cannot be mistaken for a finished one.
"""
import bpy, bmesh, gzip, json, math, random
import numpy as np
from math import sin, cos, pi
from mathutils import Vector, Quaternion
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
A = ROOT / "assets"
OUT = A / "showcase"
OUT.mkdir(parents=True, exist_ok=True)
solved = json.loads((OUT / "camera.json").read_text("utf8"))
marks, film_camera = solved["marks"], solved["frames"]
rng = random.Random(2607)

# In the film the bell is already split and sinking on frame 394, so the shards are released on 392.
# The simulation starts 8 frames before that. Measured: a kick on the first step after the
# rigid body world's start frame leaves the bodies with 2% of its velocity; 8 frames in, 100%.
START, SHATTER, LANCE, STOP, DETONATE, END = 384, 392, 466, 475, 568, 700
STOP_SCALE = 0.045
# Shards collide as slightly shrunken copies of themselves: the hulls of neighbouring curved
# plates overlap by centimetres at full size, and the solver turns that into an upward hop
# (measured: +0.95 m/s mean upward speed and a 0.2 rise above the bell's top at full size).
HULL_SCALE = 0.9
# Stronger than real gravity: under 20 the bell is down 24 frames after it breaks, as in the film.
GRAVITY = 20
# Remains left after the detonation: plates and chips.
PLATES, CHIPS = 75, 200


def world(x, z, y=0.0):
    """three.js ground position to Blender."""
    return Vector((x, -z, y))


NEAR = world(*marks["near"])

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 60
scene.frame_start, scene.frame_end = START, END


def mat(name, col, metal=0, rough=0.45):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*col, 1)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    for k, v in [("Base Color", (*col, 1)), ("Metallic", metal), ("Roughness", rough)]:
        p.inputs[k].default_value = v
    return m


bronze = mat("Hammered bronze", (0.18, 0.085, 0.047), 0.65)
for path, socket in [("bronze.jpg", "Base Color"), ("bronze-normal.png", "Normal")]:
    nt = bronze.node_tree
    im = nt.nodes.new("ShaderNodeTexImage")
    im.image = bpy.data.images.load(str(A / path))
    output = im.outputs["Color"]
    if socket == "Normal":
        im.image.colorspace_settings.name = "Non-Color"
        n = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(output, n.inputs[1])
        output = n.outputs[0]
    nt.links.new(output, next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED").inputs[socket])
gold = mat("Old gilding", (0.56, 0.32, 0.085), 0.77, 0.3)
edge = mat("Polished brass", (0.83, 0.54, 0.19), 0.69, 0.26)
dark = mat("Oxidised metal", (0.062, 0.045, 0.045), 0.58)
iron = mat("Fracture interior", (0.05, 0.19, 0.2), 0.55, 0.32)
jade = mat("Glazed turquoise", (0.036, 0.30, 0.30), 0.6)
crystal = mat("Crystal", (0.05, 0.62, 0.7), 0.2, 0.18)


def mesh(name, vs, fs, mats, indices=None):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vs, [], fs)
    data.update()
    ob = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(ob)
    for m in mats:
        data.materials.append(m)
    if indices:
        for f, i in zip(data.polygons, indices):
            f.material_index = i
    return ob


def solid(m):
    o = bpy.context.object
    o.data.materials.append(m)
    return o


def oval(p, s, m):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, location=p)
    o = solid(m)
    o.scale = s
    for f in o.data.polygons:
        f.use_smooth = True
    return o


def rod(a, b, r, s, m, n=10):
    a, b = Vector(a), Vector(b)
    v = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=n, radius1=r, radius2=s, depth=v.length, location=(a + b) / 2)
    o = solid(m)
    o.rotation_euler = v.to_track_quat("Z", "Y").to_euler()
    return o


def taper(pts, widths, m):
    return [rod(a, b, r, s, m, 8) for a, b, r, s in zip(pts, pts[1:], widths, widths[1:])]


def join(name, obs, pivot=None):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    o = bpy.context.object
    o.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if pivot is not None:
        bpy.context.scene.cursor.location = pivot
        bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    else:
        bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")
    return o


# The lathed profile is the one used by blender/build_assets.py, so the shards, the halves and
# the arena's bell share a surface and its chased bands.
levels = [0, 0.13, 0.23, 0.38, 0.49, 1.10, 1.20, 1.32, 1.88, 2.00, 2.12, 2.24, 2.44, 2.58]
radii = [1.28, 1.29, 1.22, 1.17, 1.14, 1.01, 1.045, 1.0, 0.91, 0.94, 0.96, 0.90, 0.69, 0.31]
THICK = 0.085
# The scalloped lip dips 0.073 below the profile's zero. The bell is lifted so its lowest points
# rest on the ground; otherwise the bottom ring starts inside the ground collider and the
# solver throws the whole bell upward on release. camera_solve.py's BELL_H includes this.
LIFT = 0.075


def clip(poly, nx, ny, limit):
    out = []
    for a, b in zip(poly, poly[1:] + poly[:1]):
        da = a[0] * nx + a[1] * ny - limit
        db = b[0] * nx + b[1] * ny - limit
        if da <= 0:
            out.append(a)
        if (da < 0) != (db < 0):
            t = da / (da - db)
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return out


def surface(p, inside=False, lift=1.0):
    u, z = p
    l = next((i for i in range(len(levels) - 1) if z < levels[i + 1]), len(levels) - 2)
    t = (z - levels[l]) / (levels[l + 1] - levels[l])
    r = (radii[l] * (1 - t) + radii[l + 1] * t - (THICK if inside else 0)) * lift
    h = z + 0.085 * cos(8 * u) * max(0, 1 - z / 0.38) + 0.012 + LIFT
    return (r * cos(u), r * sin(u), h)


# Seeds: broad plates everywhere, then pairs straddling the four sword cuts on the side that
# faces the camera, so the cracks follow the blade and leave slivers beside it.
FRONT = -pi / 2
CUTS = [((FRONT - 0.9, 0.55), (FRONT + 0.8, 2.15)), ((FRONT + 0.95, 0.5), (FRONT - 0.7, 2.2)),
        ((FRONT - 1.5, 1.5), (FRONT + 1.5, 1.15)), ((FRONT + 0.15, 0.3), (FRONT - 0.2, 2.4))]
# The film's bell breaks into heavy plates 0.5 to 0.9 across with few slivers (frames 404-440,
# and 40 to 60 shards in view while time is stopped), so the plates are broad and the cut
# lines add only a handful of narrower pieces.
seeds = [((i + rng.uniform(0.14, 0.86)) * 2 * pi / 11, (j + rng.uniform(0.1, 0.9)) * 2.58 / 4)
         for j in range(4) for i in range(11)]
for (u0, z0), (u1, z1) in CUTS:
    length = math.hypot(u1 - u0, z1 - z0)
    nx, nz = -(z1 - z0) / length, (u1 - u0) / length
    count = int(length / 0.42)
    for i in range(count):
        t = (i + rng.uniform(0.2, 0.8)) / count
        gap = rng.uniform(0.07, 0.13)
        for side in (-1, 1):
            seeds.append((u0 + (u1 - u0) * t + side * gap * nx, min(2.5, max(0.06, z0 + (z1 - z0) * t + side * gap * nz))))
seeds = [(u % (2 * pi), z) for u, z in seeds]

pieces = []
fissure_vs, fissure_fs = [], []
for idx, (u, z) in enumerate(seeds):
    poly = [(u - pi, 0), (u + pi, 0), (u + pi, 2.58), (u - pi, 2.58)]
    for x0, y in seeds:
        for x in (x0 - 2 * pi, x0, x0 + 2 * pi):
            if abs(x - u) + abs(y - z) < 1e-6:
                continue
            poly = clip(poly, x - u, y - z, (x * x + y * y - u * u - z * z) / 2)
    if len(poly) < 3:
        continue
    vs, uvs, fs, ii, lookup = [], [], [], [], {}

    def vertex(p, inside):
        key = (round(p[0], 7), round(p[1], 7), inside)
        if key not in lookup:
            lookup[key] = len(vs)
            vs.append(surface(p, inside))
            uvs.append((p[0] / (2 * pi), p[1] / 2.58))
        return lookup[key]

    def face_(polygon, material):
        face = list(dict.fromkeys(polygon))
        if len(face) > 2:
            fs.append(face)
            ii.append(material)

    for l, (bottom, top) in enumerate(zip(levels, levels[1:])):
        strip = clip(clip(poly, 0, -1, -bottom), 0, 1, top)
        if len(strip) < 3:
            continue
        for k in range(math.floor(min(p[0] for p in strip) * 8), math.ceil(max(p[0] for p in strip) * 8)):
            patch = clip(clip(strip, -1, 0, -k / 8), 1, 0, (k + 1) / 8)
            if len(patch) < 3:
                continue
            face_([vertex(p, False) for p in patch], 1 if l in (0, 2, 6, 9) else 0)
            face_([vertex(p, True) for p in reversed(patch)], 2)
    for a, b in zip(poly, poly[1:] + poly[:1]):
        dx, dy = b[0] - a[0], b[1] - a[1]
        length = math.hypot(dx, dy)
        if length < 1e-6:
            continue
        cuts = {0, 1}
        if abs(dx) > 1e-6:
            cuts.update((k / 8 - a[0]) / dx for k in range(-60, 110) if 0 < (k / 8 - a[0]) / dx < 1)
        if abs(dy) > 1e-6:
            cuts.update((h - a[1]) / dy for h in levels if 0 < (h - a[1]) / dy < 1)
        cuts = sorted(cuts)
        for t0, t1 in zip(cuts, cuts[1:]):
            q = (a[0] + t0 * dx, a[1] + t0 * dy)
            r = (a[0] + t1 * dx, a[1] + t1 * dy)
            face_([vertex(q, False), vertex(q, True), vertex(r, True), vertex(r, False)], 2)
            if 0.03 < (q[1] + r[1]) / 2 < 2.55:
                k = len(fissure_vs)
                for p in (q, r):
                    for sign in (-1, 1):
                        fissure_vs.append(surface((p[0] - sign * 0.008 * dy / length, p[1] + sign * 0.008 * dx / length), lift=1.009))
                fissure_fs.append((k, k + 1, k + 3, k + 2))
    if not fs:
        continue
    o = mesh(f"P{len(pieces):03}", vs, fs, [bronze, gold, iron], ii)
    layer = o.data.uv_layers.new(name="Chased frieze")
    for f in o.data.polygons:
        for li in f.loop_indices:
            layer.data[li].uv = uvs[o.data.loops[li].vertex_index]
        if f.material_index != 2:
            f.use_smooth = True
    center = sum((Vector(v) for v in vs), Vector()) / len(vs)
    for v in o.data.vertices:
        v.co -= center
    o.location = center
    pieces.append(o)

fissures = mesh("Fissures", fissure_vs, fissure_fs, [jade])
# Slash cuts: thin strips riding just above the bronze, with the run of the cut in U.
cut_vs, cut_fs, cut_uv = [], [], []
for c, ((u0, z0), (u1, z1)) in enumerate(CUTS):
    length = math.hypot(u1 - u0, z1 - z0)
    nx, nz = -(z1 - z0) / length, (u1 - u0) / length
    steps = int(length / 0.04)
    base = len(cut_vs)
    for i in range(steps + 1):
        t = i / steps
        w = 0.03 * (0.25 + 0.75 * sin(pi * t) ** 0.5)
        for side in (-1, 1):
            p = (u0 + (u1 - u0) * t + side * w * nx, min(2.56, max(0.02, z0 + (z1 - z0) * t + side * w * nz)))
            cut_vs.append(surface(p, lift=1.014))
            cut_uv.append((t, (side + 1) / 2 * 0.24 + c * 0.25))
    for i in range(steps):
        k = base + i * 2
        cut_fs.append((k, k + 1, k + 3, k + 2))
cuts_ob = mesh("Cuts", cut_vs, cut_fs, [jade])
layer = cuts_ob.data.uv_layers.new(name="Cut")
for f in cuts_ob.data.polygons:
    for li in f.loop_indices:
        layer.data[li].uv = cut_uv[cuts_ob.data.loops[li].vertex_index]

before = set(bpy.context.collection.objects)
for side in [-1, 1]:
    pts = [(side * 0.56, 0, 2.39), (side * 0.47, 0, 2.64), (side * 0.35, 0.02, 2.90), (side * 0.18, 0.025, 2.99), (0, 0, 2.85)]
    taper(pts, [0.13, 0.14, 0.115, 0.095, 0.075], dark)
    taper([(side * 0.5, -0.07, 2.56), (side * 0.38, -0.1, 2.79), (side * 0.18, -0.08, 2.92)], [0.034, 0.048, 0.012], edge)
    oval((side * 0.42, -0.035, 2.66), (0.16, 0.14, 0.13), gold)
    rod((side * 0.43, 0, 2.68), (side * 0.62, 0.04, 2.87), 0.07, 0.005, dark)
crown = join(f"P{len(pieces):03}", [o for o in bpy.context.collection.objects if o not in before], (0, 0, 2.68))
crown.location.z += LIFT
pieces.append(crown)
shard_count = len(pieces)

# The two summoning halves: every piece cut by one plane through the axis, facing the near site.
bpy.context.view_layer.update()
normal = NEAR.normalized()
for name, keep_positive in (("HalfNear", True), ("HalfFar", False)):
    parts = []
    for part in pieces:
        bm = bmesh.new()
        bm.from_mesh(part.data)
        bm.transform(part.matrix_world)
        cut = bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces), plane_co=(0, 0, 0),
                                     plane_no=normal, dist=1e-6, clear_outer=not keep_positive, clear_inner=keep_positive)
        cap = [e for e in cut["geom_cut"] if isinstance(e, bmesh.types.BMEdge) and e.is_valid and e.is_boundary]
        mats = list(part.data.materials)
        if iron not in mats:
            mats.append(iron)
        if cap:
            for f in bmesh.ops.holes_fill(bm, edges=cap)["faces"]:
                f.material_index = mats.index(iron)
        if bm.faces:
            data = bpy.data.meshes.new(name + " section")
            for m in mats:
                data.materials.append(m)
            bm.to_mesh(data)
            ob = bpy.data.objects.new(name + " section", data)
            bpy.context.collection.objects.link(ob)
            parts.append(ob)
        bm.free()
    join(name, parts, (0, 0, 0))

# What the cloud uncovers after the detonation (film frames 630-700, unchanged from the moment
# they can be seen): a clump of translucent cyan plates about 4.5 across where the bell stood,
# plainly pieces of its wall, many of them on edge or leaning, and small chips strewn out to
# about 8. They are posed, not simulated: plates dropped as rigid bodies slide apart and end
# flat (measured: no centre above 0.25), which is not what the film shows, and nothing of
# their fall can be seen through the cloud. They have scale 0 in the animation data until the
# detonation frame and one fixed pose after it.
plates, plate_normal = [], {}
broad = sorted(pieces[:-1], key=lambda o: -max(v.co.length for v in o.data.vertices))[:len(pieces) * 6 // 10]
for i, source in enumerate(rng.choices(broad, k=PLATES)):
    data = source.data.copy()
    data.name = f"K{i:03}"
    shrink = rng.uniform(0.55, 1.15)
    for v in data.vertices:
        v.co *= shrink
    data.materials.clear()
    data.materials.append(crystal)
    for f in data.polygons:
        f.material_index = 0
    ob = bpy.data.objects.new(f"K{i:03}", data)
    bpy.context.collection.objects.link(ob)
    plates.append(ob)
    plate_normal[ob.name] = Vector((source.location.x, source.location.y, 0)).normalized()
chips = []
for i in range(CHIPS):
    bm = bmesh.new()
    size = 0.04 + 0.12 * rng.random() ** 2
    long = size * rng.uniform(1.3, 3.2)
    flat = size * rng.uniform(0.25, 0.7)
    ring = [Vector((size * cos(a + rng.uniform(-0.3, 0.3)), flat * sin(a) * rng.uniform(0.6, 1), rng.uniform(-0.2, 0.2) * long))
            for a in (0, pi * 0.5, pi, pi * 1.5)]
    pts = ring + [Vector((0, 0, long * 0.5)), Vector((rng.uniform(-0.3, 0.3) * size, 0, -long * 0.5))]
    for p in pts:
        bm.verts.new(p)
    bmesh.ops.convex_hull(bm, input=bm.verts)
    data = bpy.data.meshes.new(f"C{i:03}")
    bm.to_mesh(data)
    bm.free()
    data.materials.append(crystal)
    ob = bpy.data.objects.new(f"C{i:03}", data)
    bpy.context.collection.objects.link(ob)
    chips.append(ob)
remains = plates + chips
bodies = pieces + remains


def reach(o):
    return max(v.co.length for v in o.data.vertices)


def settle(o, turn, sink):
    """Give the object this rotation and rest its lowest point `sink` below the ground."""
    o.rotation_quaternion = turn
    o.location.z = sink * -1 - min((turn @ v.co).z for v in o.data.vertices)


Z = Vector((0, 0, 1))
plate_tilt = {}
for o in plates:
    # The film's clump is about 6.4 wide across the picture and half as deep.
    a, r = rng.uniform(0, 2 * pi), 3.4 * rng.random() ** 1.3
    o.rotation_mode = "QUATERNION"
    o.location = (r * cos(a) + 0.3, 0.55 * r * sin(a), 0)
    # Three in ten lie nearly flat, four lean, three stand on edge; more stand near the middle.
    pick = rng.random() + 0.25 * max(0, 1 - r / 1.2)
    tilt = rng.uniform(0, 20) if pick < 0.3 else rng.uniform(25, 60) if pick < 0.7 else rng.uniform(60, 88)
    flat = Quaternion(Z, rng.uniform(0, 2 * pi)) @ plate_normal[o.name].rotation_difference(Z)
    lean = Quaternion(Vector((cos(a), sin(a), 0)), math.radians(tilt))
    # Standing plates are sunk a little, as if driven into the ground; a mound of a few layers
    # in the middle carries the ones on top.
    settle(o, Quaternion(Z, rng.uniform(0, 2 * pi)) @ lean @ flat, rng.uniform(0.02, 0.07) if tilt > 60 else rng.uniform(0, 0.02))
    if r < 0.9 and tilt < 60:
        o.location.z += rng.uniform(0, 0.35)
    plate_tilt[o.name] = tilt
for o in chips:
    a, r = rng.uniform(0, 2 * pi), 0.6 + 8.0 * rng.random() ** 1.5
    o.rotation_mode = "QUATERNION"
    o.location = (r * cos(a), r * sin(a), 0)
    # A chip's thin axis is its local Y; a quarter turn about X lays it flat.
    settle(o, Quaternion(Z, rng.uniform(0, 2 * pi)) @ Quaternion(Vector((1, 0, 0)), math.radians(90 + rng.uniform(-18, 18))), 0)
remains_pose = {o.name: (o.location.copy(), o.rotation_quaternion.copy()) for o in remains}
remains_top = max((q @ v.co).z + p.z for o in plates for p, q in [remains_pose[o.name]] for v in o.data.vertices)
remains_low = min((q @ v.co).z + p.z for o in remains for p, q in [remains_pose[o.name]] for v in o.data.vertices)

for o in bodies:
    o.rotation_mode = "QUATERNION"

bpy.ops.export_scene.gltf(filepath=str(OUT / "bell-shards.glb"), export_format="GLB", export_extras=False,
                          export_apply=False, export_yup=True)

# --- Rigid bodies ---------------------------------------------------------------------
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, -1))
ground = bpy.context.object
ground.name = "Ground"
ground.scale = (900, 900, 2)  # wide enough that nothing thrown by the detonation runs off the edge
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.62, location=(0, 0, 0.75))
core = bpy.context.object
core.name = "Caster stand-in"
core.scale = (1, 1, 1.25)
bpy.ops.rigidbody.world_add()
rbw = scene.rigidbody_world
rbw.substeps_per_frame = 12
rbw.solver_iterations = 24
# Hulls of neighbouring curved plates overlap by a few millimetres; with split impulse that
# overlap is pushed apart without turning into velocity.
rbw.use_split_impulse = True
rbw.point_cache.frame_start, rbw.point_cache.frame_end = START, END
scene.gravity = (0, 0, -GRAVITY)
for o in pieces:  # after the export, so the file holds the shards at full size
    o.scale = (HULL_SCALE,) * 3


def add_body(o, kind, shape):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.rigidbody.object_add(type=kind)
    o.rigid_body.collision_shape = shape
    # The evaluated deform mesh is not available for script-built meshes in background mode,
    # which leaves the hull without vertices; the original mesh always is.
    o.rigid_body.mesh_source = "BASE"
    return o.rigid_body


for o, shape in ((ground, "BOX"), (core, "CONVEX_HULL")):
    rb = add_body(o, "PASSIVE", shape)
    rb.friction, rb.restitution = 0.9, 0.05
for o in pieces:
    rb = add_body(o, "ACTIVE", "CONVEX_HULL")
    rb.mass = min(4.0, max(0.05, (2 * reach(o)) ** 3 * 2.4))
    rb.friction, rb.restitution = 0.9, 0.05
    rb.linear_damping, rb.angular_damping = 0.08, 0.45
    rb.use_margin, rb.collision_margin = True, 0.004
    rb.kinematic = True

dg = bpy.context.evaluated_depsgraph_get()


def pose(o):
    m = o.evaluated_get(dg).matrix_world
    return m.translation.copy(), m.to_quaternion()


def hold(obs):
    for o in obs:
        p, q = pose(o)
        o.rigid_body.kinematic = True
        o.location, o.rotation_quaternion = p, q


def kick(obs, velocity):
    """One frame of travel; the next frame releases the bodies with that velocity."""
    for o in obs:
        v, w = velocity(o)
        o.location = o.location + v / 60
        if w.length > 1e-6:
            o.rotation_quaternion = Quaternion(w.normalized(), w.length / 60) @ o.rotation_quaternion


def release(obs):
    for o in obs:
        o.rigid_body.kinematic = False


def rand_vec(scale):
    return Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))) * scale


def shatter(o):
    # The heavy cut comes down from the camera's upper right: the lower wall opens outward, the
    # upper wall caves in onto the caster, and one shard in eight is thrown clear. The film's
    # heap is a mound about two bells wide with plates leaning on the figure in its middle; a
    # purely outward break leaves a ring with an empty centre.
    p = o.location
    out = Vector((p.x, p.y, 0))
    out = out.normalized() if out.length > 1e-4 else Vector((1, 0, 0))
    front = max(0.0, -out.y)
    high = p.z / 2.7
    thrown = rng.random() < 0.12
    if thrown:
        speed = rng.uniform(3.5, 6.5)
    elif high > 0.55:
        speed = -rng.uniform(0.3, 2.2)
    else:
        speed = rng.uniform(0.4, 2.0) + 0.8 * front * rng.random()
    lift = rng.uniform(1, 4) if thrown else rng.uniform(-0.3, 0.6)
    # The blade travels toward the camera's left, and the film's heap reaches about 3.2 to the
    # left of the caster and 2 to the right.
    sweep = Vector((-2.4, 0.3, 0)) * (0.3 + 0.7 * high) * rng.random()
    v = out * speed + sweep + Vector((0, 0, lift))
    return v, rand_vec(5.5)


def blast(o):
    # The lance passes through the pile. Time stops 8 frames later, and by frame 490 the film's
    # shards already hang across the whole picture, about 7 to either side of the pile, so the
    # throw is fast. The camera is then only about 9 from the pile, on the +z side (Blender -y),
    # and the film has shards beside and beyond the pile and a few low ones in front, none
    # near the lens: the throw is wide across the picture, mostly away from the camera, and
    # most shards get only part of it.
    share = rng.random() ** 0.7
    v = Vector((rng.uniform(-50, 50), rng.uniform(-22, 45), rng.uniform(2, 28))) * share
    return v, rand_vec(9)


def detonate(o):
    p = o.location
    # Never downward: at these speeds a shard driven at the ground is pushed 0.4 into it.
    out = Vector((p.x, p.y, max(0.15, p.z - 1.0)))
    out = out.normalized()
    v = out * rng.uniform(14, 46) + Vector((-6, 0, 5)) * rng.random()
    return v, rand_vec(14)


steps = {
    SHATTER - 1: lambda: kick(pieces, shatter), SHATTER: lambda: release(pieces),
    LANCE: lambda: hold(pieces), LANCE + 1: lambda: kick(pieces, blast), LANCE + 2: lambda: release(pieces),
    DETONATE - 1: lambda: hold(pieces), DETONATE: lambda: kick(pieces, detonate),
    DETONATE + 1: lambda: release(pieces),
}
count = END - START + 1
data = np.zeros((count, len(bodies), 8), dtype=np.float32)


def row(p, q, shown):
    # Blender (x, y, z) -> three.js (x, z, -y); the same change of basis on the rotation.
    return (p.x, p.z, -p.y, shown, q.x, q.z, -q.y, q.w)


for f in range(START, END + 1):
    if f in steps:
        steps[f]()
    rbw.time_scale = STOP_SCALE if STOP <= f < DETONATE else 1.0
    scene.frame_set(f)
    for i, o in enumerate(pieces):
        data[f - START, i] = row(*pose(o), 1.0)
    if f % 50 == 0:
        print("frame", f, flush=True)
for i, o in enumerate(remains):
    p, q = remains_pose[o.name]
    data[:, shard_count + i] = row(p, q, 0.0)
    data[DETONATE - START:, shard_count + i, 3] = 1.0

upright = np.array([plate_tilt[o.name] > 50 for o in plates])

# --- Checks against the film -----------------------------------------------------------
# A bake that breaks these has exploded, fallen through the ground or drifted from what the
# film shows; the animation data is marked as failed and the script exits with an error.
velocity = np.diff(data[:, :, :3], axis=0) * 60
speed = np.linalg.norm(velocity, axis=2)
shards = slice(0, shard_count)
plate, chip = slice(shard_count, shard_count + PLATES), slice(shard_count + PLATES, None)
left = slice(shard_count, None)
radius = np.hypot(data[:, :, 0], data[:, :, 2])
problems = []


def frame(f):
    return f - START


def spread_of(values, percents=(50, 90, 100)):
    return [round(float(v), 3) for v in np.percentile(values, percents)]


meta_names = [o.name for o in bodies]
measured = {
    "rest_height": [round(float(data[0, shards, 1].min()), 3), round(float(data[0, shards, 1].max()), 3)],
    "pile_height_at_lance": round(float(data[frame(LANCE) - 1, shards, 1].max()), 3),
    "pile_radius_at_lance": spread_of(radius[frame(LANCE) - 1, shards]),
    "stop_height": spread_of(data[frame(STOP) + 40, shards, 1], (5, 50, 95)),
    "stop_radius": spread_of(radius[frame(STOP) + 40, shards], (5, 50, 95)),
    "stop_drift": round(float(np.linalg.norm(data[frame(DETONATE) - 2, shards, :3] - data[frame(STOP) + 2, shards, :3], axis=1).mean()), 3),
    "plate_radius": spread_of(radius[-1, plate]),
    "plate_clump_top": round(float(remains_top), 3),
    "plates_upright": round(float(upright.mean()), 3),
    "chip_radius": spread_of(radius[-1, chip]),
    "remains_lowest_point": round(float(remains_low), 3),
}

# The bell must not rise on release, which is what colliders that start inside each other
# cause, and it must keep the kick it was given.
hop = float(velocity[frame(SHATTER):frame(SHATTER) + 4, shards, 1].mean(axis=1).max())
rest_dir = data[0, shards][:, [0, 2]] / np.maximum(1e-6, radius[0, shards, None])
kicked = (velocity[frame(SHATTER) - 2, shards][:, [0, 2]] * rest_dir).sum(axis=1)
after = (velocity[frame(SHATTER) + 1, shards][:, [0, 2]] * rest_dir).sum(axis=1)
kept = float((kicked * after).sum() / (kicked * kicked).sum())  # the kick is inward for some, so project rather than average
if kept < 0.7:
    problems.append(f"shards keep only {kept:.0%} of their outward kick after release")
rise = float(data[frame(SHATTER):frame(LANCE), shards, 1].max() - data[0, shards, 1].max())
if hop > 0.3:
    problems.append(f"shards move upward at {hop:.2f} m/s on average after release; colliders are pushing the bell up")
if rise > 0.4:
    problems.append(f"a shard rises {rise:.2f} above the bell's top during the collapse")
if speed[frame(SHATTER) + 1, shards].max() > 13:
    problems.append(f"shards leave the bell at {speed[frame(SHATTER) + 1, shards].max():.1f} m/s; the kick allows about 11")
collapsed = float(np.median(data[frame(416), shards, 1]))
if collapsed > 0.7:
    problems.append(f"median shard is still {collapsed:.2f} high on frame 416; the film's bell is down by then")
if measured["pile_height_at_lance"] > 2.2:
    problems.append(f"pile is {measured['pile_height_at_lance']} high when the lance arrives")
if np.median(speed[frame(440), shards]) > 0.5 or np.percentile(speed[frame(LANCE) - 3, shards], 90) > 0.5:
    problems.append(f"pile is not still: median {np.median(speed[frame(440), shards]):.2f} m/s on frame 440, "
                    f"90th percentile {np.percentile(speed[frame(LANCE) - 3, shards], 90):.2f} m/s before the lance")
spread = measured["pile_radius_at_lance"]
if not (1.0 < spread[0] < 2.2 and 2.0 < spread[1] < 3.8 and spread[2] < 6.5):
    problems.append(f"pile radius 50/90/100% is {spread}; the film's is about 1.5 / 2.8 / 4.5")
if data[:, :, 1].min() < -0.3:
    problems.append(f"a body is {data[:, :, 1].min():.2f} below the ground")
norms = np.linalg.norm(data[:, :, 4:], axis=2)
if abs(norms - 1).max() > 1e-3:
    problems.append(f"rotations are not unit quaternions (length {norms.min():.4f} to {norms.max():.4f})")
width = float(np.ptp(data[-1, plate, 0]))
depth = float(np.ptp(data[-1, plate, 2]))
measured["plate_clump_width_depth"] = [round(width, 2), round(depth, 2)]
if not (5.4 < width < 7.4 and 0.4 < depth / width < 0.7):
    problems.append(f"the plate clump is {width:.1f} wide and {depth:.1f} deep; the film's is about 6.4 by 3.3")
# While time is stopped the camera is close; a shard near the lens fills the picture.
lens = np.array([sample[:3] for sample in film_camera[STOP:DETONATE]], dtype=np.float32)
gap = np.linalg.norm(data[frame(STOP):frame(DETONATE), shards, :3] - lens[:, None, :], axis=2)
measured["stop_nearest_to_camera"] = round(float(gap.min()), 2)
if gap.min() < 2.5:
    f_near, i_near = np.unravel_index(gap.argmin(), gap.shape)
    problems.append(f"{meta_names[i_near]} passes {gap.min():.2f} from the camera on frame {STOP + f_near}; the film has no shard near the lens")
measured["stop_shards_off_ground"] = int((data[frame(520), shards, 1] > 0.3).sum())
if not 0.6 < measured["plate_clump_top"] < 1.3:
    problems.append(f"the plate clump's top is at {measured['plate_clump_top']}; the film's stands close to 1 high")
if measured["plates_upright"] < 0.3:
    problems.append(f"{measured['plates_upright']:.0%} of the plates stand steeper than 50 degrees; the film shows many")
strewn = measured["chip_radius"]
if not (4.0 < strewn[1] < 8.5):
    problems.append(f"chip radius 50/90/100% is {strewn}; the film's reach about 8")
if measured["remains_lowest_point"] < -0.1:
    problems.append(f"a plate or chip reaches {measured['remains_lowest_point']} below the ground")
if np.abs(np.diff(data[frame(DETONATE):, left], axis=0)).max() > 0:
    problems.append("remains move after the detonation; the film's do not")

print(json.dumps(measured, indent=1))
print("pieces", len(bodies), "shards", shard_count, "plates", PLATES, "chips", CHIPS, "frames", count)
print("outward kick kept %.0f%% | mean vertical speed after release %.2f | rise above top %.2f | median height f416 %.2f"
      % (kept * 100, hop, rise, collapsed))
print("median shard height:", {f: round(float(np.median(data[frame(f), shards, 1])), 2) for f in (392, 398, 404, 410, 416, 426, 440)})
print("shard speed 50/90%:", {f: np.round(np.percentile(speed[frame(f), shards], [50, 90]), 2).tolist() for f in (416, 430, 440, 450, 462)})
with gzip.open(OUT / "bell-vat.bin.gz", "wb", compresslevel=6) as fh:
    fh.write(data.tobytes())
meta = {"passed": not problems, "problems": problems,
        "start": START, "frames": count, "pieces": len(bodies), "shards": shard_count, "plates": PLATES, "chips": CHIPS,
        "names": [o.name for o in bodies], "floats": 8,
        "beats": {"shatter": SHATTER, "lance": LANCE, "stop": STOP, "detonate": DETONATE},
        "check": measured}
(OUT / "bell-vat.json").write_text(json.dumps(meta, separators=(",", ":")), "utf8")
if problems:
    raise SystemExit("bake failed its checks:\n  " + "\n  ".join(problems))
for im in bpy.data.images:
    if im.filepath:
        im.pack()
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "blender" / "showcase" / "Fracture.blend"))

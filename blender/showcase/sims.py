"""Simulate the film's smoke, fire and explosion with Mantaflow and export them for the web.

  blender -b --factory-startup --python-exit-code 1 -P blender/showcase/sims.py            (all)
  blender -b --factory-startup --python-exit-code 1 -P blender/showcase/sims.py -- blast ink

Each sim is baked in its own empty scene around its own origin on the ground (the player puts
it at the right mark), cached as OpenVDB under blender/showcase/cache/<name>/, and exported by
export_volume.py to assets/showcase/volumes/. Scene frames are film frames at 60 fps, counted
from 1 at the sim's first film frame.
"""

import bpy, sys, time, shutil, random
from math import pi, sin, cos
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import export_volume

rng = random.Random(815)


def domain(
    name,
    size,
    res,
    frames,
    vorticity=0.5,
    dissolve=0,
    heat=1.0,
    floor=True,
    centre_x=0.0,
):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 60
    scene.frame_start, scene.frame_end = 1, frames
    centre = (centre_x, 0, size[2] / 2)
    bpy.ops.mesh.primitive_cube_add(size=1, location=centre)
    dom = bpy.context.object
    dom.name = "Domain"
    dom.scale = size
    d = dom.modifiers.new("Fluid", "FLUID")
    d.fluid_type = "DOMAIN"
    d = d.domain_settings
    d.domain_type = "GAS"
    d.resolution_max = res
    d.use_adaptive_domain = False
    d.vorticity = vorticity
    d.beta = heat
    d.use_collision_border_bottom = floor
    if dissolve:
        d.use_dissolve_smoke = True
        d.dissolve_speed = dissolve
        d.use_dissolve_smoke_log = False
    cache = HERE / "cache" / "v2" / name
    cache.mkdir(parents=True, exist_ok=True)
    d.cache_directory = str(cache)
    d.cache_data_format = "OPENVDB"
    d.cache_type = "ALL"
    d.cache_frame_start, d.cache_frame_end = 1, frames
    return dom, d, centre, cache


def flow(
    ob,
    kind,
    on,
    density=1.0,
    heat=1.0,
    fuel=1.0,
    normal=0.0,
    push=(0, 0, 0),
    carry=0.0,
    subframes=0,
):
    """Make the object an emitter that is on for the scene frames on[0]..on[1]."""
    f = ob.modifiers.new("Fluid", "FLUID")
    f.fluid_type = "FLOW"
    f = f.flow_settings
    f.flow_type = kind
    f.flow_behavior = "INFLOW"
    f.flow_source = "MESH"
    f.density, f.temperature, f.fuel_amount = density, heat, fuel
    f.surface_distance = 1.0
    f.use_initial_velocity = True
    f.velocity_normal, f.velocity_coord, f.velocity_factor = normal, push, carry
    f.subframes = subframes
    for frame, value in ((on[0] - 1, False), (on[0], True), (on[1] + 1, False)):
        if frame >= 0:
            f.use_inflow = value
            f.keyframe_insert("use_inflow", frame=frame)
    return ob


def band(radius, height, z):
    """A ring wall with outward normals: smoke leaves it radially."""
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=48,
        radius=radius,
        depth=height,
        end_fill_type="NOTHING",
        location=(0, 0, z),
    )
    return bpy.context.object


def ball(radius, at):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=16, ring_count=8, radius=radius, location=at
    )
    return bpy.context.object


def fly(ob, keys):
    for frame, at in keys:
        ob.location = at
        ob.keyframe_insert("location", frame=frame)
    for fc in (
        ob.animation_data.action.fcurves
        if hasattr(ob.animation_data.action, "fcurves")
        else []
    ):
        for k in fc.keyframe_points:
            k.interpolation = "LINEAR"


from plumes import builders

SIMS = builders(domain, flow, ball, fly)
wanted = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else list(SIMS)
unknown = [n for n in wanted if n not in SIMS]
if unknown:
    raise SystemExit(f"unknown sims {unknown}; there are {list(SIMS)}")
total = 0
for name in wanted:
    began = time.time()
    (dom, d, centre, cache), fire, film_start, film_step, sim_frames = SIMS[name]()
    bpy.context.view_layer.objects.active = dom
    result = bpy.ops.fluid.bake_all()
    # The resolution Mantaflow chose is only on the evaluated object.
    baked = (
        dom.evaluated_get(bpy.context.evaluated_depsgraph_get())
        .modifiers["Fluid"]
        .domain_settings
    )
    res = tuple(baked.domain_resolution)
    if 0 in res:
        raise SystemExit(f"{name}: Mantaflow reports resolution {res}")
    print(
        f"{name}: baked {bpy.context.scene.frame_end} frames at {res} in {time.time() - began:.0f} s ({result})",
        flush=True,
    )
    meta = export_volume.export(
        name,
        cache,
        res,
        centre,
        tuple(dom.scale),
        list(sim_frames),
        film_start,
        film_step,
        fire,
    )
    total += (
        meta["frames"]
        * meta["channels"]
        * meta["size"][0]
        * meta["size"][1]
        * meta["size"][2]
    )
print(f"done: {len(wanted)} sims, {total / 1e6:.0f} MB of voxels", flush=True)

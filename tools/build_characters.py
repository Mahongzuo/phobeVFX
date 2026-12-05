"""Build skinned runtime GLBs from the supplied, textured static meshes."""

import argparse
import os
import io
import json
import struct
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial.transform import Rotation

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "Characters" / "GameReady"
TYPES = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
DTYPES = {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}


def glb_read(path):
    with path.open("rb") as f:
        f.seek(12)
        n, _ = struct.unpack("<I4s", f.read(8))
        doc = json.loads(f.read(n))
        f.read(8)
        return doc, f.read()


def read_array(doc, data, index):
    a = doc["accessors"][index]
    view = doc["bufferViews"][a["bufferView"]]
    k = TYPES[a["type"]]
    dtype = np.dtype(DTYPES[a["componentType"]])
    return np.ndarray(
        (a["count"], k),
        dtype,
        data,
        view.get("byteOffset", 0) + a.get("byteOffset", 0),
        (view.get("byteStride", k * dtype.itemsize), dtype.itemsize),
    ).copy()


class GameGLB:
    def __init__(self):
        self.data = bytearray()
        self.doc = {
            "asset": {"version": "2.0", "generator": "Bellfall character tools"},
            "scene": 0,
            "scenes": [{"nodes": [0]}],
            "nodes": [],
            "meshes": [],
            "materials": [],
            "images": [],
            "textures": [],
            "accessors": [],
            "bufferViews": [],
        }

    def blob(self, data):
        self.data.extend(bytes((-len(self.data)) % 4))
        views = self.doc["bufferViews"]
        views.append(
            {"buffer": 0, "byteOffset": len(self.data), "byteLength": len(data)}
        )
        self.data.extend(data)
        return len(views) - 1

    def attr(self, data, kind, component=5126, limits=False, normalized=False):
        arr = np.asarray(data, dtype=DTYPES[component]).reshape(-1, TYPES[kind])
        a = {
            "bufferView": self.blob(arr.tobytes()),
            "type": kind,
            "componentType": component,
            "count": len(arr),
        }
        if limits:
            a.update(min=arr.min(0).tolist(), max=arr.max(0).tolist())
        if normalized:
            a["normalized"] = True
        self.doc["accessors"].append(a)
        return len(self.doc["accessors"]) - 1

    def save(self, path):
        self.data.extend(bytes((-len(self.data)) % 4))
        self.doc["buffers"] = [{"byteLength": len(self.data)}]
        header = json.dumps(self.doc, separators=(",", ":")).encode()
        header += b" " * ((-len(header)) % 4)
        with path.open("wb") as f:
            f.write(
                struct.pack(
                    "<4sIII4s",
                    b"glTF",
                    2,
                    28 + len(header) + len(self.data),
                    len(header),
                    b"JSON",
                )
            )
            f.write(header)
            f.write(struct.pack("<I4s", len(self.data), b"BIN\0"))
            f.write(self.data)


def smooth(value, lo, hi):
    u = np.clip((value - lo) / (hi - lo), 0, 1)
    return u * u * (3 - 2 * u)


def landmarks(phoebe):
    # Normalized character-space landmarks. +Z faces the camera and +X is anatomical left.
    front = 0.065 if phoebe else 0.012
    torso = [
        ("Hips", None, (0, 0.265, front)),
        ("Spine", "Hips", (0, 0.335, front)),
        ("Spine1", "Spine", (0, 0.397, front)),
        ("Spine2", "Spine1", (0, 0.463, front)),
        ("Neck", "Spine2", (0, 0.552, front)),
        ("Head", "Neck", (0, 0.581, front)),
        ("HeadTop_End", "Head", (0, 0.976, 0)),
    ]
    for side, sign in [("Left", 1), ("Right", -1)]:
        arm = (
            [
                (0.063, 0.499, 0.061),
                (0.124, 0.507, 0.063),
                (0.224, 0.493, 0.066),
                (0.323, 0.486, 0.078),
            ]
            if phoebe
            else [
                (0.048, 0.536, 0.006),
                (0.102, 0.519, 0.003),
                (0.151, 0.470, 0.008),
                (0.199, 0.440, 0.015),
            ]
        )
        leg = (
            [
                (0.059, 0.267, 0.055),
                (0.060, 0.151, 0.067),
                (0.057, 0.056, 0.057),
                (0.057, 0.025, 0.116),
                (0.057, 0.022, 0.138),
            ]
            if phoebe
            else [
                (0.066, 0.258, -0.009),
                (0.066, 0.135, -0.003),
                (0.065, 0.049, -0.012),
                (0.065, 0.027, 0.032),
                (0.065, 0.023, 0.064),
            ]
        )
        for points, names, parent in [
            (arm, ["Shoulder", "Arm", "ForeArm", "Hand"], "Spine2"),
            (leg, ["UpLeg", "Leg", "Foot", "ToeBase", "Toe_End"], "Hips"),
        ]:
            for pt, suffix in zip(points, names):
                bone = side + suffix
                torso.append((bone, parent, (sign * pt[0], pt[1], pt[2])))
                parent = bone
    return torso


def surface_graph(pos, faces):
    unique, inv = np.unique(pos.round(6), axis=0, return_inverse=True)
    ids = inv[faces]
    i = ids.ravel()
    j = np.roll(ids, -1, axis=1).ravel()
    graph = coo_matrix(
        (np.ones(len(i)), (i, j)), shape=(len(unique), len(unique))
    ).tocsr()
    graph = graph + graph.T
    graph.data[:] = 1
    lengths = graph.tocoo()
    metric = coo_matrix(
        (
            np.linalg.norm(unique[lengths.row] - unique[lengths.col], axis=1),
            (lengths.row, lengths.col),
        ),
        shape=graph.shape,
    ).tocsr()
    return unique, inv, graph, metric


def trace_arms(unique, inv, graph, metric, shoulder, bottom, top, anchor_x, falloff):
    arm = np.zeros(len(inv))
    for side in [-1, 1]:
        candidate = (
            (side * unique[:, 0] > shoulder)
            & (unique[:, 1] > bottom)
            & (unique[:, 1] < top)
        )
        pts = unique[candidate]
        _, labels = connected_components(graph[candidate][:, candidate], directed=False)
        fingertip = labels[np.argmax(side * pts[:, 0])]
        on_arm = np.zeros(len(unique), dtype=bool)
        on_arm[candidate] = labels == fingertip
        # Extend the rigid arm zone through the armpit along the surface.
        # Distances in model space make the gradient independent of triangle density.
        anchors = np.flatnonzero(
            on_arm & (side * unique[:, 0] > anchor_x)
        )
        distance = dijkstra(metric, directed=False, indices=anchors, min_only=True)
        attach = 1 - smooth(distance, 0, falloff)
        arm = np.maximum(arm, attach[inv])
    return arm


def skin(pos, faces, spec, phoebe):
    x, y, z = pos.T
    side_x = np.abs(x)
    names = [j[0] for j in spec]
    weights = np.zeros((len(pos), len(names)))

    def region(name, value):
        weights[:, names.index(name)] += value

    head = smooth(y, 0.542 if phoebe else 0.548, 0.588 if phoebe else 0.599)
    if phoebe:
        back = 1 - smooth(z, -0.135, -0.045)
        outside = smooth(side_x, 0.110, 0.175) * (1 - smooth(z, 0.010, 0.065))
        head = np.maximum(head, np.maximum(back, outside) * smooth(y, 0.235, 0.315))
    region("Head", head)
    # Cut the welded mesh at each shoulder and trace the component containing the
    # farthest fingertip. Hair, coat hems and fingers overlap in front view.
    unique, inv, graph, metric = surface_graph(pos, faces)
    shoulder = 0.095 if phoebe else 0.11
    arm = trace_arms(unique, inv, graph, metric, shoulder, 0.30,
                     0.61 if phoebe else 0.575, 0.148 if phoebe else 0.135,
                     0.084 if phoebe else 0.073)
    # Give the traced arm priority where the hair overlaps the sleeves in projection.
    weights[:, names.index("Head")] = head * (1 - arm)
    arms = arm
    rest = (1 - head) * (1 - arm)
    leg_share = 1 - smooth(y, 0.199 if phoebe else 0.186, 0.264 if phoebe else 0.255)
    legs = rest * leg_share
    chest = rest * (1 - leg_share)
    trunk = chest
    for name, a, b in [
        ("Hips", 0.299, 0.362),
        ("Spine", 0.362, 0.42),
        ("Spine1", 0.428, 0.479),
        ("Spine2", 0.521, 0.56),
    ]:
        higher = smooth(y, a, b)
        region(name, trunk * (1 - higher))
        trunk = trunk * higher
    region("Neck", trunk)
    for side, share in [
        ("Left", smooth(x, -0.007, 0.007)),
        ("Right", 1 - smooth(x, -0.007, 0.007)),
    ]:
        part = arms * share
        for suffix, level, span in [
            ("Shoulder", 0.126 if phoebe else 0.104, 0.024),
            ("Arm", 0.227 if phoebe else 0.158, 0.032),
            ("ForeArm", 0.327 if phoebe else 0.201, 0.020),
        ]:
            outer = smooth(side_x, level - span, level + span)
            region(side + suffix, part * (1 - outer))
            part = part * outer
        region(side + "Hand", part)
        part = legs * share
        for suffix, level, span in [
            ("UpLeg", 0.147 if phoebe else 0.137, 0.028),
            ("Leg", 0.054, 0.019),
        ]:
            upper = smooth(y, level - span, level + span)
            region(side + suffix, part * upper)
            part = part * (1 - upper)
        toe = smooth(z, 0.097 if phoebe else 0.014, 0.138 if phoebe else 0.060) * (
            1 - smooth(y, 0.033, 0.052)
        )
        region(side + "Foot", part * (1 - toe))
        region(side + "ToeBase", part * toe)
    # All seam duplicates share the same continuous fields. An unweighted
    # neighbour average would move the weights across tiny edges on the cuffs.
    return pack_weights(weights)


def pack_weights(w):
    idx = np.argsort(-w, axis=1)[:, :4]
    v = np.take_along_axis(w, idx, axis=1)
    v /= v.sum(1, keepdims=True)
    quant = np.round(v * 65535).astype("i4")
    quant[:, 0] += 65535 - quant.sum(1)
    return idx, quant


def florolo_landmarks():
    # Fractions of Florolo's full height, measured in the normalized bind mesh.
    joints = [
        ("Hips", None, (0, .302, .043)),
        ("Spine", "Hips", (0, .365, .044)),
        ("Spine1", "Spine", (0, .425, .045)),
        ("Spine2", "Spine1", (0, .486, .045)),
        ("Neck", "Spine2", (0, .551, .055)),
        ("Head", "Neck", (0, .579, .063)),
        ("HeadTop_End", "Head", (0, .976, 0)),
    ]
    for side, sign in [("Left", 1), ("Right", -1)]:
        for parent, chain in [
            ("Spine2", [("Shoulder", .065, .522, .046),
                        ("Arm", .13, .518, .047), ("ForeArm", .220, .493, .048),
                        ("Hand", .299, .467, .048)]),
            ("Hips", [("UpLeg", .067, .297, .043), ("Leg", .067, .158, .053),
                      ("Foot", .063, .054, .039), ("ToeBase", .063, .025, .090),
                      ("Toe_End", .063, .020, .117)]),
        ]:
            for suffix, x, y, z in chain:
                name = side + suffix
                joints.append((name, parent, (sign * x, y, z)))
                parent = name
    return joints


def florolo_weights(pos, faces, spec):
    unique, inv, graph, metric = surface_graph(pos, faces)
    _, uy, uz = unique.T
    x, y, z = pos.T

    def component_at(mask, seed_scores):
        _, labels = connected_components(graph[mask][:, mask], directed=False)
        result = np.zeros(len(unique), dtype=bool)
        result[mask] = labels == labels[np.argmax(seed_scores[mask])]
        return result[inv]

    # The hair, skirt and limbs belong to a single welded mesh. Horizontal
    # cuts isolate the free ends from the overlapping skin underneath.
    hair = component_at((uy > .32) & (uy < .58), -uz)
    legs = component_at(uy < .33, -uy)
    arms = trace_arms(unique, inv, graph, metric, .112, .375, .57, .167, .091)
    head = np.maximum(smooth(y, .548, .582), hair) * (1 - arms)
    body = np.maximum(0, 1 - arms - head)
    # Let the skirt hem follow each thigh partly, with a broad blend at centre.
    lower = body * np.where(legs, 1 - smooth(y, .245, .325),
                            .60 * (1 - smooth(y, .215, .330)))
    trunk = body - lower
    weights = np.zeros((len(pos), len(spec)))
    index = {name: i for i, (name, _, _) in enumerate(spec)}

    weights[:, index["Head"]] = head
    for name, lo, hi in [("Hips", .326, .387), ("Spine", .388, .45),
                         ("Spine1", .452, .506), ("Spine2", .525, .566)]:
        above = smooth(y, lo, hi)
        weights[:, index[name]] = trunk * (1 - above)
        trunk = trunk * above
    weights[:, index["Neck"]] = trunk
    left_leg = np.where(legs, smooth(x, -.013, .013), smooth(x, -.107, .107))
    for side, arm_share, leg_share in [
        ("Left", x > 0, left_leg), ("Right", x <= 0, 1 - left_leg)
    ]:
        part = arms * arm_share
        for suffix, centre, span in [("Shoulder", .130, .028), ("Arm", .220, .029),
                                     ("ForeArm", .299, .020)]:
            outer = smooth(np.abs(x), centre - span, centre + span)
            weights[:, index[side + suffix]] = part * (1 - outer)
            part = part * outer
        weights[:, index[side + "Hand"]] = part
        part = lower * leg_share
        for suffix, centre, span in [("UpLeg", .158, .032), ("Leg", .054, .019)]:
            upper = smooth(y, centre - span, centre + span)
            weights[:, index[side + suffix]] = part * upper
            part = part * (1 - upper)
        toes = smooth(z, .079, .112) * (1 - smooth(y, .032, .054))
        weights[:, index[side + "Foot"]] = part * (1 - toes)
        weights[:, index[side + "ToeBase"]] = part * toes
    return weights


def rotations(name, phoebe, t):
    def gate(a, b, c, d):
        return smooth(t, a, b) * (1 - smooth(t, c, d))

    idle = np.sin(t * 2.4)
    cast = gate(0.27, 0.80, 2.4, 2.87)
    release = gate(6.91, 7.39, 9.64, 9.86)
    prep = gate(4.36, 5.12, 5.42, 5.69)
    dash = gate(5.37, 5.63, 7.29, 7.58)
    cut = np.sin((t - 5.52) * 10.4) * dash
    held = gate(7.89, 8.12, 9.67, 10.58)
    if name == "Head":
        return (
            1.7 * idle - 7 * (prep if phoebe else cast),
            5 * np.sin(t * 1.6) + 6 * cut,
            2 * idle,
        )
    if name == "Spine1":
        return (
            (2 + 7 * dash) if phoebe else -5 * cast,
            (11 * cut - 8 * prep) if phoebe else 6 * cast,
            2 * idle,
        )
    if name == "Spine2":
        return (
            (3 * prep + 4 * held) if phoebe else -4 * release,
            8 * cut if phoebe else -5 * cast,
            0,
        )
    side = 1 if name.startswith("Left") else -1
    suffix = name.removeprefix("Left").removeprefix("Right")
    if suffix == "Shoulder":
        return (
            0,
            side * (-4 * idle + 3 * cut),
            side * (2 * idle + 3 * (dash if phoebe else cast)),
        )
    if suffix == "Arm":
        if not phoebe:
            return (
                -4 * cast,
                -side * (7 + 16 * cast),
                side * (-13 + 1.6 * idle + 49 * cast + 31 * release),
            )
        if side < 0:
            return (
                6 * prep - 18 * cut,
                20 + 19 * prep + 32 * dash - 30 * cut + 26 * held,
                53 - 38 * prep - 41 * dash + 46 * cut - 33 * held,
            )
        return (5 * dash, -12 - 13 * dash, -53 + 18 * dash + 13 * cut + 12 * held)
    if suffix == "ForeArm":
        if not phoebe:
            return (-3 * cast, -side * (8 + 23 * cast + 9 * release), side * (6 * cast))
        return (
            side * 6 * cut,
            -side * (16 + 24 * prep + 18 * dash + 13 * cut + 9 * held),
            side * 7 * cut,
        )
    if suffix == "Hand" and side < 0 and phoebe:
        return (-13 + 21 * prep + 34 * cut, 12 * cut, 8 * held)
    if suffix == "UpLeg":
        return (
            side * (2 + 19 * dash + 9 * cut) if phoebe else side * (1 + 4 * cast),
            0,
            side * (-4 - 3 * dash),
        )
    if suffix == "Leg":
        return (
            3 + 11 * dash * (1 + side * np.sin(t * 10)) if phoebe else 3 + 5 * cast,
            0,
            0,
        )
    if suffix == "Foot":
        return (-2 - 5 * dash if phoebe else -2, 0, 0)
    return None


def performance_accent(bone, phoebe, t):
    def beat(a, b, c, d):
        return float(smooth(t, a, b) * (1 - smooth(t, c, d)))

    if phoebe:
        coil = beat(4.46, 4.94, 5.21, 5.48)
        launch = beat(5.29, 5.48, 5.61, 5.85)
        recoil = beat(7.53, 7.80, 7.91, 8.11)
        finish = beat(7.95, 8.18, 8.55, 9.15)
        twist = np.sin((t - 5.52) * 10.4) * beat(5.49, 5.74, 7.1, 7.46)
        poses = {
            "Hips": (
                -5 * coil + 8 * launch,
                -18 * coil + 17 * recoil - 16 * finish,
                -8 * coil + 9 * launch,
            ),
            "Spine1": (
                18 * coil + 12 * launch + 8 * finish,
                28 * coil - 23 * recoil + 21 * finish + 9 * twist,
                -13 * coil + 10 * recoil,
            ),
            "Spine2": (
                8 * coil - 7 * launch,
                14 * coil - 14 * recoil,
                -8 * coil - 9 * finish,
            ),
            "Head": (-17 * coil - 6 * launch, -18 * coil + 9 * recoil, -6 * launch),
            "RightArm": (-12 * coil, 25 * coil - 18 * recoil, -21 * coil - 29 * recoil),
            "LeftArm": (
                -8 * coil,
                -24 * coil + 12 * launch,
                29 * coil + 33 * launch + 16 * finish,
            ),
            "LeftForeArm": (10 * coil, -28 * coil - 22 * launch, 6 * launch),
            "RightUpLeg": (
                -32 * coil - 24 * finish + 12 * launch,
                9 * coil,
                -18 * coil - 12 * finish,
            ),
            "RightLeg": (52 * coil + 30 * finish, 0, 0),
            "LeftUpLeg": (
                8 * coil - 30 * launch - 12 * recoil,
                -9 * coil,
                23 * coil + 20 * finish,
            ),
            "LeftLeg": (9 * coil + 49 * launch + 18 * recoil, 0, 0),
        }
    else:
        draw = beat(0.14, 0.42, 0.52, 0.68)
        cast = beat(0.52, 0.75, 1.08, 1.54)
        close = beat(2.49, 2.82, 2.94, 3.11)
        poses = {
            "Hips": (6 * draw - 7 * cast, -10 * draw + 12 * cast, 4 * draw),
            "Spine2": (12 * draw - 15 * cast, 14 * draw - 12 * cast, 0),
            "Head": (-8 * draw + 6 * cast, 0, -4 * draw),
            "LeftArm": (6 * draw, -14 * cast, 23 * cast - 16 * draw),
            "RightArm": (-6 * cast, 23 * draw, -31 * cast + 17 * close),
            "RightUpLeg": (-14 * draw, 0, -9 * cast),
            "RightLeg": (23 * draw, 0, 0),
        }
    accent = np.array(poses.get(bone, (0, 0, 0)), dtype=float)
    if phoebe:
        leap = beat(5.48, 5.86, 6.03, 6.27)
        reverse = beat(6.22, 6.47, 6.56, 6.90)
        airborne = {
            "Hips": (
                -13 * leap + 9 * reverse,
                14 * leap - 21 * reverse,
                17 * leap - 22 * reverse,
            ),
            "Spine1": (
                14 * leap + 12 * reverse,
                25 * leap - 31 * reverse,
                11 * leap - 8 * reverse,
            ),
            "Head": (
                -14 * leap - 11 * reverse,
                -11 * leap + 16 * reverse,
                -8 * leap + 7 * reverse,
            ),
            "RightArm": (
                -13 * leap + 18 * reverse,
                -34 * leap + 17 * reverse,
                -36 * leap - 28 * reverse,
            ),
            "LeftArm": (
                7 * leap - 18 * reverse,
                33 * leap - 28 * reverse,
                45 * leap + 43 * reverse,
            ),
            "RightUpLeg": (
                -48 * leap + 23 * reverse,
                -9 * leap,
                -21 * leap - 20 * reverse,
            ),
            "RightLeg": (65 * leap + 13 * reverse, 0, 0),
            "LeftUpLeg": (
                20 * leap - 42 * reverse,
                9 * reverse,
                20 * leap + 16 * reverse,
            ),
            "LeftLeg": (15 * leap + 61 * reverse, 0, 0),
        }
        accent += airborne.get(bone, (0, 0, 0))
    return accent


def action(out, name, spec, ids, phoebe, rests):
    t = np.linspace(0, 14.3, 430)
    times = out.attr(t, "SCALAR", limits=True)
    channels = []
    samplers = []
    poses = {}
    for bone, _, _ in spec:
        if bone != "Hips" and rotations(bone, phoebe, 0) is None:
            continue
        degrees = [
            np.array(rotations(bone, phoebe, k) or (0, 0, 0))
            + performance_accent(bone, phoebe, k)
            for k in t
        ]
        q = (Rotation.from_euler("XYZ", degrees, degrees=True) * rests[bone]).as_quat()
        poses[bone] = q
    if phoebe:
        from blade_contact import bake_contacts

        bake_contacts(ROOT, out.doc["nodes"], spec, ids, poses)
    for bone, q in poses.items():
        channels.append(
            {
                "sampler": len(samplers),
                "target": {"node": ids[bone], "path": "rotation"},
            }
        )
        samplers.append(
            {"input": times, "output": out.attr(q, "VEC4"), "interpolation": "LINEAR"}
        )
    out.doc["animations"] = [{"name": name, "samplers": samplers, "channels": channels}]


def make_sword(out, node):
    # Detachable prop in right-palm space. The character itself remains one skinned primitive.
    vertices = []
    indices = []
    colors = []

    def section(rings, color):
        start = len(vertices)
        sides = len(rings[0])
        for ring in rings:
            vertices.extend(ring)
            colors.extend([color] * sides)
        for j in range(len(rings) - 1):
            for k in range(sides):
                a = start + j * sides + k
                b = start + j * sides + (k + 1) % sides
                indices.extend((a, b, b + sides, a, b + sides, a + sides))

    def shaft(z, r):
        return [(r * np.cos(a), r * np.sin(a), z) for a in np.arange(8) * np.pi / 4]

    section(
        [
            shaft(z, r)
            for z, r in [
                (-0.14, 0.001),
                (-0.135, 0.034),
                (-0.106, 0.032),
                (-0.1, 0.021),
                (0.115, 0.021),
                (0.12, 0.03),
            ]
        ],
        (0.24, 0.18, 0.15),
    )
    section(
        [
            [(-w, 0, z), (0, -0.027, z), (w, 0, z), (0, 0.027, z)]
            for z, w in [(0.105, 0.048), (0.128, 0.145), (0.153, 0.119), (0.16, 0.036)]
        ],
        (0.96, 0.65, 0.23),
    )
    section(
        [
            [(-w, 0, z), (0, -h, z), (w, 0, z), (0, h, z)]
            for z, w, h in [
                (0.149, 0.041, 0.012),
                (0.21, 0.052, 0.018),
                (0.94, 0.029, 0.01),
                (1.081, 0.001, 0.001),
            ]
        ],
        (0.58, 0.85, 1),
    )
    v = np.array(vertices)
    tri = np.array(indices).reshape(-1, 3)
    norm = np.zeros_like(v)
    cross = np.cross(v[tri[:, 1]] - v[tri[:, 0]], v[tri[:, 2]] - v[tri[:, 0]])
    for j in range(3):
        np.add.at(norm, tri[:, j], cross)
    norm /= np.maximum(1e-9, np.linalg.norm(norm, axis=1, keepdims=True))
    m = len(out.doc["materials"])
    out.doc["materials"].append(
        {
            "name": "Silver and old gold",
            "doubleSided": True,
            "pbrMetallicRoughness": {"metallicFactor": 0.34, "roughnessFactor": 0.32},
        }
    )
    out.doc["meshes"].append(
        {
            "name": "Bellfall sword",
            "primitives": [
                {
                    "attributes": {
                        "POSITION": out.attr(v, "VEC3", limits=True),
                        "NORMAL": out.attr(norm, "VEC3"),
                        "COLOR_0": out.attr(colors, "VEC3"),
                    },
                    "indices": out.attr(indices, "SCALAR", 5123),
                    "material": m,
                }
            ],
        }
    )
    out.doc["nodes"][node].setdefault("children", []).append(len(out.doc["nodes"]))
    out.doc["nodes"].append(
        {
            "name": "BellfallSword",
            "mesh": len(out.doc["meshes"]) - 1,
            "translation": [-0.078, 0, 0.02],
        }
    )


def build(name, source, ratio):
    phoebe = name == "Phoebe"
    florolo = name == "Florolo"
    height = 1.94 if phoebe else 1.84
    with tempfile.TemporaryDirectory() as tmp:
        low = Path(tmp) / "simplified.glb"
        subprocess.run(
            [
                "npx.cmd" if os.name == "nt" else "npx",
                "--yes",
                "gltfpack@1.3.0",
                "-i",
                str(source),
                "-o",
                str(low),
                "-si",
                str(ratio),
                "-se",
                "0.012",
                "-sp",
                "-noq",
            ],
            check=True,
        )
        doc, buf = glb_read(low)
    primitive = doc["meshes"][0]["primitives"][0]
    v, n, uv = [
        read_array(doc, buf, primitive["attributes"][a])
        for a in ["POSITION", "NORMAL", "TEXCOORD_0"]
    ]
    tri = read_array(doc, buf, primitive["indices"]).reshape(-1, 3)
    v = (v - (v.max(0) + v.min(0)) / 2) / np.ptp(v[:, 1])
    v[:, 1] += 0.5
    out = GameGLB()
    materials = doc["materials"]
    pbr = materials[0]["pbrMetallicRoughness"]
    # The source texture transform is the same for all three maps.
    uv_transform = (
        pbr["baseColorTexture"].get("extensions", {}).get("KHR_texture_transform", {})
    )
    uv = uv * uv_transform.get("scale", [1, 1]) + uv_transform.get("offset", [0, 0])
    for tex in [
        pbr["baseColorTexture"],
        pbr["metallicRoughnessTexture"],
        materials[0]["normalTexture"],
    ]:
        tex.pop("extensions", None)
    materials[0]["name"] = name + " PBR"
    out.doc["materials"] = materials
    for i, tex in enumerate(doc["textures"]):
        source = tex.get(
            "source",
            tex.get("extensions", {}).get("EXT_texture_webp", {}).get("source"),
        )
        view = doc["bufferViews"][doc["images"][source]["bufferView"]]
        offset = view.get("byteOffset", 0)
        im = Image.open(io.BytesIO(buf[offset : offset + view["byteLength"]])).convert(
            "RGB"
        )
        limit = 1024 if i == 1 else 2048
        if max(im.size) > limit:
            im.thumbnail((limit, limit), Image.Resampling.LANCZOS)
        stream = io.BytesIO()
        if i == 2:
            im.save(stream, format="PNG", optimize=True)
            mime = "image/png"
        else:
            im.save(stream, format="JPEG", quality=94, subsampling=0, optimize=True)
            mime = "image/jpeg"
        out.doc["images"].append(
            {
                "name": name + [" Albedo", " Surface", " Normal"][i],
                "mimeType": mime,
                "bufferView": out.blob(stream.getvalue()),
            }
        )
        out.doc["textures"].append({"source": i})
    if florolo:
        spec = florolo_landmarks()
        w = florolo_weights(v, tri, spec)
        j, w = pack_weights(w)
    else:
        spec = landmarks(phoebe)
        j, w = skin(v, tri, spec, phoebe)
    ids = {b: i + 2 for i, (b, _, _) in enumerate(spec)}
    attr = {
        "POSITION": out.attr(v * height, "VEC3", limits=True),
        "NORMAL": out.attr(n, "VEC3"),
        "TEXCOORD_0": out.attr(uv, "VEC2"),
        "JOINTS_0": out.attr(j, "VEC4", 5121),
        "WEIGHTS_0": out.attr(w, "VEC4", 5123, normalized=True),
    }
    out.doc["meshes"] = [
        {
            "name": name + " game mesh",
            "primitives": [
                {
                    "material": 0,
                    "attributes": attr,
                    "indices": out.attr(tri, "SCALAR", 5123),
                }
            ],
        }
    ]
    nodes = out.doc["nodes"]
    nodes.extend(
        [
            {"name": name, "children": [1, ids["Hips"]]},
            {"name": name + "_Body", "mesh": 0, "skin": 0},
        ]
    )
    world = {}
    rests = {}
    inverse = []
    arm_angle = -16 if florolo else (-5 if phoebe else -32)
    for bone, parent, point in spec:
        point = np.array(point) * height
        side = 1 if bone.startswith("Left") else -1
        arm = bone.removeprefix("Left").removeprefix("Right") in (
            "Arm",
            "ForeArm",
            "Hand",
        )
        basis = (
            Rotation.from_euler("z", side * arm_angle, degrees=True)
            if arm
            else Rotation.identity()
        )
        parentrot, parentpoint = (
            world[parent] if parent else (Rotation.identity(), np.zeros(3))
        )
        localrot = parentrot.inv() * basis
        nodes.append(
            {
                "name": "mixamorig:" + bone,
                "translation": parentrot.inv().apply(point - parentpoint).tolist(),
                "rotation": localrot.as_quat().tolist(),
            }
        )
        if parent:
            nodes[ids[parent]].setdefault("children", []).append(ids[bone])
        world[bone] = (basis, point)
        rests[bone] = localrot
        m = np.eye(4)
        m[:3, :3] = basis.as_matrix()
        m[:3, 3] = point
        inverse.append(np.linalg.inv(m).T.reshape(-1))
    out.doc["skins"] = [
        {
            "name": name + " Mixamo",
            "skeleton": ids["Hips"],
            "joints": list(ids.values()),
            "inverseBindMatrices": out.attr(inverse, "MAT4"),
        }
    ]
    if phoebe:
        make_sword(out, ids["RightHand"])
    action(
        out, "BellfallSlash" if phoebe else "BellfallSummon", spec, ids, phoebe, rests
    )
    out.save(OUTPUT / (name + ".glb"))
    print(name, len(tri), "body triangles,", len(spec), "bones")


if __name__ == "__main__":
    OUTPUT.mkdir(exist_ok=True)
    ratios = {"Phoebe": 0.016, "Qgirl": 0.015}
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--character", choices=ratios, help="Build only this character")
    selected = parser.parse_args().character
    for name in ([selected] if selected else ratios):
        build(name, next((ROOT / "Characters" / name).glob("*.glb")), ratios[name])

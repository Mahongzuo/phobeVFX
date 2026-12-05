"""Pose Phoebe's blade against the arena and sample its contact lines in shot space."""

import gzip
import json
import numpy as np
from scipy.spatial.transform import Rotation


def turn_towards(u, v, weight):
    u = u / np.linalg.norm(u)
    v = v / np.linalg.norm(v)
    axis = np.cross(u, v)
    length = np.linalg.norm(axis)
    if length < 1e-9:
        return Rotation.identity()
    return Rotation.from_rotvec(
        axis / length * np.arctan2(length, np.dot(u, v)) * weight
    )


def bake_contacts(root, nodes, spec, ids, poses):
    with gzip.open(root / "blender" / "shot.json.gz", "rt", encoding="utf8") as f:
        track = np.array(json.load(f)["Duelist"])
    # Entry, touch, lift and recovery are expressed in 30 fps shot samples.
    strikes = [
        (156, 163, 170, 179, [-1, 0.48], 0.32),
        (179, 186, 194, 202, [-0.52, 0.90], 0.40),
        (208, 215, 223, 232, [-1, 0.42], 0.36),
        (232, 238, 246, 257, [1, 0.50], 0.47),
    ]
    prop = next(n for n in nodes if n["name"] == "BellfallSword")
    offset = np.array(prop["translation"]) + [0, 0, 1.081]
    reach = np.linalg.norm(offset)
    output = []

    def ease(x):
        x = np.clip(x, 0, 1)
        return x * x * (3 - 2 * x)

    for enter, touch, lift, recover, heading, width in strikes:
        samples = []
        for frame in range(enter, recover + 1):
            weight = ease((frame - enter) / (touch - enter)) * (
                1 - ease((frame - lift) / (recover - lift))
            )
            if weight <= 0:
                continue
            root_pose = [
                np.interp(frame, track[:, 0], track[:, i]) for i in range(1, 8)
            ]
            rootrot = Rotation.from_quat(root_pose[3:])
            world = {None: (np.array(root_pose[:3]), rootrot)}
            for bone in [
                "Hips",
                "Spine",
                "Spine1",
                "Spine2",
                "RightShoulder",
                "RightArm",
                "RightForeArm",
                "RightHand",
            ]:
                parent = next(p for b, p, _ in spec if b == bone)
                origin, orient = world[parent]
                joint = nodes[ids[bone]]
                pos = origin + orient.apply(joint["translation"])
                local = Rotation.from_quat(
                    poses[bone][frame] if bone in poses else joint["rotation"]
                )
                rot = orient * local
                if bone == "RightArm":
                    elbow = nodes[ids["RightForeArm"]]["translation"]
                    aim = np.array([heading[0] * 0.37, -0.9, 0.22])
                    rot = turn_towards(rot.apply(elbow), aim, weight * 0.85) * rot
                    poses[bone][frame] = (orient.inv() * rot).as_quat()
                if bone in ["RightForeArm", "RightHand"]:
                    vertical = np.clip((0.018 - pos[1]) / reach, -0.998, 0.998)
                    horiz = (
                        np.array(heading)
                        / np.linalg.norm(heading)
                        * np.sqrt(1 - vertical**2)
                    )
                    aim = np.array([horiz[0], vertical, horiz[1]])
                    if bone == "RightForeArm":
                        blade = rot * Rotation.from_quat(poses["RightHand"][frame])
                        swing = turn_towards(blade.apply(offset), aim, weight * 0.4)
                    else:
                        swing = turn_towards(rot.apply(offset), aim, weight)
                    rot = swing * rot
                    poses[bone][frame] = (orient.inv() * rot).as_quat()
                world[bone] = pos, rot
            tip = pos + rot.apply(offset)
            if touch <= frame <= lift:
                if abs(tip[1] - 0.018) > 0.015:
                    raise ValueError(f"Blade missed floor at {frame}: {tip}")
                samples.append([round(float(tip[0]), 5), round(float(tip[2]), 5)])
        output.append(
            dict(start=touch / 30, end=lift / 30, width=width, points=samples)
        )
    (root / "assets" / "sword-cuts.json").write_text(
        json.dumps(output, indent=2), "utf8"
    )

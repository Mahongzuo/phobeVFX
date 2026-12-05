// The two figures, re-blocked to the film: where they stand on each frame, which way they
// face, how they glow, and which moment of their old 14.3 s performance they show.
import * as T from "three/webgpu";
import { echoMaterial } from "./effects/spectrum.js";
import { createFootwork } from "../character-footwork.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { F, keyed, ramp, gate, pulse, clamp } from "./timeline.js";

// Film frame -> seconds of the existing clip (summon, hold, struck, gone).
const CASTER_CLIP = [
  [0, 0],
  [F.close, 2.94],
  [392, 8.5],
  [F.lanceFlash, 9.0],
  [F.detonate, 9.7],
  [F.end, 14.3],
];
// Idle, charge, the slashes, the heavy cut, the lance, standing.
const SWORD_CLIP = [
  [0, 0],
  [235, 4.43],
  [258, 4.85],
  [284, 5.02],
  [317, 5.22],
  [F.dash, 5.37],
  [334, 5.69],
  [344, 5.99],
  [354, 6.27],
  [364, 6.55],
  [F.slashEnd, 7.0],
  [394, 7.31],
  [405, 7.42],
  [F.lance, 7.91],
  [F.lanceFlash, 8.19],
  [F.detonate, 9.7],
  [F.end, 14.3],
];

function actor(asset) {
  const mixer = new T.AnimationMixer(asset.scene);
  const action = mixer.clipAction(asset.animations[0]);
  action.setLoop(T.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const glow = new Set();
  const baseColors = new Map();
  asset.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
    o.material = o.material.clone();
    o.material.emissiveMap = null;
    if (o.name !== "BellfallSword") {
      glow.add(o.material);
      o.material.color.multiplyScalar(0.53);
      baseColors.set(o.material, o.material.color.clone());
    }
  });
  return {
    root: asset.scene,
    pose: (seconds) => {
      action.paused = false;
      mixer.setTime(seconds);
    },
    shade: (mult) => {
      for (const [m, base] of baseColors) m.color.copy(base).multiplyScalar(mult);
    },
    glow: (color, power) => {
      for (const m of glow) {
        m.emissive.set(color);
        m.emissiveIntensity = power;
      }
    },
  };
}

export async function createCast(scene, marks, scale, film) {
  const [a, b] = await Promise.all([
    new GLTFLoader().loadAsync("./Characters/GameReady/Qgirl.glb"),
    new GLTFLoader().loadAsync("./Characters/GameReady/Phoebe.glb"),
  ]);
  const caster = actor(a),
    sword = actor(b);
  caster.root.scale.setScalar(scale.caster);
  sword.root.scale.setScalar(scale.swordsman);
  scene.add(caster.root, sword.root);
  const [c0x, c0z] = marks.caster0,
    [s0x, s0z] = marks.sword0,
    [s1x, s1z] = marks.sword1,
    [s2x, s2z] = marks.sword2;
  const v = (...a) => new T.Vector3(...a),
    edge = v(),
    base = v(),
    tip = v();
  const blade = sword.root.getObjectByName("BellfallSword");
  blade.material.roughness = 0.18;
  blade.material.metalness = 0.46;
  const foot = [caster, sword].map((a) => createFootwork(a.root));
  const spine = sword.root.getObjectByName("mixamorigSpine2"),
    hand = blade.parent;
  const path = [
    [325, s0x, 0, s0z],
    [331, 3.3, 0.43, 2.5],
    [334, 1.65, 0.17, 1.36],
    [339, 0.13, 0.6, 2.47],
    [344, -1.76, 0.24, 1.18],
    [349, -2.4, 0.65, -0.55],
    [354, -0.56, 0.51, -1.93],
    [359, 1.81, 0.81, -1.58],
    [364, 2.01, 0.42, 0.57],
    [371, 2.65, 0, 1.63],
    [385, 2.65, 0, 1.63],
    [389, 1.62, 2.55, 0.55],
    [392, 1.18, 1.88, 0.28],
    [396, 1.78, 0.58, 0.44],
    [402, s1x, 0, s1z],
    [465, s1x, 0, s1z],
    [469, 1.28, 0.38, -0.22],
    [471, -1.34, 0.41, -1.74],
    [475, s2x, 0, s2z],
  ];
  // Pin each transient pose to the travelling crest measured in the reference.
  // Convert camera coordinates once, then interpolate in world space for subframe trails.
  const lens = new T.PerspectiveCamera(23, 16 / 9, 0.3, 400);
  const beats = [
    [330, 0.43, 0.55],
    [334, 0.47, 0.54],
    [339, 0.55, 0.41],
    [342, 0.405, 0.3],
    [346, 0.19, 0.31],
    [350, 0.18, 0.31],
    [354, 0.46, 0.5],
    [357, 0.56, 0.56],
    [361, 0.55, 0.58],
    [364, 0.15, 0.36],
    [368, 0.09, 0.14],
  ];
  const stops = beats.map(([f, x, y]) => {
    film.apply(lens, f);
    const dir = v(2 * x - 1, 1 - 2 * y, 0.3)
      .unproject(lens)
      .sub(lens.position)
      .normalize();
    const depth = v(0, 1, 0).sub(lens.position).dot(lens.getWorldDirection(v())) - 0.92;
    const p = lens.position.clone().addScaledVector(dir, depth / dir.dot(lens.getWorldDirection(v())));
    p.y -= 0.64;
    if (p.y < 0.09) p.lerp(lens.position, (0.09 - p.y) / (lens.position.y - p.y));
    return p;
  });
  const flight = new T.CatmullRomCurve3(stops),
    flightTimes = beats.map(([f], i) => [f, i / (beats.length - 1)]);
  const spirit = echoMaterial(),
    surfaces = [];
  sword.root.traverse((o) => {
    if (o.isMesh) surfaces.push([o, o.material]);
  });
  const bladeMat = blade.material;
  const curve = new T.CatmullRomCurve3(
    path.map(([, x, y, z]) => v(x, y, z)),
    false,
    "centripetal",
  );
  const times = path.map(([f], i) => [f, i / (path.length - 1)]);
  // Move in arcs around the shell. Keep the feet at rest during the two holds.
  function loc(f) {
    const q = curve.getPoint(keyed(times, f));
    if (f >= 371 && f <= 385) q.set(2.65, 0, 1.63);
    if (f >= 402 && f <= 465) q.set(s1x, 0, s1z);
    q.lerp(flight.getPoint(keyed(flightTimes, f)), gate(f, 327, 330, 368, 380));
    q.y = Math.max(0, q.y);
    return q;
  }
  function planted(a, i, t, w, spread, f = 0) {
    const ik = foot[i],
      r = a.root;
    ik.restore();
    a.pose(t);
    if (w <= 0) return;
    r.position.set(0, 0, 0);
    r.rotation.set(0, 0, 0);
    r.scale.setScalar(1);
    ik.legs.forEach((l, j) => {
      l.offsetZ = (j ? 1 : -1) * spread;
      l.offsetX = (j ? -1 : 1) * spread * 0.36;
      l.lift = 0;
      if (i && f >= 234 && f < 329) {
        const step = ramp(235 + 9 * j, 245 + 9 * j, f),
          w = step * (1 - ramp(323, 329, f));
        const shift = v(0.185, 0, -0.082)
          .applyAxisAngle(v(0, 1, 0), -Math.atan2(-s0x, -s0z))
          .multiplyScalar((j ? -1 : 1) * w);
        l.offsetX += shift.x;
        l.offsetZ += shift.z;
        l.lift = 0.055 * Math.sin(Math.PI * step);
      }
      if (!i || f < 592 || f > 652) return;
      // Four alternating pairs of steps turn the stance through pi. Rotate each
      // planted ankle back against root yaw until it is that foot's turn to move.
      const phase = clamp((f - 592) / 60) * 4,
        cycle = Math.min(3, Math.floor(phase));
      const u = clamp((phase - cycle) * 2 - j),
        turn = ((cycle + ramp(0, 1, u)) * Math.PI) / 4;
      const target = l.rest
        .clone()
        .add(v(l.offsetX, 0, l.offsetZ))
        .applyAxisAngle(v(0, 1, 0), turn - Math.PI * ramp(592, 652, f));
      l.offsetX = target.x - l.rest.x;
      l.offsetZ = target.z - l.rest.z;
      l.lift = 0.095 * Math.sin(Math.PI * u);
    });
    ik.plant(r, 0, 0, 0, w, i ? 0.065 * gate(f, 242, 278, 320, 327) : 0);
    r.scale.setScalar(i ? scale.swordsman : scale.caster);
  }
  function aimBlade(dir, w) {
    const q = hand.getWorldQuaternion(new T.Quaternion()),
      p = hand.parent.getWorldQuaternion(new T.Quaternion());
    const turn = new T.Quaternion().setFromUnitVectors(v(0, 0, 1).applyQuaternion(q), dir.normalize());
    hand.quaternion.slerp(p.invert().multiply(turn).multiply(q), w);
  }
  // Three skips unchanged mixer tracks. Restore the unmodified pose before sampling again.
  const arm = hand.parent.parent,
    elbow = hand.parent,
    free = sword.root.getObjectByName("mixamorigLeftArm"),
    neck = sword.root.getObjectByName("mixamorigNeck");
  const waist = sword.root.getObjectByName("mixamorigSpine"),
    mid = sword.root.getObjectByName("mixamorigSpine1"),
    leftElbow = sword.root.getObjectByName("mixamorigLeftForeArm"),
    leftHand = sword.root.getObjectByName("mixamorigLeftHand");
  const posed = [waist, mid, spine, hand, arm, elbow, free, leftElbow, neck],
    originals = posed.map((b) => b.quaternion.clone());
  function pointBone(bone, child, dir, w) {
    const q = bone.getWorldQuaternion(new T.Quaternion()),
      parent = bone.parent.getWorldQuaternion(new T.Quaternion());
    const turn = new T.Quaternion().setFromUnitVectors(
      child.position.clone().normalize().applyQuaternion(q),
      dir.normalize(),
    );
    bone.quaternion.slerp(parent.invert().multiply(turn).multiply(q), w);
  }
  // Distribute the turn through the spine while the feet remain planted.
  function turnWorld(bone, angle) {
    const parent = bone.parent.getWorldQuaternion(new T.Quaternion());
    const yaw = new T.Quaternion().setFromAxisAngle(v(0, 1, 0), angle);
    bone.quaternion.premultiply(parent.clone().invert().multiply(yaw).multiply(parent));
  }
  function reachArm(upper, lower, wrist, target, pole, w) {
    const a = upper.getWorldPosition(v()),
      b = lower.getWorldPosition(v()),
      c = wrist.getWorldPosition(v());
    const l = a.distanceTo(b),
      m = b.distanceTo(c),
      axis = target.clone().sub(a);
    const d = clamp(axis.length(), Math.abs(l - m) + 0.001, l + m - 0.001);
    axis.normalize();
    pole.addScaledVector(axis, -pole.dot(axis)).normalize();
    const along = (l * l - m * m + d * d) / (2 * d);
    const elbowDir = axis
      .clone()
      .multiplyScalar(along)
      .addScaledVector(pole, Math.sqrt(Math.max(0, l * l - along * along)));
    pointBone(upper, lower, elbowDir.clone(), w);
    pointBone(lower, wrist, axis.multiplyScalar(d).sub(elbowDir), w);
  }
  blade.scale.z = 1.26;
  function update(f) {
    posed.forEach((b, i) => b.quaternion.copy(originals[i]));
    // The halves close on the planted caster. Keep the upper-body clip independent.
    planted(caster, 0, keyed(CASTER_CLIP, f), 1, 0.055);
    caster.root.position.set(c0x, 0, c0z);
    caster.root.rotation.y = 0.35;
    caster.root.visible = (f < F.close || f >= 396) && f < F.detonate;
    const frozen = ramp(464, 474, f) * (1 - ramp(565, 570, f));
    caster.shade(1 - 0.58 * frozen);
    caster.glow(
      frozen > 0.35 ? 0x4ad6ff : 0xffa629,
      frozen > 0.35
        ? 0.08 + 0.14 * ramp(510, 560, f)
        : keyed(
            [
              [40, 0],
              [44, 0.48],
              [49, 0.16],
              [55, 0.082],
              [71, 0],
              [141, 0.025],
              [166, 0.085],
              [177, 0],
              [393, 0.06],
              [460, 0.13],
              [567, 0.05],
            ],
            f,
          ),
    );
    const coil = gate(f, 235, 260, 324, 330);
    const lock = 1 - ramp(321, 328, f) + gate(f, 368, 373, 383, 388) + gate(f, 398, 404, 463, 468) + ramp(472, 478, f);
    planted(sword, 1, keyed(SWORD_CLIP, f), lock, 0.105 + 0.1 * coil, f);
    posed.forEach((b, i) => originals[i].copy(b.quaternion));
    const q = loc(f),
      face = Math.atan2(-q.x, -q.z),
      run = Math.atan2(s2x - s1x, s2z - s1z);
    const dash = gate(f, 327, 331, 366, 372);
    sword.root.scale.setScalar(scale.swordsman * (1 - 0.35 * dash));
    sword.root.visible = !(f >= 370 && f < 386);
    spirit.opacity =
      0.68 * (1 - ramp(364, 370, f)) * (1 - 0.98 * gate(f, 344, 346, 353, 354)) * (1 - 0.86 * gate(f, 337, 339, 340, 342));
    for (const [o, m] of surfaces) {
      o.material = f >= 329 && f < 370 ? spirit : m;
      o.castShadow = o.material !== spirit;
    }
    sword.root.position.copy(q);
    sword.root.rotation.set(
      0,
      face + Math.atan2(Math.sin(run - face), Math.cos(run - face)) * ramp(458, 466, f) + Math.PI * ramp(592, 652, f),
      0,
    );
    const finish = gate(f, 444, 462, 477, 496);
    spine.rotation.y += finish * (0.52 - 1.25 * ramp(465, 471, f));
    spine.rotation.x += 0.31 * finish;
    neck.rotation.x -= 0.08 * finish;
    free.rotation.z += 0.49 * finish;
    const strike = gate(f, 325, 333, 396, 404),
      light = gate(f, 249, 269, 318, 327);
    sword.glow(
      0x98c7ff,
      0.01 * light + 0.075 * strike + 0.16 * [334, 344, 354, 364, 391].reduce((v, h) => v + pulse(f, h, 2), 0),
    );
    bladeMat.emissive.set(0xa2c9ff);
    bladeMat.emissiveIntensity =
      0.055 + 0.12 * light + 0.83 * gate(f, 323, 327, 329, 333) + 1.3 * strike + gate(f, 465, 470, 473, 490);
    if (coil > 0) {
      const release = ramp(321, 328, f),
        load = ramp(254, 283, f);
      const twist = (1.88 + 0.17 * load) * (1 - release) * coil;
      turnWorld(waist, 0.31 * twist);
      turnWorld(mid, 0.38 * twist);
      turnWorld(spine, 0.31 * twist);
      turnWorld(neck, -0.42 * twist);
      const centre = waist.getWorldPosition(v());
      const target = centre
        .clone()
        .add(v(-0.19 + 0.075 * load - 0.46 * release, 0.06 + 0.035 * load + 0.32 * release, 0.25 + 0.06 * load));
      reachArm(arm, elbow, hand, target, v(-1, 0.12, -0.5), coil);
      reachArm(
        free,
        leftElbow,
        leftHand,
        centre
          .clone()
          .add(v(0.16, 0.04, 0.25))
          .lerp(v(0.41, 0.28, -0.22).add(centre), release),
        v(1, 0.1, -0.4),
        coil,
      );
      const angle = 0.12 + 2.86 * release;
      aimBlade(v(Math.cos(angle), -0.16 + 0.05 * load + 0.29 * release, Math.sin(angle)), coil);
    }
    if (finish > 0) {
      const go = ramp(465, 471, f);
      pointBone(arm, elbow, v(0.64 - 1.5 * go, -0.6 + 0.58 * go, 0.42 - 0.9 * go), finish);
      pointBone(elbow, hand, v(-0.55, -0.19 + 0.37 * go, 0.8 - 1.55 * go), finish);
      aimBlade(v(0.94 - 1.98 * go, 0.26 - 0.17 * go, 0.36 - 1.07 * go), finish);
    }
    for (const [hit, sign] of [
      [334, 1],
      [344, -1],
      [354, 1],
      [364, -1],
      [391, 1],
    ]) {
      const w = gate(f, hit - 5, hit - 2, hit + 2, hit + 5);
      if (!w) continue;
      const a = (ramp(hit - 4, hit + 4, f) - 0.5) * 3.6 * sign;
      spine.rotation.y += w * a * 0.38;
      const dir =
        hit === 391
          ? v(-0.85, -a - 0.36, 0.13)
          : v(-q.x, 0.62 * sign - Math.sin(a) * 1.6, -q.z).applyAxisAngle(v(0, 1, 0), a);
      pointBone(
        arm,
        elbow,
        dir
          .clone()
          .normalize()
          .add(v(0, -0.41, 0.18)),
        w * 0.78,
      );
      pointBone(
        elbow,
        hand,
        dir
          .clone()
          .normalize()
          .add(v(0, 0.18, 0.19)),
        w * 0.91,
      );
      aimBlade(dir, w);
    }
    sword.root.updateMatrixWorld(true);
    base.set(0, 0, 0.15).applyMatrix4(blade.matrixWorld);
    tip.set(0, 0, 1.081).applyMatrix4(blade.matrixWorld);
    // The optical centre stays in the middle of the grip until the hand releases the held pose.
    edge.lerpVectors(base, tip, 0.75).lerp(blade.getWorldPosition(v()), gate(f, 234, 248, 325, 329));
  }
  // Subframe samples are also used after a seek, without depending on the last rendered frame.
  const samples = [];
  for (let i = 0; i <= 928; i++) {
    update(246 + i / 4);
    samples.push([base.clone(), tip.clone(), sword.root.position.clone(), edge.clone()]);
  }
  function trace(f, k = 1) {
    const x = clamp((f - 246) * 4, 0, samples.length - 1),
      i = Math.min(samples.length - 2, Math.floor(x));
    return samples[i][k].clone().lerp(samples[i + 1][k], x - i);
  }
  update(0);
  return { update, caster: caster.root, sword: sword.root, blade, base, tip, edge, trace };
}

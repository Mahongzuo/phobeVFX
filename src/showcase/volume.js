// Smoke, fire and the detonation cloud: Mantaflow simulations (blender/showcase/sims.py)
// stored as sequences of 3D textures and ray-marched here. Each sample is shadowed towards
// the key light, lit by a point light inside the cloud, and glows where the simulation burned.
import * as T from "three/webgpu";
import {
  Fn,
  Loop,
  Break,
  If,
  float,
  vec3,
  vec4,
  uniform,
  varying,
  texture3D,
  cameraPosition,
  modelWorldMatrixInverse,
  modelViewMatrix,
  positionGeometry,
  viewportLinearDepth,
  cameraNear,
  cameraFar,
  screenCoordinate,
  interleavedGradientNoise,
  max,
  min,
  abs,
  exp,
  mix,
  length,
  dot,
  mx_noise_float,
} from "three/tsl";
import { loadGz } from "./vat.js";
import { F, ramp, gate, pulse, keyed } from "./timeline.js";

const STEPS = 80;
const SUN = new T.Vector3(-14, 20, 6).normalize();

async function loadVolume(name) {
  const [meta, raw] = await Promise.all([
    fetch(`./assets/showcase/volumes/${name}.json`).then((r) => r.json()),
    loadGz(`./assets/showcase/volumes/${name}.bin.gz`),
  ]);
  const [nx, ny, nz] = meta.size,
    voxels = nx * ny * nz * meta.channels;
  const bytes = new Uint8Array(raw);
  if (bytes.length !== voxels * meta.frames)
    throw new Error(`${name}.bin.gz holds ${bytes.length} bytes, expected ${voxels * meta.frames}`);
  return { meta, frame: (i) => bytes.subarray(i * voxels, (i + 1) * voxels), voxels };
}

// One playing copy of a simulation. `look` gives its origin on the ground and, per film
// frame, how it is lit: see the table in createVolumes.
function instance(scene, volume, look) {
  const { meta } = volume,
    [nx, ny, nz] = meta.size;
  const slots = [0, 1].map(() => {
    const t = new T.Data3DTexture(new Uint8Array(volume.voxels), nx, ny, nz);
    t.format = meta.channels === 2 ? T.RGFormat : T.RedFormat;
    t.type = T.UnsignedByteType;
    t.minFilter = t.magFilter = T.LinearFilter;
    t.wrapS = t.wrapT = t.wrapR = T.ClampToEdgeWrapping;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    return { texture: t, holds: -1 };
  });
  const lo = new T.Vector3(...meta.box.min),
    hi = new T.Vector3(...meta.box.max);
  // `tighten` draws the simulation narrower than it was run, about its origin.
  const wide = look.tighten ?? 1;
  (lo.x *= wide), (lo.z *= wide), (hi.x *= wide), (hi.z *= wide);
  const size = hi.clone().sub(lo);
  const u = {
    blend: uniform(0),
    size: uniform(size),
    sun: uniform(SUN.clone().divide(size)),
    fade: uniform(1),
    sigma: uniform(look.sigma ?? 3),
    color: uniform(new T.Color(look.color ?? 0x8a8088)),
    ambient: uniform(new T.Color(0.2, 0.2, 0.24)),
    key: uniform(new T.Color(1.6, 1.3, 1.05)),
    shadow: uniform(look.shadow ?? 2.2),
    glow: uniform(new T.Color(0, 0, 0)),
    glowAt: uniform(new T.Vector3()),
    fireLow: uniform(new T.Color(...(look.fireLow ?? [1.6, 0.16, 0.03]))),
    fireHigh: uniform(new T.Color(...(look.fireHigh ?? [3.2, 1.7, 0.5]))),
    fire: uniform(0),
    erode: uniform(look.erode ?? 0.22),
    drift: uniform(new T.Vector3()),
  };
  const a = texture3D(slots[0].texture, null, 0),
    b = texture3D(slots[1].texture, null, 0);
  const field = (p) => {
    const v = mix(a.sample(p), b.sample(p), u.blend);
    return meta.encoding === "sqrt" ? v.mul(v) : v;
  };
  const warm = uniform(new T.Color(0, 0, 0)),
    warmAt = uniform(new T.Vector3());
  const material = new T.NodeMaterial();
  material.side = T.BackSide;
  material.transparent = true;
  material.depthWrite = false;
  material.depthTest = false;
  material.premultipliedAlpha = true;
  material.colorNode = Fn(() => {
    // The ray in the box's own space, where the box spans -0.5..0.5.
    const origin = varying(vec3(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1))));
    const dir = varying(positionGeometry.sub(origin)).normalize();
    const inv = dir.reciprocal();
    const t0 = vec3(-0.5).sub(origin).mul(inv),
      t1 = vec3(0.5).sub(origin).mul(inv);
    const lo3 = min(t0, t1),
      hi3 = max(t0, t1);
    const near = max(max(lo3.x, max(lo3.y, lo3.z)), 0);
    // Solid things hide what is behind them: the ray ends at the depth already drawn.
    const sceneDepth = viewportLinearDepth.mul(cameraFar.sub(cameraNear)).add(cameraNear);
    const depthPerT = modelViewMatrix.mul(vec4(dir, 0)).z.negate();
    const far = min(min(hi3.x, min(hi3.y, hi3.z)), sceneDepth.div(depthPerT));
    near.greaterThanEqual(far).discard();
    const dt = far.sub(near).div(STEPS);
    const stride = length(dir.mul(u.size)).mul(dt); // length of a step in world units
    const t = near.add(dt.mul(interleavedGradientNoise(screenCoordinate.xy))).toVar();
    const col = vec3(0).toVar(),
      alpha = float(0).toVar();
    Loop(STEPS, () => {
      const p = origin.add(dir.mul(t)).add(0.5).toVar();
      const q = p.sub(0.5).mul(u.size).add(u.drift);
      const curl = vec3(mx_noise_float(q.mul(1.52)), mx_noise_float(q.mul(1.37).add(7)), mx_noise_float(q.mul(1.72).sub(9)));
      const warped = p.add(curl.mul(look.warp ?? 0.24).div(u.size));
      const s = field(warped);
      If(s.r.add(s.g).greaterThan(0.006), () => {
        const world = p.sub(0.5).mul(u.size);
        // Multi-octave billowy turbulence carves crisp cloud curls out of the low-res VDB grid.
        const n1 = mx_noise_float(world.mul(3.4).add(u.drift));
        const n2 = mx_noise_float(world.mul(8.2).add(u.drift.mul(1.8)));
        const n3 = mx_noise_float(world.mul(16.8).add(u.drift.mul(2.9)));
        const billow = float(1).sub(abs(n2)).mul(0.5).add(float(1).sub(abs(n3)).mul(0.24));
        const noise = n1.mul(0.52).add(n2.mul(0.32)).add(n3.mul(0.16));
        const d = max(
          s.r.mul(noise.mul(0.88).add(billow.mul(0.55)).add(0.68)).sub(u.erode.mul(float(1).sub(billow.mul(0.55)).add(0.15))),
          0,
        );
        const optical = field(p.add(u.sun.mul(0.12)))
          .r.mul(0.24)
          .add(field(p.add(u.sun.mul(0.42))).r.mul(0.52))
          .add(field(p.add(u.sun.mul(0.97))).r.mul(0.78));
        // Beer-Powder approximation deepens shadowed creases while brightening billowy rims.
        const powder = float(1).sub(exp(d.mul(-2.6))).mul(0.46).add(0.54);
        const lit = exp(optical.mul(u.shadow).negate()).mul(powder);
        const scatter = (at, color, local = false) => {
          const delta = at.sub(world),
            dist = length(delta);
          const toward = delta.div(u.size).mul(min(float(0.65).div(dist.add(0.01)), 0.45));
          const extinction = field(p.add(toward.mul(0.4))).r.add(field(p.add(toward))).r;
          return color
            .mul(local ? exp(dist.mul(-1.85)) : 1)
            .mul(exp(extinction.mul(-1.35)))
            .div(dot(delta, delta).add(0.38));
        };
        const rim = max(s.r.sub(field(warped.add(u.sun.mul(0.145))).r), 0).mul(2.7);
        const body = u.color
          .mul(u.ambient.add(u.key.mul(lit.add(rim))))
          .add(scatter(u.glowAt, u.glow))
          .add(scatter(warmAt, warm, look.localWarm));
        const burn = rim
          .add(0.17)
          .mul(mix(u.fireLow, u.fireHigh, s.g))
          .mul(s.g)
          .mul(u.fire);
        const cover = float(1).sub(exp(d.mul(u.sigma).mul(stride).negate()));
        const open = float(1).sub(alpha);
        col.addAssign(open.mul(cover).mul(body.add(burn)));
        alpha.addAssign(open.mul(cover));
      });
      t.addAssign(dt);
      If(alpha.greaterThan(0.985), () => {
        Break();
      });
    });
    return vec4(col, alpha).mul(u.fade);
  })();
  const mesh = new T.Mesh(new T.BoxGeometry(1, 1, 1), material);
  mesh.scale.copy(size);
  mesh.frustumCulled = false;
  mesh.renderOrder = look.order ?? 5;
  scene.add(mesh);
  const centre = lo.clone().add(hi).multiplyScalar(0.5);
  const start = look.start ?? meta.start;
  return {
    update(f, ctx) {
      const x = ((look.time ? look.time(f) : f) - start) / meta.step,
        lit = look.at(f, ctx);
      mesh.visible = x >= 0 && x <= meta.frames - 1 && lit.fade > 0.003;
      if (!mesh.visible) return;
      const i = Math.min(meta.frames - 2, Math.floor(x)),
        k = x - i;
      // Frame i lives in slot i % 2, so stepping on uploads one texture, not two.
      for (const n of [i, i + 1]) {
        const slot = slots[n % 2];
        if (slot.holds === n) continue;
        slot.texture.image.data.set(volume.frame(n));
        slot.texture.needsUpdate = true;
        slot.holds = n;
      }
      u.blend.value = i % 2 ? 1 - k : k;
      const [ox, oz] = look.origin;
      mesh.position.set(centre.x + ox, centre.y, centre.z + oz);
      u.fade.value = lit.fade;
      u.fire.value = lit.fire ?? 0;
      u.glow.value.setRGB(...(lit.glow ?? [0, 0, 0]));
      u.glowAt.value.set(...(lit.glowAt ?? [0, 1, 0])).sub(centre);
      warm.value.setRGB(...(lit.warm ?? [0, 0, 0]));
      warmAt.value.set(...(lit.warmAt ?? [0, 0, 0])).sub(centre);
      u.key.value.setRGB(...(lit.key ?? [1.6, 1.3, 1.05]));
      u.ambient.value.setRGB(...(lit.ambient ?? [0.2, 0.2, 0.24]));
      if (lit.color) u.color.value.setRGB(...lit.color);
      u.drift.value.set(0, -f * 0.012, 0);
    },
  };
}

export async function createVolumes(scene, marks) {
  const names = ["ignite", "emerge", "emergeNear", "ward", "pillar", "charge", "draw4", "ink", "blast", "rise", "fall4"];
  const v = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await loadVolume(n)])));
  const near = marks.near,
    far = near.map((x) => -x),
    scale = (rgb, k) => rgb.map((c) => c * k);
  const dust = (start) => (f) => ({
    fade: gate(f, start, start + 5, start + 67, start + 102),
    key: [0.52, 0.46, 0.44],
    ambient: [0.055, 0.049, 0.06],
    glow: scale([0.61, 0.061, 0.038], gate(f, start, start + 11, start + 39, start + 65)),
    glowAt: [0, 0.24, 0],
  });
  const fallTime = (f) =>
    keyed(
      [
        [569, 569],
        [578, 577],
        [586, 586],
        [595, 598],
        [648, 648],
      ],
      f,
    );
  const list = [
    instance(scene, v.ignite, {
      origin: [marks.caster0[0], marks.caster0[1] + 0.65],
      time: (f) =>
        keyed(
          [
            [42, 42],
            [48, 54],
            [55, 58],
            [76, 69],
          ],
          f,
        ),
      color: 0xc67e46,
      sigma: 1.69,
      erode: 0.27,
      warp: 0.37,
      shadow: 4,
      fireLow: [0.48, 0.115, 0.009],
      fireHigh: [1, 0.61, 0.013],
      at: (f) => {
        const k = keyed(
          [
            [43, 0.15],
            [47, 1.24],
            [50, 0.93],
            [53, 0.34],
            [55, 0.18],
            [61, 0.011],
            [70, 0],
          ],
          f,
        );
        return {
          fade: gate(f, 42, 46, 60, 80) * (0.54 + 0.46 * ramp(49, 55, f)),
          fire: k,
          glowAt: [-0.15, 1.65, 0.44],
          glow: scale([1, 0.46, 0.012], k),
          warmAt: [-0.6, 2.8, 0],
          warm: scale([0.33, 0.092, 0.012], gate(f, 46, 51, 56, 66)),
          key: scale([1.3, 0.7, 0.4], 1 - ramp(55, 68, f) * 0.82),
          ambient: [0.04, 0.024, 0.017],
        };
      },
    }),
    instance(scene, v.emerge, {
      origin: far,
      time: (f) => 92 + (f - 92) * 0.45,
      color: 0x927679,
      sigma: 1.71,
      erode: 0.05,
      at: dust(92),
    }),
    instance(scene, v.emergeNear, {
      origin: near,
      time: (f) => 101 + (f - 101) * 0.45,
      color: 0x97695e,
      sigma: 1.26,
      warp: 0.23,
      erode: 0.12,
      at: dust(101),
    }),
    instance(scene, v.ward, {
      origin: [0, 0],
      time: (f) =>
        keyed(
          [
            [175, 175],
            [193, 194],
            [254, 217],
          ],
          f,
        ),
      color: 0x837779,
      sigma: 0.72,
      erode: 0.13,
      at: (f) => ({
        fade: 0.45 * gate(f, 175, 182, 217, 258),
        key: [0.55, 0.36, 0.34],
        ambient: [0.12, 0.09, 0.1],
        glowAt: [0, 1, 0],
        glow: scale([0.56, 0.12, 0.04], gate(f, 175, 179, 193, 245)),
      }),
    }),
    instance(scene, v.pillar, {
      origin: [0, 0],
      time: (f) => f + 3,
      color: 0x67212b,
      warp: 0.37,
      sigma: 1.08,
      erode: 0.05,
      fireLow: [0.68, 0.06, 0.025],
      fireHigh: [1.55, 0.42, 0.11],
      at: (f) => ({
        fade: gate(f, 177, 182, 235, 282),
        fire: keyed(
          [
            [178, 1.8],
            [181, 3.2],
            [195, 1.5],
            [209, 0.68],
            [230, 0.12],
            [261, 0],
          ],
          f,
        ),
        glow: scale([1.45, 0.14, 0.045], gate(f, 177, 182, 201, 246)),
        glowAt: [0, 3.5, 0],
        key: [0.88, 0.32, 0.3],
      }),
    }),
    instance(scene, v.draw4, {
      origin: marks.sword0,
      order: 5.4,
      warp: 0.28,
      sigma: 1.62,
      erode: 0.13,
      color: 0xb6c4ea,
      shadow: 2.1,
      at: (f, { cast }) => {
        const p = cast.edge,
          k = keyed(
            [
              [278, 0.06],
              [285, 1.55],
              [290, 1.27],
              [296, 0.81],
              [309, 0.27],
              [325, 0.083],
              [334, 0],
            ],
            f,
          );
        return {
          fade: gate(f, 278, 285, 307, 334) * 0.84,
          glowAt: [p.x - marks.sword0[0], p.y, p.z - marks.sword0[1]],
          glow: scale([0.84, 1.23, 2.26], k),
          key: scale([0.42, 0.54, 1.02], k),
          ambient: [0.04, 0.057, 0.105],
        };
      },
    }),
    instance(scene, v.charge, {
      origin: marks.sword0,
      time: (f) =>
        keyed(
          [
            [280, 280],
            [289, 292],
            [305, 297],
            [327, 310],
          ],
          f,
        ),
      color: 0x939bbd,
      sigma: 0.74,
      erode: 0.16,
      shadow: 3.2,
      at: (f, { cast }) => {
        const p = cast.edge,
          k = keyed(
            [
              [281, 0.2],
              [285, 1.8],
              [290, 1.4],
              [296, 0.63],
              [305, 0.32],
              [321, 0.04],
            ],
            f,
          );
        return {
          fade: 0.57 * gate(f, 281, 286, 298, 325),
          glowAt: [p.x - marks.sword0[0], p.y, p.z - marks.sword0[1]],
          glow: scale([1.17, 1.54, 2.51], k),
          key: scale([0.48, 0.56, 0.81], k),
          ambient: [0.045, 0.05, 0.09],
        };
      },
    }),
    instance(scene, v.ink, {
      origin: [0, 0],
      localWarm: true,
      color: 0x8496b2,
      sigma: 0.52,
      erode: 0.055,
      at: (f) => ({
        fade: gate(f, 517, 532, 567, 571),
        key: [0.27, 0.48, 0.75],
        glowAt: [-0.48, 2.2, 0],
        glow: [0.85, 1.62, 2.76],
        warmAt: [1.43, 1.9, 0],
        warm: scale([8.8, 2.7, 0.31], ramp(546, 560, f)),
      }),
    }),
    instance(scene, v.rise, {
      origin: [0, 0],
      order: 5.2,
      time: (f) =>
        keyed(
          [
            [515, 521],
            [531, 546],
            [552, 557],
            [571, 571],
          ],
          f,
        ),
      localWarm: true,
      warp: 0.22,
      color: 0x9eaacc,
      sigma: 1.86,
      erode: 0.135,
      shadow: 3,
      at: (f) => ({
        fade: gate(f, 515, 530, 567, 571),
        glowAt: [-0.43, 1.62, 0.45],
        glow: [0.19, 0.8, 1.46],
        key: [0.67, 0.73, 1.22],
        warmAt: [1.21, 2.04, 1.08],
        warm: scale([3.5, 1.04, 0.05], ramp(535, 552, f)),
      }),
    }),
    instance(scene, v.fall4, {
      origin: [0, 0],
      order: 5.18,
      time: fallTime,
      warp: 0.18,
      tighten: 0.91,
      color: 0x8d95ae,
      sigma: 6.2,
      erode: 0.11,
      shadow: 4.3,
      at: (f) => {
        const k = keyed(
          [
            [570, 3],
            [580, 1.65],
            [589, 0.58],
            [604, 0.38],
            [624, 0.19],
            [648, 0],
          ],
          f,
        );
        return {
          fade: gate(f, 570, 577, 610, 648),
          key: scale([0.46, 0.48, 0.62], k),
          ambient: [0.048, 0.056, 0.082],
          glowAt: [-0.35, 2.55 - 1.42 * ramp(603, 640, f), 1.05],
          glow: scale([0.38, 1.52, 2.75], k + 1.15 * gate(f, 592, 603, 623, 647)),
          warmAt: [1.38, 0.88, 2.02],
          warm: scale([6.8, 3.55, 0.52], gate(f, 579, 585, 591, 605)),
        };
      },
    }),
    instance(scene, v.blast, {
      origin: [0.36, 0],
      tighten: 0.43,
      time: (f) =>
        keyed(
          [
            [567, 567],
            [588, 588],
            [610, 598],
            [650, 611],
          ],
          f,
        ),
      color: 0x828ba8,
      sigma: 2.75,
      erode: 0.2,
      shadow: 4.2,
      at: (f) => {
        const k = keyed(
          [
            [568, 6],
            [577, 4],
            [589, 0.88],
            [602, 0.28],
            [622, 0.055],
            [652, 0],
          ],
          f,
        );
        return {
          fade: (1 - 0.61 * gate(f, 576, 584, 591, 606)) * (1 - ramp(599, 653, f)),
          glowAt: [-0.55, 2.15, 0.65],
          glow: scale([0.16, 1.38, 2.58], k + 0.62 * gate(f, 593, 605, 620, 644)),
          warmAt: [1.02, 1.12, 0.85],
          warm: scale([7.4, 3.9, 0.38], gate(f, 577, 585, 593, 611)),
          key: scale([0.64, 0.66, 0.94], k),
          ambient: [0.036, 0.062, 0.135],
        };
      },
    }),
  ];
  const { heads, start, step } = v.fall4.meta;
  // Subtle ember shards at the leading edge of smoke trails (avoid oversized glowing balls).
  const bead = new T.OctahedronGeometry(0.024, 0),
    mat = new T.MeshBasicMaterial({ color: new T.Color(0.35, 1.15, 1.9), transparent: true, depthWrite: false });
  const tips = heads[0].map(() => {
    const m = new T.Mesh(bead, mat);
    scene.add(m);
    return m;
  });
  return {
    update(f, ctx) {
      list.forEach((i) => i.update(f, ctx));
      const x = Math.max(0, Math.min(heads.length - 1, (fallTime(f) - start) / step)),
        i = Math.min(heads.length - 2, Math.floor(x));
      mat.opacity = 0.52 * gate(f, 572, 578, 589, 602);
      tips.forEach((m, j) => {
        m.visible = mat.opacity > 0.002;
        if (m.visible) {
          m.position.fromArray(heads[i][j]).lerp(new T.Vector3(...heads[i + 1][j]), x - i);
          m.position.x *= 0.91;
          m.position.z *= 0.91;
        }
      });
    },
  };
}

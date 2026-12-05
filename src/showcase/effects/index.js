// Everything luminous that is not smoke: ground rings and the summoning circle, the phantom
// bell, flares, sword arcs, the lance beam and its helix, sparks, the out-of-focus petals of
// stopped time, the shock rings, and the lamps that put each effect's light on the scene.
// Every value is a function of the film frame, so any frame can be drawn on its own.
import * as T from "three/webgpu";
import { F, clamp, mix, ramp, gate, pulse, keyed, seeded } from "../timeline.js";

// ---- textures drawn once ----
function canvas(w, h, paint) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  paint(c.getContext("2d"), w, h);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}
const radial = (g, w, stops) => {
  const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  for (const [at, a] of stops) r.addColorStop(at, `rgba(255,255,255,${a})`);
  g.fillStyle = r;
  g.fillRect(0, 0, w, w);
};
const dotMap = () =>
  canvas(128, 128, (g, w) =>
    radial(g, w, [
      [0, 1],
      [0.18, 0.75],
      [0.5, 0.18],
      [1, 0],
    ]),
  );
const ringMap = () =>
  canvas(512, 512, (g, w) =>
    radial(g, w, [
      [0, 0],
      [0.74, 0],
      [0.9, 0.16],
      [0.95, 1],
      [0.975, 0.2],
      [1, 0],
    ]),
  );
// A four-pointed lens star over a soft core.
const starMap = () =>
  canvas(512, 512, (g, w) => {
    radial(g, w, [
      [0, 1],
      [0.06, 0.8],
      [0.22, 0.16],
      [0.6, 0.03],
      [1, 0],
    ]);
    g.globalCompositeOperation = "lighter";
    for (const [sx, sy] of [
      [1, 0.018],
      [0.014, 0.62],
      [0.5, 0.01],
    ]) {
      g.save();
      g.translate(w / 2, w / 2);
      if (sx === 0.5) g.rotate(Math.PI / 4);
      g.scale(sx, sy);
      const r = g.createRadialGradient(0, 0, 0, 0, 0, w / 2);
      r.addColorStop(0, "rgba(255,255,255,1)");
      r.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = r;
      g.beginPath();
      g.arc(0, 0, w / 2, 0, 7);
      g.fill();
      g.restore();
    }
  });
// The summoning circle: rings, a band of glyph marks, spokes.
const circleMap = () =>
  canvas(1024, 1024, (g, w) => {
    const c = w / 2,
      rnd = seeded(7);
    g.translate(c, c);
    g.strokeStyle = g.fillStyle = "#fff";
    g.shadowColor = "#fff";
    g.shadowBlur = 14;
    for (const [r, wide] of [
      [0.96, 7],
      [0.9, 2.5],
      [0.74, 4],
      [0.5, 6],
      [0.44, 2],
      [0.26, 3],
    ]) {
      g.lineWidth = wide;
      g.beginPath();
      g.arc(0, 0, r * c, 0, 7);
      g.stroke();
    }
    for (let i = 0; i < 44; i++) {
      g.save();
      g.rotate((i / 44) * Math.PI * 2);
      g.translate(0, -0.82 * c);
      g.lineWidth = 3;
      g.beginPath();
      for (let k = 0; k < 4; k++) {
        g.moveTo((rnd() - 0.5) * 22, (rnd() - 0.5) * 44);
        g.lineTo((rnd() - 0.5) * 22, (rnd() - 0.5) * 44);
      }
      g.stroke();
      g.restore();
    }
    g.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      g.rotate(Math.PI / 6);
      g.beginPath();
      g.moveTo(0, 0.5 * c);
      g.lineTo(0, 0.74 * c);
      g.stroke();
    }
    g.lineWidth = 3;
    for (let k = 0; k < 2; k++) {
      g.rotate(Math.PI / 6);
      g.beginPath();
      for (let i = 0; i <= 3; i++)
        g[i ? "lineTo" : "moveTo"](Math.sin((i * 2 * Math.PI) / 3) * 0.5 * c, -Math.cos((i * 2 * Math.PI) / 3) * 0.5 * c);
      g.stroke();
    }
  });
const glowing = (map, opts = {}) =>
  new T.MeshBasicMaterial({
    map,
    transparent: true,
    opacity: 0,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
    ...opts,
  });
const hdr = (r, g, b) => new T.Color().setRGB(r, g, b);

// Time as the debris and sparks feel it: nearly stopped between the lance and the detonation.
const STOP_RATE = 0.045;
// The lance is brightest as the beam crosses the pile, four frames before time stops.
const LANCE_PEAK = F.lanceFlash - 4;
const felt = (f) =>
  f <= F.timeStop
    ? f
    : f <= F.detonate
      ? F.timeStop + (f - F.timeStop) * STOP_RATE
      : F.timeStop + (F.detonate - F.timeStop) * STOP_RATE + (f - F.detonate);

export function createEffects(scene, camera, marks, lamps) {
  const maps = { dot: dotMap(), ring: ringMap(), star: starMap(), circle: circleMap() };
  const [c0x, c0z] = marks.caster0,
    [s0x, s0z] = marks.sword0,
    [s1x, s1z] = marks.sword1,
    [s2x, s2z] = marks.sword2,
    [nx, nz] = marks.near;
  const updates = [];
  const each = (fn) => updates.push(fn);

  // ---- flat on the ground ----
  const flat = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  let lift = 0.03;
  function decal(map, color, x, z) {
    const m = new T.Mesh(flat, glowing(map, { color }));
    m.position.set(x, (lift += 0.004), z);
    m.renderOrder = 3;
    scene.add(m);
    return (size, opacity, turn = 0) => {
      m.visible = opacity > 0.004;
      m.scale.setScalar(size);
      m.material.opacity = opacity;
      m.rotation.y = turn;
    };
  }
  // A ring that runs outward from a hit: [frame, centre, colour, from, to, frames, strength].
  const SHOCKS = [
    [F.closeFlash, [0, 0], hdr(2.6, 1.3, 0.4), 3, 13, 16, 0.045],
    [LANCE_PEAK, [0.45, -0.7], hdr(1.2, 1.6, 2.8), 2, 30, 14, 0.031],
    [F.detonate, [0, 0], hdr(1.0, 2.6, 3.0), 4, 60, 30, 0.032],
  ];
  for (const [at, [x, z], color, from, to, frames, power] of SHOCKS) {
    const set = decal(maps.ring, color, x, z);
    each((f) => {
      const k = (f - at) / frames;
      set(mix(from, to, 1 - (1 - clamp(k)) ** 2.4), k < 0 || k > 1 ? 0 : power * (1 - k) ** 1.5);
    });
  }
  // Heat under each rising half, and under the closed bell.
  for (const [x, z, from] of [
    [-nx, -nz, F.riseFar],
    [nx, nz, F.riseNear],
  ]) {
    const set = decal(maps.dot, hdr(2.2, 0.5, 0.16), x, z);
    each((f) => set(2.45, 0.018 * gate(f, from, from + 8, from + 46, from + 70) * (1 - ramp(F.slide, F.close, f))));
  }
  const ember = decal(maps.dot, hdr(2.4, 0.6, 0.2), 0, 0);
  const circle = decal(maps.circle, hdr(2.6, 1.25, 0.32), 0, 0),
    circleInner = decal(maps.circle, hdr(2.8, 0.7, 0.25), 0, 0);
  each((f) => {
    // The circle flares as the bell closes and is gone within half a second; the heat stays.
    const on = gate(f, 177, 179, F.wardFire + 9, F.wardFire + 52) + 0.6 * pulse(f, F.closeFlash, 8);
    ember(8, 0.065 * gate(f, F.close, F.wardFire + 4, F.fireOut - 30, F.fireOut));
    circle(8, 0.024 * on * (0.85 + 0.15 * Math.sin(f * 0.21)), f * 0.006);
    circleInner(5.4, 0.024 * on, -f * 0.014);
  });
  // What the detonation leaves glowing under the crystals.
  const pool = decal(maps.dot, hdr(0.4, 2.0, 2.4), 0.3, 0);
  each((f) => pool(10, 0.025 * gate(f, F.detonate, F.cloudFormed, F.cloudGone + 30, F.crystalsGone)));

  // ---- flares: sprites that always face the lens ----
  function flare(map, color) {
    const s = new T.Sprite(
      new T.SpriteMaterial({
        map,
        color,
        transparent: true,
        opacity: 0,
        blending: T.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      }),
    );
    s.renderOrder = 8;
    scene.add(s);
    return (x, y, z, size, opacity) => {
      s.visible = opacity > 0.004 && size > 0.01;
      s.position.set(x, y, z);
      s.scale.setScalar(size);
      s.material.opacity = opacity;
    };
  }
  const flares = {
    close: flare(maps.star, hdr(3.2, 1.7, 0.6)),
    heavy: flare(maps.star, hdr(1.6, 2.2, 3.4)),
    core: flare(maps.dot, hdr(1.2, 3.0, 3.4)),
    burst: flare(maps.star, hdr(2.2, 3.2, 3.4)),
    shell: flare(maps.ring, hdr(1.4, 2.8, 3.2)),
  };
  each((f, { cast }) => {
    flares.close(0, 2.2, 0, 1.4 * pulse(f, F.closeFlash, 2), f < F.close ? 0 : 1);
    flares.heavy(...cast.edge.toArray(), 2.4 * pulse(f, F.heavyFlare, 2.5), f < F.heavyFlare - 2 ? 0 : 1);

    // The light gathering in the pile while time is stopped, then the detonation's core.
    const gather = ramp(F.timeStop + 10, F.detonate, f);
    const after = keyed(
      [
        [F.detonate, 1],
        [F.cloudFormed, 0.3],
        [F.cloudGone, 0.1],
        [F.cloudGone + 40, 0],
      ],
      f,
    );
    flares.core(
      0,
      1.1,
      0,
      f < F.detonate ? 0.22 + 0.68 * gather : (4 + 14 * ramp(590, 622, f)) * after,
      f < F.timeStop ? 0 : f < F.detonate ? 0.18 * gather : after * (1 - 0.65 * ramp(589, 604, f)),
    );
    flares.burst(0, 1.2, 0, 14 * pulse(f, F.detonate, 2), f < F.detonate ? 0 : 1);
    const k = (f - F.detonate) / 22;
    flares.shell(0, 1.2, 0, 3 + 50 * clamp(k) ** 0.6, k < 0 || k > 1 ? 0 : 0.04 * (1 - k) ** 1.4);
  });

  // ---- sparks ----
  // [frame, count, origin, scatter of the origin, colour, speed lo..hi, upward bias, gravity, drag, life in frames, size]
  const BURSTS = [
    [F.ignite, 90, [c0x, 0.8, c0z], [0.4, 0.5, 0.4], [3, 1.7, 0.5], 1.5, 6, 0.8, 4, 1.5, 50, 0.07],
    [F.riseFar, 60, [-nx, 0.1, -nz], [1.3, 0.1, 1.3], [3, 1.0, 0.3], 1, 5, 1.4, 6, 1.2, 60, 0.06],
    [F.riseNear, 60, [nx, 0.1, nz], [1.3, 0.1, 1.3], [3, 1.0, 0.3], 1, 5, 1.4, 6, 1.2, 60, 0.07],
    [F.closeFlash, 160, [0, 1.2, 0], [1.4, 1.2, 1.4], [3.2, 1.3, 0.35], 2, 11, 0.5, 5, 1.6, 55, 0.08],
    // Embers carried up by the pillar.
    [F.wardFire, 150, [0, 1.5, 0], [1.8, 2.5, 1.8], [3.2, 0.7, 0.2], 0.3, 1.6, 2.2, -1.6, 0.4, 110, 0.06],
    [392, 220, [0, 1.6, 0], [1.0, 1.4, 1.0], [3.0, 2.6, 2.0], 3, 14, 0.5, 12, 1.2, 60, 0.07],
    // Thrown along the lance and caught in the air when time stops.
    [F.lanceFlash, 260, [0.45, 1.1, -0.7], [5.5, 1.1, 4.0], [1.8, 2.8, 3.6], 4, 30, 0.25, 6, 0.6, 130, 0.035],
    [F.detonate, 180, [0, 0.9, 0], [1.4, 0.6, 1.4], [1.5, 3.1, 3.6], 7, 32, 0.22, 9, 1.0, 75, 0.075],
  ];
  const MAX = BURSTS.reduce((n, b) => n + b[1], 0);
  const sparks = new T.InstancedMesh(new T.PlaneGeometry(1, 1), glowing(maps.dot, { opacity: 1 }), MAX);
  sparks.frustumCulled = false;
  sparks.renderOrder = 7;
  sparks.instanceMatrix.setUsage(T.DynamicDrawUsage);
  scene.add(sparks);
  const rnd = seeded(20260);
  const seeds = BURSTS.map(([, n, , spread, , lo, hi, lift]) =>
    Array.from({ length: n }, () => {
      const a = rnd() * Math.PI * 2,
        y = rnd() * 2 - 1 + lift,
        r = Math.sqrt(Math.max(0, 1 - Math.min(1, y * y))),
        s = mix(lo, hi, rnd() ** 2);
      return {
        v: [Math.cos(a) * r * s, y * s, Math.sin(a) * r * s],
        o: spread.map((w) => (rnd() * 2 - 1) * w),
        life: 0.45 + 0.55 * rnd(),
        size: 0.5 + rnd(),
      };
    }),
  );
  const m4 = new T.Matrix4(),
    p3 = new T.Vector3(),
    s3 = new T.Vector3(),
    v3 = new T.Vector3(),
    camR = new T.Vector3(),
    camU = new T.Vector3(),
    qRot = new T.Quaternion(),
    qSpin = new T.Quaternion(),
    zAxis = new T.Vector3(0, 0, 1),
    tint = new T.Color();
  sparks.setColorAt(0, tint.setRGB(1, 1, 1));
  each((f) => {
    let n = 0;
    camR.setFromMatrixColumn(camera.matrixWorld, 0);
    camU.setFromMatrixColumn(camera.matrixWorld, 1);
    BURSTS.forEach(([at, , origin, , rgb, , , , gravity, drag, life, size], b) => {
      const age = felt(f) - felt(at);
      if (f < at || age > life) return;
      const t = age / 60;
      const streak = at === F.detonate || at === F.lanceFlash;
      for (const s of seeds[b]) {
        const k = age / (life * s.life);
        if (k >= 1) continue;
        const run = (1 - Math.exp(-drag * t)) / drag;
        p3.set(
          origin[0] + s.o[0] + s.v[0] * run,
          Math.max(0.03, origin[1] + s.o[1] + s.v[1] * run - 0.5 * gravity * t * t),
          origin[2] + s.o[2] + s.v[2] * run,
        );
        const bright = (at === F.detonate ? 0.34 : 1) * (1 - k) ** 1.4,
          w = size * s.size * (0.6 + 0.4 * (1 - k));
        if (streak) {
          const decay = Math.exp(-drag * t);
          v3.set(s.v[0] * decay, s.v[1] * decay - gravity * t, s.v[2] * decay);
          const ang = Math.atan2(v3.dot(camU), v3.dot(camR));
          qSpin.setFromAxisAngle(zAxis, ang);
          qRot.copy(camera.quaternion).multiply(qSpin);
          const len = w * (at === F.detonate ? 2.4 + 2.2 * (1 - k) : 2.8);
          sparks.setMatrixAt(n, m4.compose(p3, qRot, s3.set(len, w * 0.28, w)));
        } else {
          sparks.setMatrixAt(n, m4.compose(p3, camera.quaternion, s3.set(w, w, w)));
        }
        sparks.setColorAt(n, tint.setRGB(rgb[0] * bright, rgb[1] * bright, rgb[2] * bright));
        n++;
      }
    });
    sparks.count = n;
    sparks.visible = n > 0;
    sparks.instanceMatrix.needsUpdate = true;
    sparks.instanceColor.needsUpdate = true;
  });

  // Cool grazing light reveals the engraved surface between impacts.
  const grazing = new T.PointLight(0x709fff, 0, 5, 1.8);
  grazing.position.set(0.1, 1.35, 1.84);
  scene.add(grazing);
  each((f) => {
    grazing.intensity = gate(f, 333, 354, 393, 416) * (1.8 + 8 * pulse(f, 391, 3));
  });
  // ---- the light each effect throws on the ground and the figures ----
  each((f, { cast }) => {
    const cs = cast.caster.position;
    const summon = gate(f, 80, 116, 170, 177);
    lamps.gold.position.set(cs.x + 0.71 * summon, 1.6 + 0.32 * summon, cs.z + 0.82 * summon);
    lamps.gold.intensity =
      5 * pulse(f, F.ignite, 3) * (f < F.ignite ? 0 : 1) +
      5.7 * gate(f, F.igniteOut, F.riseDone, F.slide, F.close) +
      (f >= 392 ? 10 * (1 - ramp(F.detonate, F.detonate + 6, f)) : 0);
    const rise = gate(f, F.riseFar, F.riseFar + 10, F.riseDone, F.close);
    lamps.fire.position.set(0, 2.6 + 1.2 * ramp(F.close, F.wardFire + 10, f), 0);
    lamps.fire.intensity =
      1.2 * rise +
      57 * pulse(f, F.closeFlash, 5) * (f < F.close ? 0 : 1) +
      18 * gate(f, F.close, F.wardFire + 6, F.fireOut - 30, F.fireOut) * (0.85 + 0.15 * Math.sin(f * 0.9));
    const hits = [F.dashHit, 344, 354, 364, 392].reduce((s, at) => s + pulse(f, at, 5), 0);
    const lancing = pulse(f, LANCE_PEAK, 5);
    if (f < F.lance) lamps.cold.position.copy(cast.edge);
    else lamps.cold.position.set(0.45, 1.4, -0.7);
    lamps.cold.intensity =
      0.94 * gate(f, F.chargeStart, F.chargeBurst, 304, F.dash) +
      3.7 * pulse(f, F.chargeBurst, 7) * (f < F.chargeBurst ? 0 : 1) +
      12 * hits +
      15 * lancing +
      4.1 * gate(f, F.timeStop, F.timeStop + 10, F.detonate - 2, F.detonate);
    lamps.burst.position.set(0, 1.52, 0.78);
    lamps.burst.intensity =
      (8 + 21 * ramp(F.timeStop + 10, F.detonate, f)) * ramp(470, 483, f) * (f < F.detonate ? 1 : 0) +
      (f >= F.detonate
        ? 60 * pulse(f, F.detonate, 3) +
          3 *
            keyed(
              [
                [F.detonate, 1],
                [F.cloudGone, 0.25],
                [F.crystalsGone, 0],
              ],
              f,
            )
        : 0);
  });

  return { update: (f, context) => updates.forEach((fn) => fn(f, context)) };
}

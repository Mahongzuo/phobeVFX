import * as T from "three/webgpu";
import { normalView, positionViewDirection, dot, abs, vec3, positionLocal, sin } from "three/tsl";
import { seeded, gate, ramp } from "../timeline.js";
const V = (...p) => new T.Vector3(...p),
  C = (...p) => new T.Color(...p),
  pi = Math.PI;
// Edge-on silhouettes keep clothing and hair readable in the fast exposures.
export function echoMaterial() {
  const m = new T.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    forceSinglePass: true,
  });
  const rim = abs(dot(normalView, positionViewDirection)).oneMinus().pow(3.1);
  const stria = sin(positionLocal.y.mul(160).add(positionLocal.x.mul(72)))
    .mul(0.24)
    .add(0.76);
  m.colorNode = vec3(0.32, 0.66, 1.55).mul(rim.mul(2.4).add(0.028)).mul(stria);
  return m;
}
// A narrow spectral boundary, a translucent folded interior and discontinuous filaments.
// Along-strip taper and camera-facing width are driven independently by the animation.
export function spectrum(kind = "veil") {
  const c = document.createElement("canvas");
  c.width = 2048;
  c.height = 512;
  const g = c.getContext("2d"),
    r = seeded(901),
    edge = kind === "rim",
    scar = kind === "scar",
    beam = kind === "beam";
  const d = g.createLinearGradient(0, 0, 0, 512);
  const stops = edge
    ? [
        [0, "#ff2a4000"],
        [0.14, "#ff4b2b"],
        [0.27, "#ffb347"],
        [0.42, "#e8ffff"],
        [0.52, "#7ef5ff"],
        [0.67, "#4d7dff"],
        [0.83, "#8b3dff"],
        [1, "#6c24ff00"],
      ]
    : scar
      ? [
          [0, "#3b4fb800"],
          [0.37, "#52469c22"],
          [0.455, "#8cb2ff78"],
          [0.478, "#dffaff"],
          [0.492, "#0c0c1600"],
          [0.538, "#0c0c1600"],
          [0.552, "#6a9cffaa"],
          [0.67, "#4a4ea81c"],
          [1, "#32329e00"],
        ]
      : beam
        ? [
            [0, "#5c6eff00"],
            [0.22, "#6c7ef810"],
            [0.39, "#9ad3ff48"],
            [0.455, "#e2fdff"],
            [0.5, "#ffffff"],
            [0.545, "#c2f4ff"],
            [0.61, "#4e5cc830"],
            [0.84, "#6f68f508"],
            [1, "#504fd600"],
          ]
        : [
            [0, "#4b5ee800"],
            [0.08, "#6a96ff18"],
            [0.135, "#b5e6ff96"],
            [0.152, "#f4ffff"],
            [0.168, "#8bdfff8a"],
            [0.25, "#4c6ae86e"],
            [0.46, "#2c36b848"],
            [0.74, "#2d1d9922"],
            [1, "#4e28d600"],
          ];
  for (const [t, v] of stops) d.addColorStop(t, v);
  g.fillStyle = d;
  g.fillRect(0, 0, c.width, c.height);
  if (!edge) {
    for (let i = 0; i < 360; i++) {
      const a = r() * 2260 - 340,
        y = r() ** 1.6 * 450 + 20,
        w = 80 + r() ** 1.8 * 1280,
        k = r(),
        q = r() * 6.28;
      g.globalCompositeOperation = i % 3 === 0 ? "destination-out" : "source-over";
      g.strokeStyle =
        i % 3 === 0 ? "rgba(0,0,0,.42)" : i % 5 ? "rgba(155,212,255," + (0.05 + 0.28 * k) + ")" : "rgba(235,248,255,.52)";
      g.lineWidth = i % 3 === 0 ? 1.5 + r() * 11 : 0.5 + r() ** 4 * 2.8;
      g.beginPath();
      for (let j = 0; j <= 40; j++) {
        const t = j / 40;
        g.lineTo(a + w * t, y + (beam ? 3.5 : 16) * Math.sin(t * 3.5 + q) + 4 * Math.sin(8 * t + q));
      }
      g.stroke();
    }
  }
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}
export function drawLight({ band, updates, cast, camera, veil, rim, beam }) {
  const core = band(beam, 72),
    wash = band(veil, 72),
    fringe = band(rim, 72);
  updates.push((f) => {
    const charge = gate(f, 248, 261, 319, 329),
      sweep = gate(f, 328, 331, 364, 371) + gate(f, 385, 389, 395, 402),
      last = gate(f, 449, 465, 476, 509);
    const k = charge * (0.11 + 0.89 * ramp(321, 327, f)) + sweep * 0.51 + last,
      dir = cast.tip.clone().sub(cast.base),
      n = dir.clone().cross(camera.getWorldDirection(V())).normalize();
    const reach = 0.14 + 0.93 * ramp(320, 327, f),
      bloom = gate(f, 278, 286, 293, 319);
    for (const [j, draw] of [core, wash, fringe].entries())
      draw(k > 0.001, (t) => {
        const u = t * reach,
          p = cast.base.clone().addScaledVector(dir, u),
          taper = Math.sin(pi * t) ** 0.58;
        const w = taper * [0.069, 0.17 + 0.39 * bloom, 0.017][j],
          off = j === 2 ? -0.053 * taper : 0;
        const e = k * taper * (j === 0 ? 2.3 : j === 1 ? 0.65 : 0.86) * (1 + bloom * 0.63);
        return [
          p.clone().addScaledVector(n, off - w * 0.42),
          p.clone().addScaledVector(n, off + w * 0.58),
          C(e, e, e * 1.17),
        ];
      });
  });
  // A fan opens from the animated luminous point. Its lobes shear and fade at different rates.
  for (let j = 0; j < 6; j++) {
    const body = band(veil),
      line = band(rim);
    updates.push((f) => {
      const age = f - 279 - j * 0.52,
        open = ramp(0, 13, age),
        decay = gate(age, 0, 5, 6, 27),
        r = 1.32 + 2.09 * open + 0.54 * ramp(13, 37, age);
      const right = V().setFromMatrixColumn(camera.matrixWorld, 0),
        up = V().setFromMatrixColumn(camera.matrixWorld, 1);
      const pivot = cast.edge.clone().lerp(cast.sword.position.clone().add(V(0, 1.14, 0.49)), open * 0.62);
      for (const [i, draw] of [body, line].entries())
        draw(decay > 0.001, (t) => {
          const a = j * 1.047 - 0.6 + age * 0.031 + t * (0.59 + open * 1.09),
            u = Math.sin(pi * t) ** 0.66;
          const d = r * (0.38 + 0.62 * t) * (0.78 + 0.18 * Math.sin(3 * a + j)),
            h = Math.sin(a),
            x = Math.cos(a);
          const p = pivot
            .clone()
            .addScaledVector(right, d * x)
            .addScaledVector(up, d * h * 0.64 + 0.14 * Math.sin(7 * t + j));
          const n = right.clone().multiplyScalar(x).addScaledVector(up, h).normalize(),
            w = (i ? 0.022 : 0.42 + 0.25 * open) * u;
          const k = decay * u * (i ? 0.36 : 0.43) * (1 - 0.44 * open);
          return [p, p.clone().addScaledVector(n, w), C(k, k * 1.12, k * 1.41)];
        });
    });
  }
  // Needle-like glints break off in two staggered waves across the foreground mist.
  const random = seeded(418);
  for (let j = 0; j < 58; j++) {
    const draw = band(beam, 10),
      a = random() * 2 * pi,
      birth = 278 + random() * 11,
      speed = 0.12 + 0.12 * random(),
      len = 0.055 + random() ** 2 * 0.2;
    updates.push((f) => {
      const age = f - birth,
        k = gate(age, 0, 2, 5, 14);
      draw(k > 0.002, (t) => {
        const v = a + 0.023 * age,
          d = 0.51 + age * speed + t * len,
          x = Math.cos(v),
          y = Math.sin(v);
        const p = cast.edge.clone().add(V(x * d + 0.28, y * d * 0.58, 0.63)),
          w = 0.017 * Math.sin(pi * t);
        return [p, p.clone().add(V(-y * w, x * w, 0)), C(4 * k, 4.4 * k, 5 * k)];
      });
    });
  }
  // The near veil crosses the hair, then drains outward with the blade.
  for (let j = 0; j < 3; j++) {
    const draw = band(veil, 110);
    updates.push((f) => {
      const k = gate(f, 277 + j, 286, 293, 316),
        u = ramp(278, 303, f);
      draw(k > 0.001, (t) => {
        const p = cast.edge
          .clone()
          .add(V(t * (2.76 + u) + 0.09 * j, Math.sin(t * 4 + j) * 0.37 + 0.28 * j - 0.24, 0.21 + 0.45 * t));
        const w = (0.39 + 0.54 * u) * Math.sin(pi * t),
          b = k * (1 - t) * 0.76;
        return [p, p.clone().add(V(0.12, w, 0.06)), C(b, b * 1.18, b * 1.79)];
      });
    });
  }
}

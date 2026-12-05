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
  const rim = abs(dot(normalView, positionViewDirection)).oneMinus().pow(2.3);
  const stria = sin(positionLocal.y.mul(144).add(positionLocal.x.mul(63)))
    .mul(0.18)
    .add(0.82);
  m.colorNode = vec3(0.42, 0.73, 1.48).mul(rim.mul(2.8).add(0.086)).mul(stria);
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
        [0, "#ff254600"],
        [0.08, "#ff493d"],
        [0.24, "#ffc260"],
        [0.39, "#c5ff73"],
        [0.51, "#73fff9"],
        [0.64, "#649aff"],
        [0.81, "#a458ff"],
        [1, "#8743ff00"],
      ]
    : scar
      ? [
          [0, "#5069cf00"],
          [0.35, "#7564b22c"],
          [0.45, "#adbfff87"],
          [0.475, "#e5faff"],
          [0.49, "#10101b00"],
          [0.54, "#10101b00"],
          [0.55, "#86acffba"],
          [0.69, "#6167bf24"],
          [1, "#4242bc00"],
        ]
      : beam
        ? [
            [0, "#7584ff00"],
            [0.19, "#8692fa14"],
            [0.36, "#b5dbff59"],
            [0.44, "#d9fbff"],
            [0.5, "#ffffff"],
            [0.56, "#c4f4ff"],
            [0.62, "#5b69cd39"],
            [0.87, "#8683ff0b"],
            [1, "#6261de00"],
          ]
        : [
            [0, "#6375f400"],
            [0.08, "#739afc14"],
            [0.14, "#a6d6ff83"],
            [0.155, "#ecffff"],
            [0.173, "#a6eaffad"],
            [0.27, "#8295efa6"],
            [0.48, "#494cd279"],
            [0.76, "#4934c335"],
            [1, "#6841ef00"],
          ];
  for (const [t, v] of stops) d.addColorStop(t, v);
  g.fillStyle = d;
  g.fillRect(0, 0, c.width, c.height);
  if (!edge) {
    for (let i = 0; i < 460; i++) {
      const a = r() * 2260 - 340,
        y = r() ** 1.5 * 472 + 15,
        w = 43 + r() ** 2 * 1160,
        k = r(),
        q = r() * 6.28;
      g.globalCompositeOperation = i % 4 ? "source-over" : "destination-out";
      g.strokeStyle =
        i % 4 === 0 ? "rgba(0,0,0,.45)" : i % 5 ? "rgba(172,214,255," + (0.08 + 0.41 * k) + ")" : "rgba(241,246,255,.66)";
      g.lineWidth = i % 4 === 0 ? 1 + r() * 12 : 0.6 + r() ** 4 * 4;
      g.beginPath();
      for (let j = 0; j <= 40; j++) {
        const t = j / 40;
        g.lineTo(a + w * t, y + (beam ? 5 : 24) * Math.sin(t * 4 + q) + 6 * Math.sin(9 * t + q) + r() * 1.7);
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

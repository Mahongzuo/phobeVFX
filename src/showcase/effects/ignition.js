import * as T from "three/webgpu";
import { gate, ramp, seeded, mix } from "../timeline.js";

const { sin, cos, exp, abs } = Math;
const gauss = (x) => exp(-x * x);
function field(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d"),
    pixels = g.createImageData(w, h),
    map = new T.CanvasTexture(c);
  map.generateMipmaps = false;
  map.minFilter = T.LinearFilter;
  return {
    map,
    paint(fn) {
      for (let j = 0, i = 0; j < h; j++)
        for (let x = 0; x < w; x++) {
          const rgb = fn((x + 0.5) / w, 1 - (j + 0.5) / h);
          for (const v of rgb) pixels.data[i++] = 255 * v;
          pixels.data[i++] = 255;
        }
      g.putImageData(pixels, 0, 0);
      map.needsUpdate = true;
    },
  };
}
// The two bright sectors are opposite portions of one optical ring.
// Red is on the inner edge, cyan on the outside. Leave the lower half almost clear.
function diffraction() {
  const tex = field(384, 384);
  tex.paint((u, v) => {
    const x = 2 * u - 1,
      y = 2 * v - 1,
      a = Math.atan2(y, x),
      d = (Math.hypot(x, y) - 0.76) * 16;
    const k =
      (gauss((x + 0.72) / 0.32) * gauss((y - 0.19) / 0.27) +
        0.84 * gauss((x - 0.75) / 0.29) * gauss((y + 0.05) / 0.23) +
        0.26 * gauss((x - 0.32) / 0.17) * gauss((y - 0.66) / 0.14)) *
      (0.83 + 0.12 * sin(52 * a) + 0.05 * cos(111 * a));
    return [k * gauss((d + 1.06) / 1.19), k * gauss(d / 0.97), k * gauss((d - 1.04) / 1.27)];
  });
  return tex.map;
}
const rand = seeded(17418),
  grid = Float32Array.from({ length: 16384 }, () => rand() * 2 - 1);
function noise(x, y) {
  const a = Math.floor(x),
    b = Math.floor(y),
    u = ramp(0, 1, x - a),
    v = ramp(0, 1, y - b);
  const at = (i, j) => grid[(i & 127) + 128 * (j & 127)];
  return mix(mix(at(a, b), at(a + 1, b), u), mix(at(a, b + 1), at(a + 1, b + 1), u), v);
}
// Advect the density along the diagonal jet. The hot root stays attached while
// the tips fork, fold back and break away at different rates.
function tongue(u, v, t) {
  const x = u * 1.24 - 0.085,
    y = (v - 0.27) * 0.98 - 0.46 * x;
  if (x < -0.055 || x > 1.09 || abs(y) > 0.39) return [0, 0, 0];
  const q = x - t * 0.062,
    n = noise(5 * q, 9 * y + t * 0.24),
    swirl = noise(10 * q + 1.1 * n, 15 * y - t * 0.13);
  const h = y - (0.025 + 0.062 * x) * n - 0.032 * swirl - 0.011 * noise(34 * q, 52 * y);
  const bend = 0.07 * sin(8 * x - t * 0.39);
  const root = gauss(h / (0.063 + 0.05 * x)) * (1 - ramp(0.14, 0.72, x));
  const main = gauss((h - bend * x - 0.07 * x) / (0.049 - 0.032 * x)) * (1 - ramp(0.59, 1.03, x));
  const fork = gauss((h + 0.19 * x + 0.047 * sin(13 * x - t * 0.54)) / (0.021 + 0.01 * x)) * (1 - ramp(0.42, 0.91, x));
  const curl = gauss((h + 0.071 * x - 0.055 * cos(14 * x - t * 0.43)) / 0.022) * (1 - ramp(0.48, 0.94, x));
  const filament = 0.5 + 0.5 * cos(89 * h + 6 * swirl + 3 * n + 12 * x - 0.35 * t);
  const k =
    (1 - ramp(0.16, 0.5, x) * 0.84 * (1 - filament)) *
    ramp(-0.048, 0.07, x) *
    (root + 0.86 * main + 0.68 * fork + 0.53 * curl) *
    Math.max(0, 0.87 + 0.38 * n + 0.46 * swirl + 0.12 * noise(47 * q, 55 * h));
  const heat = k * (1 - 0.73 * x);
  return [1 - exp(-2.2 * k), 0.89 * heat ** 1.28 + 0.083 * k, 0.14 * heat ** 2 + 0.006 * k];
}
export function ignition(scene, cast) {
  const chest = cast.caster.getObjectByName("mixamorigSpine2");
  const fire = field(320, 224);
  function sprite(map, color, order) {
    const s = new T.Sprite(
      new T.SpriteMaterial({
        map,
        color: new T.Color(...color),
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: T.AdditiveBlending,
      }),
    );
    scene.add(s);
    s.renderOrder = order;
    return s;
  }
  const halo = sprite(diffraction(), [0.25, 0.24, 0.22], 11),
    jet = sprite(fire.map, [2.1, 1.23, 0.66], 9);
  jet.center.set(0.069, 0.27);
  const light = new T.PointLight(0xff7129, 0, 3.2, 2);
  scene.add(light);
  const right = new T.Vector3(),
    up = new T.Vector3();
  let last = -1;
  return {
    update(f, { camera }) {
      const k = gate(f, 531, 548, 564, 570),
        p = gate(f, 536, 552, 566, 572);
      halo.visible = k > 0.001;
      jet.visible = p > 0.001;
      light.intensity = 0;
      if (!halo.visible && !jet.visible) return;
      chest.getWorldPosition(halo.position);
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      halo.position.addScaledVector(up, 0.16);
      halo.scale.setScalar(4.34 + 0.6 * ramp(531, 567, f));
      halo.material.opacity = k * (0.76 + 0.06 * sin(f * 0.53));
      jet.position.copy(halo.position).addScaledVector(right, 0.12);
      const size = (0.35 + 0.65 * ramp(536, 555, f)) * (1 + 0.035 * sin(f * 0.89));
      jet.scale.set(3.02 * size, 2.76 * size, 1);
      jet.material.opacity = p;
      light.position.copy(jet.position).addScaledVector(right, 1.06).addScaledVector(up, 0.58);
      light.intensity = p * (2.4 + 0.43 * sin(f * 1.23));
      if (jet.visible && f !== last) {
        fire.paint((x, y) => tongue(x, y, f - 540));
        last = f;
      }
    },
  };
}

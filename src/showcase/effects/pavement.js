import * as T from "three/webgpu";
import { seeded, ramp, gate } from "../timeline.js";
// Clip each stone by perpendicular bisectors. Adjacent cells use the same chipped
// edge in reverse order so the slab fits together before the pressure wave arrives.
function outline(p, seeds) {
  let poly = [
    [-4, -4],
    [4, -4],
    [4, 4],
    [-4, 4],
  ];
  for (const q of seeds) {
    if (q === p) continue;
    const dx = q[0] - p[0],
      dy = q[1] - p[1],
      d = (v) =>
        (v[0] - (p[0] + q[0]) / 2) * dx + (v[1] - (p[1] + q[1]) / 2) * dy;
    const out = [];
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length],
        u = d(a),
        v = d(b);
      if (u <= 0) out.push(a);
      if (u > 0 !== v > 0)
        out.push(a.map((x, j) => x + ((b[j] - x) * u) / (u - v)));
    });
    poly = out;
  }
  function split(a, b, n) {
    const x = b[0] - a[0],
      y = b[1] - a[1];
    if (!n || Math.hypot(x, y) < 0.07) return [a];
    const s =
      0.096 *
      Math.sin((a[0] + b[0]) * 31 + (a[1] + b[1]) * 57 + n) *
      (x < 0 ? -1 : 1);
    const m = [a[0] + x * 0.5 - y * s, a[1] + y * 0.5 + x * s];
    return [...split(a, m, n - 1), ...split(m, b, n - 1)];
  }
  return poly.flatMap((a, i) => split(a, poly[(i + 1) % poly.length], 3));
}
export function pavement(scene, stage, [ox, oz]) {
  const rand = seeded(3017),
    root = new T.Group();
  root.position.set(ox, 0, oz);
  scene.add(root);
  const seeds = Array.from({ length: 164 }, (_, i) => {
    const a = 2.399963 * i + rand() * 0.38,
      r = 4.25 * Math.sqrt((i + 0.1) / 164) * (0.89 + 0.21 * rand());
    return [r * Math.cos(a), r * Math.sin(a)];
  });
  const stone = stage.floor.material.clone();
  stone.side = T.DoubleSide;
  stone.vertexColors = true;
  stone.color.setRGB(0.6, 0.55, 0.63);
  const lip = new T.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    blending: T.AdditiveBlending,
  });
  const dark = new T.MeshBasicMaterial({ color: 0x0b0914, side: T.DoubleSide });
  function mesh(parent, mat, verts, colors, uv) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(verts, 3));
    if (colors)
      g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    if (uv) g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    const m = new T.Mesh(g, mat);
    parent.add(m);
    m.receiveShadow = mat === stone;
    m.renderOrder = mat === lip ? 3 : 0;
    return m;
  }
  const pieces = [];
  for (const p of seeds) {
    const [x, z] = p,
      r = Math.hypot(x, z);
    if (r > 2.91 + 0.27 * Math.sin(x * 3 + z * 2)) continue;
    const poly = outline(p, seeds),
      group = new T.Group(),
      top = [],
      rim = [],
      shade = [],
      uv = [],
      colors = [],
      sides = [],
      floor = [];
    const k = rand(),
      delay = 278 + r * 4.65 + rand() * 4,
      tilt = (0.37 + rand() * 0.63) * (1 - ramp(1.95, 3.3, r)),
      tone = 0.81 + 0.34 * rand();
    const rel = (v, y, s = 1) => [(v[0] - x) * s, y, (v[1] - z) * s];
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length],
        A = rel(a, 0, 0.951),
        B = rel(b, 0, 0.951),
        D = rel(a, -0.024),
        E = rel(b, -0.024);
      const verts = [[0, 0, 0], B, A, A, B, D, D, B, E];
      const fac = 0.25 + rand() * 0.74;
      verts.forEach((v, j) => {
        top.push(...v);
        uv.push(0.5 + (ox + x + v[0]) / 320, 0.5 - (oz + z + v[2]) / 320);
        const l = j < 3 ? tone : fac;
        shade.push(l, l, l);
      });
      sides.push(
        ...D,
        ...E,
        ...rel(a, -0.24),
        ...E,
        ...rel(a, -0.24),
        ...rel(b, -0.24),
      );
      floor.push(0, 0, 0, ...rel(a, 0, 1.14), ...rel(b, 0, 1.14));
      const h =
        (0.4 + 1.35 * Math.exp((-r * r) / 2.2)) *
        (0.15 + 0.85 * Math.max(0, (a[0] - x) * 1.8 + (a[1] - z) * 0.94)) *
        (0.24 + rand() ** 2 * 1.5);
      for (const v of [A, B, D, D, B, E]) {
        rim.push(v[0], v[1] + 0.003, v[2]);
        colors.push(0.57 * h, 0.83 * h, 1.57 * h);
      }
    });
    root.add(group);
    mesh(group, stone, top, shade, uv);
    mesh(group, dark, sides);
    mesh(group, lip, rim, colors);
    const voidPatch = mesh(root, dark, floor);
    voidPatch.position.set(x, 0.003, z);
    pieces.push({ group, voidPatch, x, z, r, k, delay, tilt });
  }
  return {
    update(f) {
      root.visible = f >= 278 && f < 403;
      if (!root.visible) return;
      lip.opacity =
        gate(f, 279, 287, 299, 328) *
        (0.88 + 0.66 * gate(f, 281, 285, 289, 298));
      for (const { group, voidPatch, x, z, r, k, delay, tilt } of pieces) {
        const open =
            ramp(delay, delay + 9, f) * (1 - ramp(354 + k * 14, 401, f)),
          shock = gate(f, delay, delay + 6, delay + 7, delay + 24);
        group.visible = voidPatch.visible = open > 0.001;
        if (!group.visible) continue;
        const lift =
          tilt *
          (0.032 + 0.083 * k + 0.098 * shock) *
          open *
          (r < 0.43 ? 0.19 : 1);
        group.position.set(
          x * (1 + 0.018 * open),
          0.006 + lift,
          z * (1 + 0.018 * open),
        );
        group.scale.set(1 - 0.031 * open, 1, 1 - 0.031 * open);
        group.rotation.set(
          lift * (k - 0.46) * 2.8,
          0.024 * open * (k - 0.5),
          lift * Math.sin(x * 9) * 1.3,
        );
        voidPatch.scale.setScalar(0.84 + 0.06 * open);
      }
    },
  };
}

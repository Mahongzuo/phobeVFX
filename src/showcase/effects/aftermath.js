import * as T from "three/webgpu";
import { seeded, ramp, gate, keyed } from "../timeline.js";
const { sin, cos, PI } = Math;
function surface(w, h, fn) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  fn(c.getContext("2d"), w, h);
  const map = new T.CanvasTexture(c);
  map.anisotropy = 12;
  map.colorSpace = T.SRGBColorSpace;
  return map;
}
// A persistent dark incision with a hot broken lip. Ash, embedded bright grains and
// larger reflected facets have different lifetimes, but share the same ground axis.
export function aftermath(scene) {
  const r = seeded(73141),
    jobs = [],
    C = (...x) => new T.Color(...x);
  const root = new T.Group();
  scene.add(root);
  const groove = surface(4096, 1024, (g, w, h) => {
    for (let i = 0; i < 150; i++) {
      const centre = i < 7,
        y = 512 + (r() - 0.5) * (centre ? 6 : 80),
        x = centre ? 0 : r() * w;
      g.strokeStyle = centre ? "rgba(3,6,14,.86)" : "rgba(12,7,18,.17)";
      g.lineWidth = centre ? 10 + r() * 10 : r() * 12;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(centre ? w : x + 30 + r() * 720, y + (r() - 0.5) * 7);
      g.stroke();
    }
    const d = g.createLinearGradient(0, 0, w, 0);
    for (const [k, a] of [
      [0, 0],
      [0.07, 1],
      [0.89, 1],
      [1, 0],
    ])
      d.addColorStop(k, "rgba(0,0,0," + a + ")");
    g.globalCompositeOperation = "destination-in";
    g.fillStyle = d;
    g.fillRect(0, 0, w, h);
  });
  const embers = surface(4096, 1024, (g, w, h) => {
    for (let i = 0; i < 16500; i++) {
      const t = r(),
        x = t * w,
        s = r() < 0.5 ? -1 : 1,
        y = h / 2 + s * (16 + Math.pow(r(), 2.45) * 308);
      const b = Math.sin(PI * t) ** 2 * (0.25 + 0.75 * Math.exp(-((t - 0.47) ** 2) / 0.034));
      g.globalAlpha = b * (0.19 + 0.81 * r()) * (1 - Math.abs(y - 512) / 340);
      g.fillStyle = i % 6 === 0 ? "#fff2bf" : i % 3 ? "#52e9ff" : "#9bceff";
      const a = 1 + 15 * r() ** 6;
      g.beginPath();
      g.moveTo(x - a, y);
      g.lineTo(x + 1, y - a * 0.52);
      g.lineTo(x + a * 1.4, y);
      g.lineTo(x, y + a * 0.66);
      g.fill();
    }
    for (let i = 0; i < 420; i++) {
      const x = r() * w,
        y = 512 + (r() < 0.5 ? -1 : 1) * (14 + 32 * r() ** 3);
      g.strokeStyle = i % 5 ? "#38e5ff" : "#ddffff";
      g.globalAlpha = 0.16 + r() * 0.47;
      g.lineWidth = 0.7 + r() * 3;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 15 + r() ** 3 * 390, y + 4 * r() - 2);
      g.stroke();
    }
  });
  const pool = surface(1024, 1024, (g, w) => {
    for (let i = 0; i < 1900; i++) {
      const x = (r() + r() + r() - 1.5) * 320,
        y = (r() + r() + r() - 1.5) * 290;
      const k = Math.exp(-(x * x + y * y) / 51000),
        a = (2 + r() ** 4 * 36) * (0.38 + k);
      g.globalAlpha = (0.05 + 0.4 * r()) * k;
      g.fillStyle = y > 40 && i % 3 === 0 ? "#ffd89c" : i % 3 ? "#268ebf" : "#7dfaff";
      g.beginPath();
      g.moveTo(512 + x - a, 512 + y);
      g.lineTo(512 + x, 512 + y - a * 0.74);
      g.lineTo(512 + x + a, 512 + y - 1);
      g.lineTo(512 + x + a * 0.15, 512 + y + a * 0.43);
      g.fill();
    }
  });
  const halo = surface(256, 256, (g, n) => {
    const d = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [k, a] of [
      [0, 1],
      [0.14, 0.74],
      [0.45, 0.19],
      [1, 0],
    ])
      d.addColorStop(k, "rgba(255,255,255," + a + ")");
    g.fillStyle = d;
    g.fillRect(0, 0, n, n);
  });
  function decal(map, color, w, h, x, z, y, add = true) {
    const m = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({
        map,
        color,
        transparent: true,
        depthWrite: false,
        blending: add ? T.AdditiveBlending : T.NormalBlending,
      }),
    );
    m.rotation.order = "YXZ";
    m.rotation.x = -PI / 2;
    m.rotation.y = -Math.atan(0.57);
    m.position.set(x, y, z);
    m.renderOrder = 2;
    root.add(m);
    return m;
  }
  const cut = decal(groove, C(1, 1, 1), 16.9, 4.2, 0.65, -0.52, 0.037, false),
    grains = decal(embers, C(1, 1, 1), 16.9, 4.2, 0.65, -0.52, 0.039),
    reflection = decal(pool, C(0.9, 1.1, 1.2), 8, 6.6, 0, 0.14, 0.032),
    light = decal(halo, C(0.035, 0.43, 0.58), 9.6, 4.6, 0, -0.71, 0.025),
    warm = decal(halo, C(0.63, 0.39, 0.19), 3.9, 2.3, 0.26, 0.67, 0.027);
  jobs.push((f) => {
    const hot = keyed(
      [
        [466, 0],
        [471, 0.69],
        [497, 0.46],
        [523, 0.92],
        [555, 1.2],
        [573, 0.41],
        [607, 0.19],
        [647, 0.17],
        [710, 0.085],
        [766, 0],
      ],
      f,
    );
    cut.material.opacity = 0.98 * gate(f, 466, 470, 711, 765);
    grains.material.opacity = gate(f, 466, 470, 704, 756);
    grains.material.color.setRGB(0.74 * hot, 1.97 * hot, 2.15 * hot);
    reflection.material.opacity = Math.min(1, hot);
    light.material.opacity = 0.54 * hot;
    warm.material.opacity = 0.3 * gate(f, 509, 547, 565, 584);
  });
  // Irregular, faceted bronze and turquoise flakes. A few larger pieces stay close
  // to the pile, while the lighter splinters fan out farther towards screen left.
  const rock = new T.OctahedronGeometry(1),
    pos = rock.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    pos.setXYZ(i, x + 0.36 * y - 0.22 * z, y + 0.16 * x, z + 0.19 * y + 0.24 * x);
  }
  rock.computeVertexNormals();
  const count = 560,
    mat = new T.MeshStandardMaterial({
      roughness: 0.38,
      metalness: 0.29,
      flatShading: true,
      transparent: true,
      depthWrite: false,
      emissive: 0x052535,
    }),
    chips = new T.InstancedMesh(rock, mat, count),
    o = new T.Object3D();
  chips.frustumCulled = false;
  chips.renderOrder = 3;
  root.add(chips);
  const seeds = Array.from({ length: count }, (_, i) => {
    const a = r() * 2 * PI,
      q = r(),
      k = r(),
      s = (0.023 + 0.17 * r() ** 3) * (1 - 0.47 * q),
      far = i % 4 === 0,
      x = far ? -1.2 - 4.36 * q : cos(a) * (0.24 + 3.33 * q),
      z = sin(a) * (0.28 + 2.09 * q) + x * 0.18 + 0.24,
      y = 0.36 + 3.94 * r(),
      spin = r() * 6.28;
    const c =
      i % 5 === 0
        ? C(0.065, 0.13, 0.49)
        : i % 6 === 0
          ? C(0.25, 0.27, 0.38)
          : i % 4
            ? C(0.04, 0.49, 0.65)
            : C(0.18, 0.86, 0.81);
    chips.setColorAt(i, c.multiplyScalar(0.19 + 1.42 * k * k));
    return { x, z, y, q, k, s, spin, a, far };
  });
  jobs.push((f) => {
    mat.opacity = gate(f, 468, 476, 731, 763) * 0.94;
    chips.visible = mat.opacity > 0.002;
    if (!chips.visible) return;
    for (let i = 0; i < count; i++) {
      const { x, z, y, q, k, s, spin, a, far } = seeds[i],
        air = i < 172;
      const fly = ramp(468, 480 + k * 5, f),
        fall = ramp(567, 596 + q * 23, f),
        bounce = Math.sin(PI * fall);
      const loose = air ? 1 : gate(f, 576 + k * 13, 594 + k * 15, 731, 763);
      const radius = air ? (1.49 * fly + 0.17 * bounce) * (1 - fall) + fall : 1;
      const h = air ? y * fly * (1 - fall) + bounce * 0.86 : 0,
        turn = (f - 468) * 0.004 + fly * 2.1 + fall * 5;
      o.position.set(x * radius + 0.37 * bounce * cos(a), 0.018 + s * 0.24 + h, z * radius + 0.29 * bounce * sin(a));
      o.rotation.set(0.19 * sin(a) + h * 0.62, spin + turn * k, 0.21 * cos(a) + h * spin);
      o.scale.set(1.21, 0.18 + 0.35 * k, 0.36 + 0.45 * q).multiplyScalar(s * loose * (air ? 1.16 : 1));
      o.updateMatrix();
      chips.setMatrixAt(i, o.matrix);
    }
    chips.instanceMatrix.needsUpdate = true;
  });
  const grit = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.MeshBasicMaterial({ map: halo, transparent: true, depthWrite: false, blending: T.AdditiveBlending }),
    1650,
  );
  root.add(grit);
  grit.frustumCulled = false;
  grit.renderOrder = 4;
  for (let i = 0; i < 1650; i++) {
    const a = r() * 2 * PI,
      d = 1 + 7 * r(),
      s = 0.019 + 0.055 * r() ** 4;
    o.position.set(cos(a) * d - 0.43, 0.021, sin(a) * d * 0.58);
    o.rotation.set(-PI / 2, 0, a);
    o.scale.set(2.5 * s, s, 1);
    o.updateMatrix();
    grit.setMatrixAt(i, o.matrix);
    grit.setColorAt(i, (i % 6 ? C(0.35, 0.72, 0.98) : C(1, 0.76, 0.41)).multiplyScalar(0.16 + 0.87 * r() ** 4));
  }
  jobs.push((f) => (grit.material.opacity = gate(f, 572, 607, 700, 771)));
  const starGlint = surface(256, 256, (g, n) => {
    const d = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    d.addColorStop(0, "rgba(255,255,255,1)");
    d.addColorStop(0.06, "rgba(255,248,225,0.68)");
    d.addColorStop(0.16, "rgba(255,210,130,0.09)");
    d.addColorStop(0.36, "rgba(255,180,80,0)");
    d.addColorStop(1, "rgba(255,180,80,0)");
    g.fillStyle = d;
    g.fillRect(0, 0, n, n);
    g.globalCompositeOperation = "lighter";
    for (const [sx, sy, rot] of [
      [0.95, 0.022, 0],
      [0.022, 0.88, 0],
      [0.44, 0.015, Math.PI / 4],
      [0.015, 0.44, Math.PI / 4],
    ]) {
      g.save();
      g.translate(128, 128);
      g.rotate(rot);
      g.scale(sx, sy);
      const r2 = g.createRadialGradient(0, 0, 0, 0, 0, 120);
      r2.addColorStop(0, "rgba(255,255,255,1)");
      r2.addColorStop(0.32, "rgba(255,235,190,0.38)");
      r2.addColorStop(1, "rgba(255,200,120,0)");
      g.fillStyle = r2;
      g.beginPath();
      g.arc(0, 0, 120, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  });
  // Crisp star glints separate from the right rim of the detonation smoke (matching UE sparkle flares).
  for (let i = 0; i < 23; i++) {
    const m = new T.Sprite(
      new T.SpriteMaterial({
        map: starGlint,
        color: i % 3 ? C(3.1, 2.0, 0.62) : C(2.9, 2.75, 2.4),
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    const a = r(),
      b = r(),
      s = 0.16 + 0.34 * r() ** 2.6;
    root.add(m);
    m.renderOrder = 9;
    jobs.push((f) => {
      const t = (f - 573 - a * 4) / 23,
        k = gate(t, 0, 0.21, 0.47, 1.09);
      m.visible = k > 0.001;
      if (!m.visible) return;
      m.position.set(0.78 + t * (1.8 + 4.1 * a), 1.48 + t * (0.45 + 4.4 * b) - t * t * 0.86, 1.68 + 0.31 * a);
      m.scale.set(s, s, 1);
      m.material.rotation = 0.32 * b + f * 0.01;
      m.material.opacity = k * (0.64 + 0.36 * sin(f * 0.7 + a * 8));
    });
  }
  // Thin, slowly drifting glints remain above the rubble after the larger sparks die.
  for (let i = 0; i < 84; i++) {
    const m = new T.Sprite(
      new T.SpriteMaterial({
        map: halo,
        color: C(0.23, 1.15, 1.84),
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    const birth = 570 + 119 * r(),
      life = 14 + r() * 39,
      side = r() < 0.5 ? -1 : 1,
      z = 12 * r() - 6,
      y = 0.22 + r() * 3.5,
      x = 1 + r() * 6;
    m.material.rotation = -0.17 + 0.16 * r();
    root.add(m);
    jobs.push((f) => {
      const t = (f - birth) / life;
      m.visible = t > 0 && t < 1;
      if (!m.visible) return;
      m.position.set(side * (x + t * 4.3), y - 0.61 * t, z + side * t * 2);
      m.scale.set(0.13 + 0.38 * (1 - t), 0.023, 1);
      m.material.opacity = gate(t, 0, 0.12, 0.38, 1) * (0.79 - 0.47 * ramp(610, 717, f));
    });
  }
  return {
    update(f) {
      root.visible = f >= 466 && f < 772;
      if (root.visible) for (const fn of jobs) fn(f);
    },
  };
}

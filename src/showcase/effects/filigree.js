import * as T from "three/webgpu";

import { gate, ramp, clamp, keyed, pulse, seeded } from "../timeline.js";
const V = (...a) => new T.Vector3(...a),
  C = (...a) => new T.Color(...a),
  tau = Math.PI * 2;
const add = { transparent: true, depthWrite: false, blending: T.AdditiveBlending };
function paint(n, fn) {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  fn(c.getContext("2d"), n);
  const m = new T.CanvasTexture(c);
  m.colorSpace = T.SRGBColorSpace;
  return m;
}
function halo(g, n) {
  const d = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  for (const [k, a] of [
    [0, 1],
    [0.22, 0.98],
    [0.49, 0.42],
    [0.85, 0.04],
    [1, 0],
  ])
    d.addColorStop(k, "rgba(255,255,255," + a + ")");
  g.fillStyle = d;
  g.fillRect(0, 0, n, n);
}
// Fracture cells share edges. Split dark crevices, exposed facets and the thin lit rim.
function fracture(scene, x, z, start, end, radius, cold, rand, each) {
  const tex = paint(1024, (g, n) => {
    g.translate(512, 512);
    const rings = [Array.from({ length: 13 }, (_, i) => [Math.cos((i * tau) / 13) * 47, Math.sin((i * tau) / 13) * 47])];
    for (let j = 1; j <= 3; j++)
      rings.push(
        Array.from({ length: 13 }, (_, i) => {
          const a = ((i + rand() * 0.58) * tau) / 13 + j * 0.21,
            r = (j - 0.52 + rand() * 0.9) * 138;
          return [Math.cos(a) * r, Math.sin(a) * r];
        }),
      );
    for (let j = 1; j <= 3; j++)
      for (let i = 0; i < 13; i++) {
        const k = (i + 1) % 13,
          p = [rings[j - 1][i], rings[j][i], rings[j][k], rings[j - 1][k]];
        if ((j === 3 && rand() < 0.45) || (j === 1 && i % 3 === 1)) continue;
        g.beginPath();
        for (const [u, v] of p) g.lineTo(u, v);
        g.closePath();
        g.fillStyle = rand() < 0.48 ? "rgba(6,4,11,.47)" : "rgba(97,96,117,.15)";
        g.fill();
        g.lineWidth = 3 + rand() * 8;
        g.strokeStyle = "rgba(7,5,12,.82)";
        g.stroke();
        g.beginPath();
        g.moveTo(...p[0]);
        g.lineTo(...p[1]);
        if (rand() < 0.4) g.lineTo(...p[2]);
        g.lineWidth = 0.8 + rand() * 4;
        g.strokeStyle = cold ? "rgba(199,213,255,.58)" : "rgba(151,87,71,.37)";
        g.stroke();
        for (let t = 0; t < 22; t++)
          g.fillRect(p[1][0] + rand() * 60 - 30, p[1][1] + rand() * 60 - 30, rand() * 4, rand() * 3);
      }
    g.globalCompositeOperation = "destination-in";
    const d = g.createRadialGradient(0, 0, 120, 0, 0, 485);
    d.addColorStop(0, "white");
    d.addColorStop(1, "transparent");
    g.fillStyle = d;
    g.fillRect(-512, -512, n, n);
  });
  const m = new T.Mesh(
    new T.PlaneGeometry(radius * 2, radius * 2),
    new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, 0.009, z);
  scene.add(m);
  const rocks = new T.InstancedMesh(
    new T.DodecahedronGeometry(1),
    new T.MeshStandardMaterial({ color: 0x463c44, roughness: 0.92 }),
    84,
  );
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  rocks.frustumCulled = false;
  scene.add(rocks);
  const data = Array.from({ length: 84 }, (_, i) => [rand() * tau, 0.21 + rand() * 0.53, rand() ** 3, 0.5 + rand(), i < 18]);
  const o = new T.Object3D();
  each((f) => {
    m.visible = rocks.visible = f >= start && f < end;
    if (!m.visible) return;
    const age = f - start,
      open = ramp(0, 6, age),
      fade = 1 - ramp(end - 19, end, f);
    m.scale.setScalar(0.43 + 0.57 * open);
    m.material.opacity =
      (start === 282 ? 0 : 1) * fade * open * (0.48 + 0.52 * pulse(f, start, 20)) * (start === 568 ? 0.05 : 1);
    data.forEach(([a, r, w, k, slab], i) => {
      const u = clamp((age - r * 3) / (k * 24)),
        s =
          (start === 44 ? 0.28 : start === 282 ? (slab ? 0 : 0.58) : 1) *
          radius *
          (slab ? 0.025 + 0.045 * w : 0.006 + 0.025 * w) *
          fade *
          open;
      const dist = radius * r * (slab ? 1 : 0.6 + 0.72 * u);
      o.position.set(
        x + Math.cos(a) * dist,
        (slab ? 0.052 : 0.025) + 4 * u * (1 - u) * (slab ? 0.07 : k * 0.74) - s * 0.18,
        z + Math.sin(a) * dist,
      );
      o.rotation.set((slab ? 0.14 : u * 5) * k, -a, (slab ? 0.22 : u * 3) * k);
      o.scale.set(s * 1.5, s * 0.38, s);
      o.updateMatrix();
      rocks.setMatrixAt(i, o.matrix);
    });
    rocks.instanceMatrix.needsUpdate = true;
  });
}
export function details(scene, camera, marks, cast) {
  const rand = seeded(2907),
    updates = [],
    each = (fn) => updates.push(fn),
    dot = paint(128, halo);
  const [x, z] = marks.sword0,
    [cx, cz] = marks.caster0,
    [nx, nz] = marks.near;
  fracture(scene, x, z, 282, 410, 3.25, true, rand, each);
  fracture(scene, nx, nz, 101, 216, 2.48, false, rand, each);
  fracture(scene, -nx, -nz, 92, 216, 2.48, false, rand, each);
  fracture(scene, cx, cz, 44, 119, 2.74, false, rand, each);
  fracture(scene, 0, 0, 568, 669, 7.6, true, rand, each);
  // Diffraction spikes, optical ghosts and the hot core share the animated grip point.
  const star = paint(1024, (g, n) => {
    g.translate(512, 512);
    g.globalCompositeOperation = "lighter";
    for (const [a, l, w, k] of [
      [0, 500, 6, 1],
      [1.57, 405, 5, 0.91],
      [0.77, 132, 2, 0.25],
      [2.32, 99, 2, 0.18],
      [0, 195, 24, 0.19],
      [1.57, 165, 21, 0.16],
    ]) {
      g.save();
      g.rotate(a);
      g.scale(l, w);
      g.globalAlpha = k;
      const d = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      d.addColorStop(0, "white");
      d.addColorStop(0.55, "#ffffff80");
      d.addColorStop(1, "#ffffff00");
      g.fillStyle = d;
      g.fillRect(-1, -1, 2, 2);
      g.restore();
    }
  });
  function sprite(map, color) {
    const s = new T.Sprite(new T.SpriteMaterial({ ...add, map, color, depthTest: false }));
    s.renderOrder = 9;
    scene.add(s);
    return s;
  }
  const spikes = sprite(star, C(2.5, 3.1, 4)),
    core = sprite(dot, C(4.6, 6.3, 9)),
    haze = sprite(dot, C(0.13, 0.23, 0.49));
  const iris = paint(512, (g, n) => {
    for (let i = 0; i < 100; i++) {
      g.strokeStyle = "hsla(" + (208 + i * 1.7) + ",74%,71%," + 0.032 * Math.sin(i * 0.0314) + ")";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(256, 256, 151 + i * 0.78, -2.99, -0.16);
      g.stroke();
    }
  });
  const prism = sprite(
    paint(256, (g) => {
      g.filter = "blur(12px)";
      for (let i = 0; i < 50; i++) {
        g.strokeStyle = `hsla(${i * 5},94%,64%,.45)`;
        g.lineWidth = 3;
        g.beginPath();
        g.arc(243, 246, 151 + i, -2.55, -1.98);
        g.stroke();
      }
    }),
    C(0.32, 0.31, 0.4),
  );
  const ghost = sprite(iris, C(0.39, 0.46, 0.78)),
    disc = sprite(dot, C(0.12, 0.15, 0.3));
  each((f) => {
    const p = cast.edge,
      k = keyed(
        [
          [248, 0],
          [259, 0.28],
          [276, 0.09],
          [283, 0.23],
          [285, 1],
          [295, 0.91],
          [307, 0.62],
          [322, 0.09],
          [326, 0],
        ],
        f,
      );
    for (const s of [spikes, core, haze, ghost, disc]) {
      s.visible = k > 0.002;
      s.position.copy(p);
      s.material.opacity = k;
    }
    spikes.scale.setScalar(0.72 + 2.85 * k);
    spikes.material.rotation = -0.31 + (f - 285) * 0.064;
    core.scale.setScalar(0.12 + 0.38 * k);
    haze.scale.setScalar(0.38 + 1.85 * k);
    ghost.scale.setScalar(4.9);
    ghost.material.rotation = 0.4;
    ghost.material.opacity = k * 0.38;
    prism.visible = k > 0.01;
    prism.position
      .copy(p)
      .addScaledVector(new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), -1.24)
      .addScaledVector(new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 1), 1.59);
    prism.scale.setScalar(1.12);
    prism.material.opacity = 0.18 * k * gate(f,278,285,300,316);
    const ndc = p.clone().project(camera);
    ndc.x *= 0.78;
    ndc.y *= 0.78;
    disc.position.copy(ndc.unproject(camera));
    disc.scale.setScalar(0.79);
    disc.material.opacity = k * 0.34;
  });
  const elements = [];
  for (let i = 0; i < 13; i++) {
    const a = i * 0.483 + 0.12 * Math.sin(i * 3),
      s = sprite(dot, C(5, 2.9, 0.045));
    s.position.set(cx + 2.03 * Math.cos(a), 0.11, cz + 2.03 * Math.sin(a));
    each((f) => {
      const k = gate(f, 44 + (i % 4), 48 + (i % 3), 50 + (i % 3), 55 + (i % 2));
      s.visible = k > 0.001;
      s.scale.set(0.17 + 0.48 * k, 0.044 + 0.14 * k, 1);
      s.material.rotation = Math.atan2(0.44 * Math.cos(a), Math.sin(a));
      s.material.opacity = k * (0.74 + 0.25 * Math.cos(i * 2.3));
    });
  }
  function mote(at, life, pos, vel, color, size, stretch = 1, gravity = 0, drag = 2) {
    elements.push({ at, life, pos, vel, color, size, stretch, gravity, drag, phase: rand() * tau });
  }
  // Broken chains of pin lights, with a few bright beads among much dimmer flecks.
  for (const [at, ox, oz, r, n] of [
    [46, cx, cz, 2.06, 620],
    [177, 0, 0, 4.04, 960],
  ]) {
    for (let i = 0; i < n; i++) {
      const a = rand() * tau,
        b = 0.5 + 0.5 * Math.sin(7 * a + 0.7 * Math.cos(13 * a)),
        q = rand();
      if (q > b * 0.76 + 0.035) continue;
      const rr = r * (0.94 + 0.09 * rand() + 0.019 * Math.sin(a * 5)),
        hot = rand() ** 7;
      mote(
        at + rand() * 3,
        6 + rand() * (at === 46 ? 12 : 32),
        V(ox + rr * Math.cos(a), 0.055 + rand() * 0.08, oz + rr * Math.sin(a)),
        V(0.24 * Math.cos(a), rand() * 0.33, 0.24 * Math.sin(a)),
        C(1, 0.49, 0.016).multiplyScalar(0.24 + hot * 4),
        0.021 + 0.042 * rand() + hot * 0.071,
        1.35,
      );
    }
  }
  for (let i = 0; i < 64; i++) {
    const t = 572 + rand() * 15;
    mote(
      t,
      13 + rand() * 34,
      V(0.63, 1.4, 0.26),
      V(6 + rand() * 18, rand() * 13, rand() * 9 - 4),
      C(4, 2.6, 0.85),
      0.04 + rand() ** 5 * 0.13,
      1.8,
      6,
      2.4,
    );
  }
  for (let i = 0; i < 175; i++) {
    const a = rand() * tau,
      t = 282 + rand() * 11,
      p = cast.trace(t, 3);
    mote(
      t,
      6 + rand() * 20,
      p,
      V(Math.cos(a) * (3 + rand() * 13), rand() * 6 - 2, Math.sin(a) * 11),
      C(0.94, 1.32, 2.14),
      0.015 + rand() * 0.031,
      1 + rand() * 6,
      3,
      2.7,
    );
  }
  // Multi-strand swept surfaces, sampled in world space. The inner edge stays on the blade.
  const silk = paint(512, (g, n) => {
    const d = g.createLinearGradient(0, 0, 0, n);
    for (const [u, a] of [
      [0, 0],
      [0.14, 0.26],
      [0.23, 0.7],
      [0.26, 0.23],
      [0.55, 0.09],
      [1, 0],
    ])
      d.addColorStop(u, "rgba(255,255,255," + a + ")");
    g.fillStyle = d;
    g.fillRect(0, 0, n, n);
    for (let i = 0; i < 52; i++) {
      g.strokeStyle = "rgba(255,255,255," + (0.09 + rand() * 0.69) + ")";
      g.lineWidth = 0.5 + rand() * 2;
      const y = rand() ** 2 * 310 + 30;
      g.beginPath();
      g.moveTo(0, y + rand() * 90);
      g.quadraticCurveTo(250, y - 60 * rand(), 512, y);
      g.stroke();
    }
  });
  for (const hit of [334, 344, 354, 364, 391]) {
    const heavy = hit === 391;
    for (let layer = 0; layer < 1; layer++) {
      const N = 96,
        g = new T.PlaneGeometry(1, 1, N, 1),
        pos = g.attributes.position;
      const colors = new T.Float32BufferAttribute(new Float32Array((N + 1) * 6), 3);
      g.setAttribute("color", colors);
      const m = new T.Mesh(
        g,
        new T.MeshBasicMaterial({ ...add, map: silk, vertexColors: true, side: T.DoubleSide, forceSinglePass: true }),
      );
      m.frustumCulled = false;
      m.renderOrder = 6;
      scene.add(m);
      const points = Array.from({ length: N + 1 }, (_, i) => {
        const t = hit - 4.6 + (i / N) * 10.3,
          root = cast.trace(t, 0),
          tip = cast.trace(t),
          dir = tip.clone().sub(root);
        const extension = 0.14 * Math.sin((i / N) * Math.PI) ** 0.7;
        return [t, root, dir, extension];
      });
      each((f) => {
        m.visible = f >= hit - 5 && f < hit + (heavy ? 24 : 32);
        if (!m.visible) return;
        for (let i = 0; i <= N; i++) {
          const [t, root, dir, ext] = points[i],
            age = f - t,
            k = 0.34 * ramp(0, 0.48, age) * (1 - ramp(1, 7, age)) * Math.sin((Math.PI * i) / N) ** 0.6;
          const front = pulse(f, t, 1.9),
            w = layer === 0 ? 0.67 : layer === 1 ? 0.084 : 0.037;
          const d =
            1 + ext * (layer === 0 ? 0.79 : 1 + layer * 0.11) + 0.08 * Math.sin(i * 0.11 + layer) + 0.13 * ramp(0, 17, age);
          for (let j = 0; j < 2; j++) {
            const n = i + j * (N + 1),
              p = root.clone().addScaledVector(dir, d - w * j);
            pos.setXYZ(n, p.x, p.y + 0.04 * layer, p.z);
            colors.setXYZ(n, k * (0.16 + 2.3 * front), k * (0.09 + 3.2 * front), k * (0.77 + 4.7 * front));
          }
        }
        pos.needsUpdate = colors.needsUpdate = true;
      });
    }
    for (let i = 0; i < 720; i++) {
      const t = hit - 4 + rand() * 9,
        p = cast.trace(t),
        d = p.clone().sub(cast.trace(t, 0)),
        u = rand(),
        floor = i % 2 === 0;
      p.addScaledVector(d, rand() * 1.35);
      if (floor) p.y = 0.035 + rand() * 0.09;
      const power = 0.12 + rand() ** 6 * 2.1;
      mote(
        t,
        14 + rand() * 36,
        p,
        V(rand() - 0.5, rand() * (floor ? 0.41 : 1.5), rand() - 0.5),
        C(0.56, 0.72, 1).multiplyScalar(power),
        0.012 + u * 0.026,
        1 + rand() * 2.8,
        0.42,
      );
    }
  }
  cast.update(0);
  const sparks = new T.InstancedMesh(
    new T.PlaneGeometry(1, 1),
    new T.MeshBasicMaterial({ ...add, map: dot }),
    elements.length,
  );
  sparks.setColorAt(0, C(1, 1, 1));
  sparks.frustumCulled = false;
  sparks.renderOrder = 7;
  scene.add(sparks);
  const o = new T.Object3D(),
    tint = C(),
    axis = V(),
    right = V(),
    up = V();
  each((f) => {
    let n = 0;
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    for (const e of elements) {
      const age = f - e.at;
      if (age < 0 || age >= e.life) continue;
      const t = age / 60,
        k = age / e.life,
        run = (1 - Math.exp(-e.drag * t)) / e.drag;
      o.position.copy(e.pos).addScaledVector(e.vel, run);
      o.position.y = Math.max(0.018, o.position.y - 0.5 * e.gravity * t * t);
      axis.copy(e.vel);
      axis.y -= e.gravity * t;
      o.quaternion.copy(camera.quaternion);
      o.rotateZ(Math.atan2(axis.dot(up), axis.dot(right)));
      o.scale.set(e.size * e.stretch, e.size, 1);
      o.updateMatrix();
      sparks.setMatrixAt(n, o.matrix);
      sparks.setColorAt(
        n++,
        tint.copy(e.color).multiplyScalar((1 - k) ** 1.15 * (0.84 + 0.16 * Math.sin(age * 0.72 + e.phase))),
      );
    }
    sparks.count = n;
    sparks.instanceMatrix.needsUpdate = true;
    if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true;
  });
  return { update: (f) => updates.forEach((fn) => fn(f)), spikes };
}

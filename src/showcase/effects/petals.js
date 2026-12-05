import * as T from "three/webgpu";
import { seeded, gate, ramp } from "../timeline.js";
export function petals(scene) {
  const rand = seeded(718),
    c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const g = c.getContext("2d"),
    d = g.createLinearGradient(0, 0, 0, 512);
  d.addColorStop(0, "#ffd6de");
  d.addColorStop(0.36, "#ee8fa9");
  d.addColorStop(1, "#842450");
  g.fillStyle = d;
  g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 53; i++) {
    g.strokeStyle = "rgba(255,210,211,.19)";
    g.beginPath();
    g.moveTo(128, 512);
    g.quadraticCurveTo(128 + rand() * 80 - 40, 216, rand() * 256, 0);
    g.stroke();
  }
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  // Soft out-of-focus foreground petal bokeh texture to restore shallow depth-of-field framing.
  const bokehCanvas = document.createElement("canvas");
  bokehCanvas.width = bokehCanvas.height = 256;
  const bg = bokehCanvas.getContext("2d");
  bg.filter = "blur(18px)";
  const bd = bg.createRadialGradient(128, 118, 12, 128, 128, 92);
  bd.addColorStop(0, "rgba(218, 92, 128, 0.92)");
  bd.addColorStop(0.55, "rgba(156, 48, 86, 0.68)");
  bd.addColorStop(0.88, "rgba(105, 34, 72, 0.22)");
  bd.addColorStop(1, "rgba(80, 22, 58, 0)");
  bg.fillStyle = bd;
  bg.beginPath();
  bg.ellipse(128, 128, 62, 86, 0.18, 0, Math.PI * 2);
  bg.fill();
  const bokehMap = new T.CanvasTexture(bokehCanvas);
  bokehMap.colorSpace = T.SRGBColorSpace;
  const geo = new T.PlaneGeometry(1, 1, 12, 16),
    p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2,
      t = p.getY(i) + 0.5,
      w = Math.sin(Math.PI * t) ** 0.59 * (0.19 + 0.29 * t);
    p.setXYZ(
      i,
      u * w + 0.1 * t * t,
      t - 0.5 - 0.14 * Math.exp(-u * u * 13) * t ** 5,
      0.48 * u * u * w + 0.31 * t * t + 0.06 * Math.sin(5 * t) * u,
    );
  }
  geo.computeVertexNormals();
  // Torn rose petals follow the ground contacts, turning edge-on as they fall.
  const early = Array.from({ length: 88 }, (_, i) => {
    const m = new T.Mesh(
      geo,
      new T.MeshStandardMaterial({
        map,
        emissiveMap: map,
        emissive: 0xffacb9,
        emissiveIntensity: 0.69,
        roughness: 0.72,
        side: T.DoubleSide,
        transparent: true,
        depthWrite: false,
      }),
    );
    scene.add(m);
    const hit = [332, 344, 354, 364, 392][i % 5],
      a = rand() * 6.28;
    return {
      m,
      at: hit + rand() * 5,
      x: hit === 332 ? rand() * 3 - 1 : 1.3 * Math.cos(a),
      z: hit === 332 ? 2.1 + rand() * 0.6 : 1.7 * Math.sin(a),
      a,
      k: rand(),
      s: 0.051 + 0.104 * rand() ** 2,
    };
  });
  const list = Array.from({ length: 104 }, (_, i) => {
    const m = new T.Mesh(
      geo,
      new T.MeshStandardMaterial({
        map,
        side: T.DoubleSide,
        roughness: 0.78,
        transparent: true,
        depthWrite: false,
        emissiveMap: map,
        emissive: 0x9e466c,
        emissiveIntensity: 0.18,
        color: i % 3 ? 0xa5749e : 0x735b9e,
      }),
    );
    scene.add(m);
    const a = rand() * 6.28,
      r = 0.8 + rand() * 6;
    return {
      m,
      a,
      r,
      y: 0.2 + rand() * 4.4,
      k: 0.45 + rand(),
      // Keep sharp geometry petals modest in size; let the dedicated bokeh layer handle near-lens framing.
      s: i % 11 === 0 ? 0.19 + 0.11 * rand() : 0.054 + 0.135 * rand(),
      phase: rand() * 6.28,
    };
  });
  // Near-camera out-of-focus bokeh petals around screen periphery (keeps center action clear).
  const bokehSpecs = [
    [-0.78, 0.64, 0.62, 0.28, 0.34, 0.35],
    [-0.58, 0.76, 0.46, -0.4, 0.26, 0.26],
    [0.72, 0.68, 0.78, 0.55, 0.38, 0.42],
    [0.42, 0.72, 0.56, -0.22, 0.3, 0.24],
    [0.82, 0.22, 0.54, 0.82, 0.32, 0.28],
    [0.64, -0.68, 0.96, -0.35, 0.44, 0.36],
    [0.32, -0.78, 0.66, 0.42, 0.34, 0.28],
    [-0.72, -0.62, 0.74, -0.65, 0.38, 0.32],
    [-0.86, -0.14, 0.58, 0.22, 0.28, 0.24],
    [0.14, 0.46, 0.48, 0.7, 0.25, 0.22],
    [-0.36, -0.74, 0.52, -0.18, 0.28, 0.22],
    [0.86, -0.44, 0.72, 0.61, 0.36, 0.32],
  ];
  const bokehList = bokehSpecs.map(([nx, ny, size, rot, maxAlpha, driftScale], i) => {
    const s = new T.Sprite(
      new T.SpriteMaterial({
        map: bokehMap,
        color: i % 2 ? 0xc86488 : 0x984672,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      }),
    );
    s.renderOrder = 12;
    scene.add(s);
    return { s, nx, ny, size, rot, maxAlpha, driftScale, phase: rand() * 6.28 };
  });
  const camFwd = new T.Vector3(),
    camRight = new T.Vector3(),
    camUp = new T.Vector3();
  return {
    update(f, ctx) {
      for (const { m, at, x, z, a, k, s } of early) {
        const t = (f - at) / 60;
        m.visible = t >= 0 && t < 1.19;
        if (!m.visible) continue;
        const h = Math.max(0.031, 0.08 + (1.1 + 2.61 * k) * t - 4.1 * t * t);
        m.position.set(x + Math.cos(a) * t * 2.6, h, z + Math.sin(a) * t * 1.7);
        m.scale.setScalar(s);
        m.rotation.set(h < 0.04 ? -1.5 : a + 5 * t, h < 0.04 ? 0 : 2 * a + 4 * t, a + t * 2);
        m.material.opacity = gate(t, 0, 0.055, 0.53, 1.19);
      }
      const on = gate(f, 466, 477, 735, 805),
        t = (Math.min(568, f) - 466) * 0.006 + Math.max(0, f - 568) / 60;
      for (const { m, a, r, y, k, s, phase } of list) {
        m.visible = on > 0.001;
        if (!m.visible) continue;
        const drift = ramp(568, 625, f),
          h = Math.max(0.035, y + drift * 1.25 - Math.max(0, t - 1.1) * 1.74 * k);
        const b = a + t * 0.37 * k,
          rad = r * (0.36 + 0.64 * ramp(466, 477, f)) + drift * (1.7 + k) + 0.34 * Math.sin(t * 2 + phase);
        m.position.set(Math.cos(b) * rad, h, Math.sin(b) * rad);
        m.rotation.set(
          h < 0.04 ? -Math.PI / 2 : phase + t * 2.6 * k,
          h < 0.04 ? 0 : t * 1.9 + phase,
          b + Math.sin(t * 3 + phase),
        );
        m.scale.setScalar(s);
        m.material.opacity = on * (0.76 - 0.48 * ramp(630, 742, f));
      }
      const bokehOn = gate(f, 467, 478, 566, 610);
      const cam = ctx?.camera;
      if (cam && bokehOn > 0.001) {
        cam.getWorldDirection(camFwd);
        camRight.setFromMatrixColumn(cam.matrixWorld, 0);
        camUp.setFromMatrixColumn(cam.matrixWorld, 1);
        const dist = 2.6;
        const halfH = Math.tan((cam.fov * Math.PI) / 360) * dist;
        const halfW = halfH * cam.aspect;
        const blast = ramp(568, 608, f);
        for (const b of bokehList) {
          b.s.visible = true;
          const swayX = Math.sin(t * 1.6 + b.phase) * 0.06 * b.driftScale + blast * Math.sign(b.nx) * 0.35;
          const swayY = Math.cos(t * 1.3 + b.phase) * 0.05 * b.driftScale - blast * 0.18;
          b.s.position
            .copy(cam.position)
            .addScaledVector(camFwd, dist)
            .addScaledVector(camRight, (b.nx + swayX) * halfW)
            .addScaledVector(camUp, (b.ny + swayY) * halfH);
          b.s.scale.set(b.size * 0.92, b.size * 1.18, 1);
          b.s.material.rotation = b.rot + t * 0.45 * b.driftScale;
          b.s.material.opacity = bokehOn * b.maxAlpha * (1 - 0.55 * blast);
        }
      } else {
        for (const b of bokehList) b.s.visible = false;
      }
    },
  };
}

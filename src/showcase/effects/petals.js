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
        roughness: 0.8,
        transparent: true,
        depthWrite: false,
        emissiveMap: map,
        emissive: 0xcd7292,
        emissiveIntensity: 0.24,
        color: i % 3 ? 0xc79ac3 : 0x9076ba,
      }),
    );
    scene.add(m);
    const a = rand() * 6.28,
      r = 0.7 + rand() * 6;
    return {
      m,
      a,
      r,
      y: 0.2 + rand() * 4.4,
      k: 0.45 + rand(),
      s: i % 11 === 0 ? 0.41 + 0.26 * rand() : 0.058 + 0.17 * rand(),
      phase: rand() * 6.28,
    };
  });
  return {
    update(f) {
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
        m.material.opacity = on * (0.82 - 0.5 * ramp(630, 742, f));
      }
    },
  };
}

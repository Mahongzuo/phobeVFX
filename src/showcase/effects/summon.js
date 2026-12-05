import * as T from "three/webgpu";
import { gate, ramp, seeded, clamp, mix } from "../timeline.js";
const tau = 2 * Math.PI,
  { sin, cos, exp } = Math,
  C = (...v) => new T.Color(...v);
function paint(n, draw) {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  draw(c.getContext("2d"), n);
  return new T.CanvasTexture(c);
}
// Smooth turbulent folds with independent coverage and edge lighting. Each sheet
// travels on a world-space path, with the bell and floor occluding the far side.
function cloud(seed, fold) {
  const rnd = seeded(seed),
    noise = Float32Array.from({ length: 65536 }, () => rnd() - 0.5);
  function n(x, y) {
    const i = Math.floor(x),
      j = Math.floor(y),
      a = x - i,
      b = y - j,
      k = i + 256 * j,
      u = a * a * (3 - 2 * a),
      v = b * b * (3 - 2 * b);
    return mix(
      mix(noise[k & 65535], noise[(k + 1) & 65535], u),
      mix(noise[(k + 256) & 65535], noise[(k + 257) & 65535], u),
      v,
    );
  }
  function fb(x, y) {
    return (
      n(x, y) +
      0.5 * n(2 * x, 2 * y) +
      0.24 * n(4 * x, 4 * y) +
      0.11 * n(8 * x, 8 * y) +
      0.052 * n(16 * x, 16 * y) +
      0.025 * n(32 * x, 32 * y)
    );
  }
  return paint(384, (g, s) => {
    const pix = g.createImageData(s, s),
      d = pix.data;
    for (let j = 0; j < s; j++)
      for (let i = 0; i < s; i++) {
        const x = (2 * i) / s - 1,
          y = (2 * j) / s - 1,
          r = Math.hypot(x, y),
          k = 4 * (i + j * s);
        if (r >= 1) continue;
        const u = x + 0.32 * fb(x * 2 + 4, y * 2),
          v = y + 0.26 * fb(x * 2, y * 2 + 9),
          q = fb(4 * u, 4 * v),
          b = Math.hypot(u + 0.13 * sin(5 * v), v) + 0.065 * q;
        const lip = exp(-((b - 0.56) ** 2) / 0.00065),
          curl = exp(-((b - 0.48) ** 2) / 0.009);
        const density = clamp(0.95 - 1.23 * b + q * 0.73),
          edge = clamp((1 - r) * 4);
        const a = fold
          ? (0.27 * density + 0.49 * lip + 0.36 * curl + 0.12 * exp(-((b - 0.28) ** 2) / 0.0008)) *
            (0.67 + 0.46 * sin(4 * u - 2 * v) + 0.27 * q)
          : density ** 1.35;
        const l = fold ? 0.32 + 0.68 * lip + 0.29 * curl : clamp(0.66 + 0.48 * q - 0.3 * v);
        d[k] = d[k + 1] = d[k + 2] = 255 * l;
        d[k + 3] = 255 * edge * clamp(a);
      }
    g.putImageData(pix, 0, 0);
  });
}
function seal(rand) {
  return paint(1536, (g, n) => {
    g.translate(n / 2, n / 2);
    // Warm translucent amber disc body with crisp double-ring luminescence.
    const disc = g.createRadialGradient(0, 0, 170, 0, 0, 710);
    disc.addColorStop(0, "rgba(255,145,48,0)");
    disc.addColorStop(0.45, "rgba(255,160,55,0.08)");
    disc.addColorStop(0.62, "rgba(255,195,90,0.16)");
    disc.addColorStop(0.86, "rgba(255,140,42,0.07)");
    disc.addColorStop(0.96, "rgba(255,185,82,0.19)");
    disc.addColorStop(1, "rgba(255,120,30,0)");
    g.fillStyle = disc;
    g.beginPath();
    g.arc(0, 0, 710, 0, tau);
    g.fill();
    g.strokeStyle = g.fillStyle = "white";
    g.shadowColor = "rgba(255,215,120,0.85)";
    g.shadowBlur = 10;
    for (const [r, lw] of [
      [302, 5.2],
      [314, 2.2],
      [396, 6.0],
      [408, 2.4],
      [438, 3.6],
      [672, 4.4],
      [688, 2.4],
    ]) {
      for (let i = 0; i < 48; i++) {
        const a = (tau * i) / 48;
        g.globalAlpha = 0.28 + 0.72 * rand();
        g.lineWidth = lw;
        g.beginPath();
        g.arc(0, 0, r, a, a + 0.136 * (rand() < 0.11 ? 0.22 : 1));
        g.stroke();
      }
    }
    g.shadowBlur = 6;
    for (let j = 0; j < 8; j++) {
      g.rotate(tau / 8);
      g.globalAlpha = 0.82;
      g.lineWidth = 4.2;
      g.beginPath();
      g.moveTo(-76, 423);
      g.bezierCurveTo(-24, 429, -8, 460, 10, 445);
      g.bezierCurveTo(33, 424, -11, 413, 0, 440);
      g.quadraticCurveTo(27, 456, 76, 423);
      g.stroke();
    }
    g.shadowBlur = 0;
    for (let i = 0; i < 260; i++) {
      const a = rand() * tau,
        r = 536 + rand() * 16;
      g.globalAlpha = rand() ** 1.7;
      g.beginPath();
      g.ellipse(r * cos(a), r * sin(a), 1.4 + rand() * 3.8, 1.8, a + Math.PI / 2, 0, tau);
      g.fill();
    }
  });
}
function glyph(ch, rand) {
  return paint(384, (g, n) => {
    g.translate(192, 193);
    g.transform(0.84, -0.14, -0.14, 1.04, 0, 0);
    g.font = "900 286px 'FangSong', 'KaiTi', 'STKaiti', serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    // Layered calligraphy halo + crisp dry-brush energy stroke instead of crude boxy cutouts.
    g.shadowColor = "rgba(255,165,40,0.95)";
    g.shadowBlur = 22;
    g.lineWidth = 10;
    g.strokeStyle = "rgba(255,215,110,0.62)";
    g.strokeText(ch, 0, 0);
    g.shadowBlur = 8;
    g.fillStyle = "white";
    g.fillText(ch, 0, 0);
    g.shadowBlur = 0;
    // Subtle organic brush-bristle erosion along diagonal stroke direction.
    g.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 240; i++) {
      const x = rand() * 340 - 170,
        y = rand() * 340 - 170,
        len = 12 + rand() * 34,
        ang = -0.35 + (rand() - 0.5) * 0.55;
      g.globalAlpha = 0.16 + rand() * 0.34;
      g.lineWidth = 0.8 + rand() * 2.2;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + cos(ang) * len, y + sin(ang) * len);
      g.stroke();
    }
  });
}
export function summon(scene, bell) {
  const rand = seeded(9732),
    root = new T.Group(),
    jobs = [];
  scene.add(root);
  const smoke = [1, 2, 3, 4].map((i) => cloud(i, false)),
    fold = [6, 7, 8].map((i) => cloud(i, true));
  const dot = paint(128, (g, n) => {
    const d = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [k, a] of [
      [0, 1],
      [0.045, 1],
      [0.12, 0.57],
      [0.28, 0.17],
      [0.61, 0.032],
      [1, 0],
    ])
      d.addColorStop(k, "rgba(255,255,255," + a + ")");
    g.fillStyle = d;
    g.fillRect(0, 0, n, n);
  });
  function sprite(map, color, add = false, order = 6) {
    const o = new T.Sprite(
      new T.SpriteMaterial({
        map,
        color,
        transparent: true,
        depthWrite: false,
        blending: add ? T.AdditiveBlending : T.NormalBlending,
      }),
    );
    o.renderOrder = order;
    root.add(o);
    return o;
  }
  function set(o, a, x, y, z, w, h = w, rot = 0) {
    o.visible = a > 0.001;
    if (!o.visible) return;
    o.position.set(x, y, z);
    o.scale.set(w, h, 1);
    o.material.opacity = Math.min(1, a);
    if (o.isSprite) o.material.rotation = rot;
  }
  const plane = (map, color, add) => {
    const m = new T.Mesh(
      new T.PlaneGeometry(),
      new T.MeshBasicMaterial({
        map,
        color,
        transparent: true,
        depthWrite: false,
        blending: add ? T.AdditiveBlending : T.NormalBlending,
      }),
    );
    m.rotation.x = -Math.PI / 2;
    m.renderOrder = 2;
    root.add(m);
    return m;
  };
  const ring = plane(seal(rand), C(2.15, 0.92, 0.18), true);
  jobs.push((f) => {
    const t = ramp(177, 209, f);
    ring.visible = f > 177 && f < 246;
    ring.scale.setScalar(8.4 + 2.9 * t);
    ring.rotation.z = 0.012 * (f - 177);
    ring.position.y = 0.041;
    ring.material.opacity = 0.78 * gate(f, 177, 179, 211, 246);
  });
  // Amber rolling fronts, with dark smoke underneath and gaps between the ejected lobes.
  for (const [x, y, z, w, h] of [
    [-0.46, 3.24, 0, 2.64, 2.93],
    [0.39, 2.49, 0.63, 1.95, 2.64],
    [-1.64, 0.94, 1, 2.1, 1.67],
    [1.38, 1.9, -0.1, 1.36, 1.64],
    [0.18, 1.14, 1.28, 2.36, 1.77],
    [-0.72, 1.65, 0.85, 1.53, 1.4],
  ]) {
    for (let i = 0; i < 5; i++) {
      const a = rand() * tau,
        k = rand(),
        o = sprite(
          i < 2 ? fold[Math.floor(rand() * 3)] : smoke[i % 4],
          i < 2 ? C(0.96, 0.28, 0.032) : i === 2 ? C(0.015, 0.002, 0.002) : C(0.39, 0.093, 0.012),
          i < 2,
          i === 2 ? 4 : 7,
        );
      jobs.push((f) => {
        const t = clamp((f - 43 - k * 3) / 19),
          s = 0.44 + 1.04 * t;
        set(
          o,
          gate(f, 43 + k * 3, 48, 54 + k * 3, 68 + k * 7) * (i < 2 ? 0.31 : 0.46),
          x * (0.52 + t * 0.77) + 0.32 * cos(a),
          y * (0.22 + 1.19 * t) + 0.32 * sin(a),
          z,
          w * s,
          h * s,
          a + t * (k - 0.5) * 2,
        );
      });
    }
  }
  for (let i = 0; i < 32; i++) {
    const a = i * 2.4,
      k = rand(),
      o = sprite(smoke[i % 4], C(0.005, 0.0006, 0.001));
    jobs.push((f) => {
      const r = (1.3 + 0.86 * k) * (0.65 + 0.47 * ramp(43, 58, f));
      set(o, 0.91 * gate(f, 43, 49, 57, 84), cos(a) * r, 0.2 + 0.27 * k, sin(a) * r, 2.45, 1.55, a + f * 0.008);
    });
  }
  // Suspended ink, red-lit low dust and the long wakes from both launch sites.
  for (let side = 0; side < 2; side++) {
    const h = bell.halves[side],
      start = side ? 93 : 102,
      sign = side ? -1 : 1,
      base = bell.near.clone().multiplyScalar(sign);
    for (let i = 0; i < 48; i++) {
      const a = rand() * tau,
        k = rand(),
        ink = i < 26,
        r = 0.89 + rand() * 0.72;
      const o = sprite(
        smoke[i % 4],
        ink
          ? i % 3
            ? C(0.001, 0.0003, 0.0007)
            : C(0.041, 0.0005, 0.003)
          : i % 2
            ? C(0.36, 0.059, 0.039)
            : C(0.25, 0.17, 0.16),
        false,
        ink ? 6 : 7,
      );
      jobs.push((f) => {
        const t = ramp(start, 166, f),
          u = (k + (f - start) * 0.009) % 1,
          b = a + 0.013 * f;
        const fade = gate(f, start + k * 10, start + 19 + k * 14, 173, ink ? 178 : 198);
        if (ink)
          set(
            o,
            fade * 0.68 * sin(Math.PI * u),
            h.position.x + cos(b) * r,
            Math.max(0.12, h.position.y + 1.06) + u * 2.99,
            h.position.z + sin(b) * r,
            2.4 + k,
            3.4,
            0.4 * sin(b) + 0.05 * u,
          );
        else
          set(
            o,
            0.32 * fade,
            base.x + cos(b) * r * (1 + 0.31 * t),
            0.19 + 0.39 * k,
            base.z + sin(b) * r * (1 + 0.31 * t),
            1.36 + k,
            1.37,
            a + 0.008 * f,
          );
      });
    }
    const streak = paint(512, (g, n) => {
      for (let i = 0; i < 330; i++) {
        const x = 256 + (rand() + rand() - 1) * 187,
          y = rand() * 260;
        g.globalAlpha = 0.025 + rand() * 0.13;
        g.fillStyle = Math.abs(x - 256) < 56 ? "#e52721" : "#0a0105";
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + rand() * 54, 260, x + (256 - x) * 0.59, 490 - rand() * 65);
        g.lineTo(x + 3 + rand() * 19, y + 35);
        g.fill();
      }
      g.globalCompositeOperation = "destination-in";
      const d = g.createLinearGradient(0, 0, 0, n);
      for (const [k, a] of [
        [0, 0],
        [0.18, 0.8],
        [0.5, 1],
        [0.95, 0],
      ])
        d.addColorStop(k, "rgba(255,255,255," + a + ")");
      g.fillStyle = d;
      g.fillRect(0, 0, n, n);
    });
    const track = plane(streak, C(0.45, 0.34, 0.32), false);
    track.rotation.order = "YXZ";
    track.rotation.y = Math.atan2(base.x, base.z);
    track.scale.set(2.45, 6.4, 1);
    track.position.copy(base).multiplyScalar(0.54);
    track.position.y = 0.043;
    jobs.push((f) => {
      track.visible = f > 171 && f < 214;
      track.material.opacity = 0.67 * gate(f, 171, 177, 185, 214);
    });
    for (let i = 0; i < 25; i++) {
      const k = rand(),
        a = rand() * tau,
        o = sprite(smoke[i % 4], i % 3 ? C(0.036, 0.002, 0.004) : C(0.24, 0.013, 0.009));
      jobs.push((f) => {
        const t = clamp((f - 174) / 35);
        set(
          o,
          0.64 * gate(f, 176 - 4 * k, 178, 182, 211),
          base.x * k + 0.45 * cos(a),
          0.18 + t * (0.3 + 1.4 * k),
          base.z * k + 0.45 * sin(a),
          1.2 + t * 2,
          1.6 + t,
          sign * -0.62 + 0.2 * sin(a),
        );
      });
    }
  }
  // Three weathered ink characters. Let the real shell hide each far-side pass.
  for (const [i, ch] of Array.from("金钟罩").entries()) {
    // Upright in the caster's facing plane. Only the orbit changes with time.
    const o = new T.Mesh(
      new T.PlaneGeometry(),
      new T.MeshBasicMaterial({
        map: glyph(ch, rand),
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        forceSinglePass: true,
      }),
    );
    o.name = "WardGlyph" + ch;
    o.rotation.y = 0.35;
    o.renderOrder = 10;
    root.add(o);
    jobs.push((f) => {
      const a = 0.05 + (i * tau) / 3 + (f - 177) * 0.021,
        r = 2.55 + 0.38 * ramp(168, 180, f),
        flash = gate(f, 179, 181, 187, 196);
      o.material.color.setRGB(0.24 + flash * 2.45, 0.04 + flash * 1.48, 0.008 + flash * 0.14);
      const w = 0.76;
      set(
        o,
        0.96 * gate(f, 177, 178, 189, 203),
        r * cos(a),
        2.15 - 0.48 * sin(a) + 0.18 * sin(2 * a),
        r * sin(a),
        w,
        w * 1.18,
      );
    });
  }
  // Red convection around and above the crown. Stagger births so no cap moves as a single block.
  for (let i = 0; i < 53; i++) {
    const k = rand(),
      a = rand() * tau,
      hot = i % 4 === 0,
      front = i % 3 === 0;
    const o = sprite(
      smoke[i % 4],
      hot ? C(0.58, 0.052, 0.029) : i % 2 ? C(0.19, 0.009, 0.008) : C(0.065, 0.0007, 0.003),
      hot,
      7,
    );
    jobs.push((f) => {
      const u = (k + (f - 176) * (0.014 + 0.006 * k)) % 1,
        b = a + u * 2.1,
        r = 1.14 - 0.67 * u + 0.24 * sin(b * 3),
        w = 0.88 + u * 2.32;
      set(
        o,
        gate(f, 179, 187, 215, 264) * sin(Math.PI * u) * 0.68,
        r * cos(b) + u * 0.26 * sin(f * 0.09 + a),
        0.52 + u * 4.98,
        front ? r * sin(b) : -0.56 - Math.abs(r * sin(b)),
        w * 0.82,
        w * 1.68,
        0.41 * sin(b),
      );
    });
  }
  for (let i = 0; i < 38; i++) {
    const a = rand() * tau,
      k = rand(),
      o = sprite(smoke[i % 4], i % 3 ? C(0.19, 0.11, 0.1) : C(0.13, 0.095, 0.105));
    jobs.push((f) => {
      const t = ramp(175, 230, f),
        r = 2.0 + k * 1.3 + 3.4 * t,
        b = a + t * 0.46;
      set(
        o,
        0.48 * gate(f, 174, 180, 202, 248),
        r * cos(b),
        0.3 + k * 0.18,
        r * sin(b),
        2.0 + t * 2.4,
        1.05 + t * 0.55,
        0.18 * sin(a + 0.012 * f),
      );
    });
  }
  for (let i = 0; i < 12; i++) {
    const o = sprite(dot, C(2.2, 0.85, 0.06), true, 11),
      core = sprite(dot, C(4.2, 2.3, 0.25), true, 12),
      ray = sprite(dot, C(1.2, 0.42, 0.03), true, 11);
    jobs.push((f) => {
      const b = (i - 5.5) * 0.106 + 0.45 + (f - 177) * (-0.024 + i * 0.0075),
        y = 1.21 + 0.15 * sin(b * 2) + ramp(182, 202, f) * (0.38 * sin(i * 1.31 + f * 0.045) + 0.063 * (i - 4)),
        r = 1.17 - 0.1 * (y - 1),
        s = 0.24 + 0.07 * sin(i * 7 + f * 0.43);
      const power = gate(f, 176.99, 177, 182, i % 3 ? 191 : 248) * (i % 3 ? 0.65 : 0.72);
      const x = r * sin(b),
        z = r * cos(b),
        amp = power * (i % 3 ? 0.55 : 0.82);
      set(o, amp, x, y, z, s * 1.15, s);
      set(core, power * 0.75, x, y, z, 0.065, 0.1, 0.36);
      set(ray, amp * 0.44, x, y, z, s * 2.6, 0.05, 0.25 * sin(i + f * 0.02));
    });
  }
  // Light gathers on the near edge of the seal and dies before the amber folds do.
  for (let i = 0; i < 9; i++) {
    const a = 0.18 + i * 0.63,
      o = sprite(smoke[i % 4], C(2.4, 1.28, 0.022), true, 8);
    jobs.push((f) => {
      const t = ramp(43, 52, f),
        b = a + 0.21 * t,
        r = i < 6 ? 1.88 * t : 0.39;
      set(
        o,
        gate(f, 43, 48, 49, 54) * (i < 6 ? 0.85 : 1),
        r * cos(b),
        i < 6 ? 0.21 : 0.61 + (i - 6) * 0.62,
        i < 6 ? r * sin(b) : 0.85,
        i < 6 ? 1.84 : 1.36,
        i < 6 ? 0.85 : 1.8,
        0.19 * sin(b),
      );
    });
  }
  const heart = sprite(smoke[0], C(0.86, 0.079, 0.034), true, 8);
  jobs.push((f) =>
    set(heart, 0.58 * gate(f, 182, 190, 211, 246), 0.16 * sin(0.17 * f), 3.34, 0.57, 2.44, 3.38, 0.24 * sin(0.13 * f)),
  );
  const crown = sprite(dot, C(2, 0.29, 0.022), true, 9);
  jobs.push((f) => set(crown, gate(f, 182, 189, 214, 249), 0, 2.72, 0.36, 1.6, 1.46));
  // The seal vents through the front for just a few frames before the copper reappears.
  for (let i = 0; i < 12; i++) {
    const a = i * 2.4,
      k = rand(),
      o = sprite(smoke[i % 4], i % 3 ? C(2.1, 0.13, 0.055) : C(3.2, 1.2, 0.56), true, 8);
    jobs.push((f) => {
      const t = ramp(180, 196, f);
      set(
        o,
        0.79 * gate(f, 180 + k * 3, 185, 186, 196 + k * 2),
        0.49 * cos(a + t),
        1.29 + k * 1.54 + t * 1.84,
        1.26 + 0.35 * sin(a),
        1.46,
        2.51,
        0.35 * sin(a + t),
      );
    });
  }
  // Thin amber light passing over the stationary figure.
  for (let i = 0; i < 15; i++) {
    const a = i * 2.4,
      k = rand(),
      o = sprite(smoke[i % 4], i % 2 ? C(0.26, 0.095, 0.009) : C(0.012, 0.001, 0.001), i % 2 === 1);
    jobs.push((f) => {
      const t = (k + f * 0.013) % 1,
        b = a + f * 0.019;
      set(
        o,
        0.42 * sin(t * Math.PI) * gate(f, 76, 112, 170, 177),
        0.84 * cos(b),
        0.14 + 2.56 * t,
        0.8 * sin(b),
        0.71,
        2.17,
        0.27 * sin(b),
      );
    });
  }
  debris(root, jobs, rand, bell);
  silk(root, jobs, rand);
  return (f) => {
    root.visible = f > 40 && f < 265;
    if (root.visible) for (const fn of jobs) fn(f);
  };
}

function debris(root, jobs, rand, bell) {
  const pose = new T.Object3D();
  for (const rock of [true, false]) {
    const count = rock ? 124 : 630,
      mesh = new T.InstancedMesh(
        rock ? new T.IcosahedronGeometry(1) : new T.OctahedronGeometry(1),
        rock
          ? new T.MeshStandardMaterial({ color: 0x645857, flatShading: true, roughness: 0.83 })
          : new T.MeshBasicMaterial({ color: C(3.7, 1.43, 0.09) }),
        count,
      );
    mesh.frustumCulled = false;
    mesh.castShadow = rock;
    root.add(mesh);
    const data = Array.from({ length: count }, (_, i) => {
      const a = rand() * tau,
        k = rand(),
        q = rand(),
        l = rand(),
        side = i % 2 ? 1 : -1;
      mesh.setColorAt(
        i,
        rock ? C(0.38 + 0.62 * k, 0.41 + 0.58 * k, 0.46 + 0.54 * k) : C(0.49 + q, 0.31 + 0.65 * q, 0.15 + k),
      );
      return { a, k, q, l, side };
    });
    const colors = data.map((_, i) => {
      const color = new T.Color();
      mesh.getColorAt(i, color);
      return color;
    });
    jobs.push((f) => {
      let n = 0;
      for (const [i, { a, k, q, l, side }] of data.entries()) {
        let x, y, z, s;
        if (!rock && i < 480) {
          const t = clamp((f - 45) / 27),
            r = (2.18 + 0.16 * sin(5 * a) + 0.19 * q) * (0.71 + 0.34 * ramp(44, 52, f)),
            up = i < 85;
          s =
            (0.006 + 0.012 * k ** 4) *
            gate(f, 43 + q * 6, 51, 57 + l * 4, 74) *
            (up ? 1.55 : 1) *
            (0.6 + 0.4 * sin(f * 0.48 + 12 * l));
          x = r * cos(a + t * 0.36) * (up ? q : 1);
          z = r * sin(a + t * 0.36) * (up ? q : 1);
          y = up ? 0.13 + t * (1 + 5 * l) : 0.064 + 0.13 * q;
        } else {
          const start = (side === 1 ? 102 : 93) + k * 17,
            t = ramp(start, start + 26, f),
            drop = ramp(176 + q * 6, 194 + q * 12, f),
            travel = (i % 4 < 2 ? 0.06 : 0.65) * ramp(171, 179, f) * q;
          const r = 1.15 + 0.74 * l + 0.32 * drop,
            b = a + 0.44 * t + 0.22 * drop;
          x = side * bell.near.x * (1 - travel) + r * cos(b);
          z = side * bell.near.z * (1 - travel) + r * sin(b);
          y = 0.047 + (0.18 + 1.11 * q + 0.15 * sin(f * 0.11 + 7 * l)) * t * (1 - drop) + 0.33 * sin(Math.PI * drop);
          s =
            (rock ? 0.036 + 0.082 * k ** 3 : l < 0.54 ? 0 : 0.009 + 0.011 * k ** 4) *
            gate(f, start, start + 8, 188 + q * 13, 216) *
            t;
        }
        if (s < 0.001) continue;
        pose.position.set(x, y, z);
        pose.rotation.set(l * 9 + f * 0.047, q * 8 + f * 0.031, k * 6 + f * 0.068);
        pose.scale.set(s * 1.52, s * 0.71, s);
        pose.updateMatrix();
        mesh.setColorAt(n, colors[i]);
        mesh.setMatrixAt(n++, pose.matrix);
      }
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceColor.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
    });
  }
}
function silk(root, jobs, rand) {
  const map = paint(1024, (g, n) => {
    for (let i = 0; i < 1450; i++) {
      const y = ((rand() + rand() + rand()) * n) / 3,
        k = rand();
      g.strokeStyle = "rgba(255,255,255," + (0.006 + 0.062 * k) + ")";
      g.lineWidth = 1 + rand() ** 3 * 15;
      g.beginPath();
      g.moveTo(-1, y);
      g.bezierCurveTo(320, y + rand() * 220 - 110, 744, y + rand() * 200 - 100, n, y + 65 * sin(y * 0.04));
      g.stroke();
    }
    g.globalCompositeOperation = "destination-in";
    const mask = g.createLinearGradient(0, 0, n, 0);
    for (const [k, a] of [
      [0, 0],
      [0.22, 0.19],
      [0.68, 1],
      [0.91, 0.65],
      [1, 0],
    ])
      mask.addColorStop(k, "rgba(255,255,255," + a + ")");
    g.fillStyle = mask;
    g.fillRect(0, 0, n, n);
  });
  for (let j = 0; j < 4; j++) {
    const geo = new T.PlaneGeometry(1, 1, 96, 8),
      attr = geo.attributes.position,
      uv = geo.attributes.uv;
    const o = new T.Mesh(
      geo,
      new T.MeshBasicMaterial({
        map,
        color: j < 2 ? C(4.6, 1.41, 0.33) : C(0.17, 0.004, 0.002),
        side: T.DoubleSide,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    o.material.forceSinglePass = true;
    o.frustumCulled = false;
    o.renderOrder = 8;
    root.add(o);
    jobs.push((f) => {
      const hot = j < 2,
        t = f - 177;
      o.material.opacity = hot ? gate(f, 177 + j * 4, 178 + j * 4, 183, 190) * 0.84 : gate(f, 179, 188, 210, 242) * 0.44;
      o.visible = o.material.opacity > 0.002;
      if (!o.visible) return;
      for (let i = 0; i < attr.count; i++) {
        const u = uv.getX(i),
          v = uv.getY(i) - 0.5,
          b = hot ? -1.31 + u * 2.55 + t * 0.24 + j * Math.PI : u * 4.4 + t * 0.08 + j * Math.PI,
          r = (hot ? 1.32 : 1.39) + u * 0.27 + v * 0.14,
          h = hot ? 1.84 + u ** 2 * 1.33 + 0.06 * sin(u * 5) + 0.024 * t : 0.4 + u * 3.97;
        attr.setXYZ(
          i,
          r * sin(b),
          h + v * (hot ? 0.83 + 0.26 * sin(13 * u + t * 0.36) + 0.14 * sin(21 * u + v * 6) : 0.78) * sin(Math.PI * u),
          r * cos(b),
        );
      }
      attr.needsUpdate = true;
    });
  }
}

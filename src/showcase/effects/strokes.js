import { finishingStroke } from "./finish.js";
// Art-directed free edges, measured in the reference camera at the indicated frame.
// Unproject once into the stage so camera motion, parallax and solid depth still apply.
import * as T from "three/webgpu";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { spectrum, drawLight, echoMaterial } from "./spectrum.js";
import { gate, ramp, keyed, seeded, clamp, pulse } from "../timeline.js";
const V = (...a) => new T.Vector3(...a),
  C = (...a) => new T.Color(...a);
const add = {
  transparent: true,
  depthWrite: false,
  side: T.DoubleSide,
  forceSinglePass: true,
  blending: T.AdditiveBlending,
};
function brush(seed) {
  const r = seeded(seed),
    c = document.createElement("canvas");
  c.width = 2048;
  c.height = 512;
  const g = c.getContext("2d");
  g.globalCompositeOperation = "lighter";
  // Sleek directional energy fibres with clean negative space (avoid muddy paintbrush streaks).
  for (let i = 0; i < 210; i++) {
    const wide = i < 8,
      main = i < 3,
      y = main ? 92 + i * 8 : 34 + r() ** 1.85 * 390;
    const a = wide ? -0.1 : r() * 0.85 - 0.1,
      b = wide ? 1.13 : a + 0.1 + r() * 0.68,
      phase = r() * 6.28;
    const d = g.createLinearGradient(a * 2048, 0, b * 2048, 0);
    const col = main ? "225,252,255" : y < 145 ? "140,218,255" : y < 275 ? "82,126,255" : "116,66,245";
    const strength = wide ? 0.018 + r() * 0.036 : 0.055 + r() * 0.56;
    for (const [k, v] of [
      [0, 0],
      [0.32, 0.85],
      [0.57, 1],
      [0.81, 0.36],
      [1, 0],
    ])
      d.addColorStop(k, "rgba(" + col + "," + strength * v + ")");
    g.strokeStyle = d;
    g.lineWidth = wide ? 14 + r() * 54 : 0.5 + r() ** 4 * 2.8;
    g.beginPath();
    for (let j = 0; j <= 90; j++) {
      const t = a + ((b - a) * j) / 90,
        h =
          y +
          (main ? 4 : 26) * Math.sin(7 * t + phase) +
          10 * Math.sin(t * 13 + y * 0.011) +
          3.5 * Math.sin(22 * t + phase);
      g.lineTo(t * 2048, h);
    }
    g.stroke();
  }
  const m = new T.CanvasTexture(c);
  m.colorSpace = T.SRGBColorSpace;
  m.anisotropy = 8;
  return m;
}
export async function strokes(scene, camera, film, cast, bell) {
  const updates = [],
    r = seeded(421),
    textures = [brush(35), brush(51), brush(19)];
  const cam = new T.PerspectiveCamera(23, 16 / 9, 0.3, 400);
  function at(f, w = 404, h = 227) {
    film.apply(cam, f);
    const eye = cam.position.clone(),
      dir = cam.getWorldDirection(V()),
      dist = V(0, 1.5, 0).sub(eye).dot(dir);
    return ([x, y, d = 0]) => {
      const v = V((x * 2) / w - 1, 1 - (y * 2) / h, 0.3)
        .unproject(cam)
        .sub(eye);
      return v.multiplyScalar((dist + d) / v.dot(dir)).add(eye);
    };
  }
  function band(map, n = 152) {
    const g = new T.PlaneGeometry(1, 1, n, 1),
      p = g.attributes.position,
      col = new T.Float32BufferAttribute(new Float32Array((n + 1) * 6), 3);
    g.setAttribute("color", col);
    const m = new T.Mesh(g, new T.MeshBasicMaterial({ ...add, map, vertexColors: true }));
    m.frustumCulled = false;
    m.renderOrder = 7;
    scene.add(m);
    return (on, fn) => {
      m.visible = on;
      if (!on) return;
      for (let i = 0; i <= n; i++) {
        const [a, b, c] = fn(i / n);
        for (let j = 0; j < 2; j++) {
          const k = i + j * (n + 1),
            v = j ? b : a;
          p.setXYZ(k, v.x, v.y, v.z);
          col.setXYZ(k, c.r, c.g, c.b);
        }
      }
      p.needsUpdate = col.needsUpdate = true;
    };
  }
  const veil = spectrum(),
    rim = spectrum("rim"),
    beamMap = spectrum("beam"),
    scar = spectrum("scar");
  drawLight({ band, updates, cast, camera, veil, rim, beam: beamMap });
  const lightMap = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d"),
      d = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [u, a] of [
      [0, 1],
      [0.07, 0.8],
      [0.19, 0.32],
      [0.4, 0.046],
      [0.62, 0.009],
      [0.87, 0.001],
      [1, 0],
    ])
      d.addColorStop(u, "rgba(255,255,255," + a + ")");
    g.fillStyle = d;
    g.fillRect(0, 0, 256, 256);
    return new T.CanvasTexture(c);
  })();
  function glow() {
    const m = new T.Sprite(
      new T.SpriteMaterial({ map: lightMap, transparent: true, blending: T.AdditiveBlending, depthWrite: false }),
    );
    scene.add(m);
    m.renderOrder = 8;
    return (p, k, s, c) => {
      m.visible = k > 0.001;
      m.position.copy(p);
      m.scale.setScalar(s);
      m.material.color.copy(c);
      m.material.opacity = k;
    };
  }
  // Contact glints inherit the bell motion, while the outgoing arcs remain in world space.
  for (const [hit, x, y, z] of [
    [334, 0.84, 1.12, 0.74],
    [344, -0.78, 2.02, 0.69],
    [353, -0.99, 1.35, 0.65],
    [358, 0.86, 1.38, 0.83],
    [391, 0.08, 1.3, 1.19],
  ]) {
    const spot = glow(),
      local = V(x, y, z);
    updates.push((f) => {
      const k = gate(f, hit - 1.5, hit, hit + 0.4, hit + 3.8);
      spot(bell.impact.localToWorld(local.clone()), k * 1.65, 1.5 + 2.7 * k, C(0.63, 1.28, 2.1));
    });
  }
  // Curves travel from the thin tail toward the moving white crest. Signed depth
  // distinguishes the far and near parts where two loops cross on screen.
  const paths = [
    [
      335,
      327,
      336,
      361,
      0.72,
      [
        [382, 184, 1],
        [338, 144, 0],
        [249, 168, -1],
        [169, 148, -1],
        [159, 116, -1],
        [189, 80, -0.4],
        [257, 75, 1],
      ],
    ],
    [
      342,
      337,
      342,
      354,
      0.46,
      [
        [235, 40, 0.8],
        [247, 50, 0],
        [218, 73, -1],
        [163, 90, -1.7],
        [121, 88, -1.8],
        [130, 78, -1],
      ],
    ],
    [
      345,
      342,
      349,
      373,
      0.69,
      [
        [52, 51, 1],
        [34, 105, 0],
        [51, 129, -1],
        [86, 130, -1],
        [132, 101, -2],
        [151, 63, -1],
        [117, 30, 0],
        [95, 26, 1],
      ],
    ],
    [
      355,
      348,
      355,
      379,
      0.65,
      [
        [46, 177, 1],
        [34, 116, 0],
        [58, 69, -1],
        [111, 60, -1],
        [150, 96, -1.5],
        [151, 133, -1],
        [131, 161, 0],
      ],
    ],
    [
      361,
      353,
      359,
      384,
      0.58,
      [
        [233, 159, 1],
        [180, 165, 0],
        [143, 144, -1],
        [155, 119, -2],
        [207, 100, -2],
        [245, 102, -2],
        [251, 124, -1],
      ],
    ],
    [
      364,
      359,
      367,
      391,
      0.82,
      [
        [246, 137, -1],
        [199, 176, -2],
        [102, 199, -2],
        [36, 170, -1],
        [17, 114, 0],
        [53, 46, 0],
        [126, -8, 1],
        [204, -19, 2],
      ],
    ],
    [
      395,
      385,
      395,
      423,
      1.46,
      [
        [331, 2, 2],
        [297, 18, 1],
        [215, 29, 0],
        [178, 60, -1],
        [180, 91, -2],
        [218, 123, -2],
        [276, 147, -2],
        [310, 153, -2],
      ],
    ],
  ];
  for (const [ref, start, peak, end, width, keys] of paths) {
    const project = at(ref),
      curve = new T.CatmullRomCurve3(keys.map(project)),
      heavy = ref === 395,
      hot = glow();
    const view = cam.getWorldDirection(V()),
      N = 172;
    const points = Array.from({ length: N + 1 }, (_, i) => {
      const p = curve.getPointAt(i / N);
      if (p.y < 0.24) p.lerp(cam.position, (0.24 - p.y) / (cam.position.y - p.y));
      return p;
    });
    const normals = points.map((p, i) =>
      V()
        .subVectors(points[Math.min(N, i + 1)], points[Math.max(0, i - 1)])
        .cross(view)
        .normalize(),
    );
    // Sparks detach progressively along the same swept curve, retaining tangential velocity.
    const count = 430,
      sparks = new T.InstancedMesh(new T.PlaneGeometry(), new T.MeshBasicMaterial({ ...add, map: lightMap }), count);
    sparks.frustumCulled = false;
    sparks.renderOrder = 8;
    scene.add(sparks);
    const cloud = Array.from({ length: count }, () => [r(), r(), r(), r(), r()]),
      obj = new T.Object3D();
    sparks.setColorAt(0, C(1, 1, 1));
    updates.push((f) => {
      sparks.visible = f >= start && f < end + 12;
      if (!sparks.visible) return;
      let n = 0;
      for (const [u, q, j, s, h] of cloud) {
        const age = f - start - u * (peak - start) - q * 2,
          life = 9 + 24 * j;
        if (age < 0 || age > life) continue;
        const i = Math.round(u * N),
          tangent = curve.getTangentAt(u),
          drift = (q - 0.5) * (0.21 + age * 0.077);
        obj.position
          .copy(points[i])
          .addScaledVector(normals[i], drift)
          .addScaledVector(tangent, age * (0.006 + 0.028 * h));
        obj.position.y += 0.016 * age - 0.00071 * age * age;
        obj.quaternion.copy(camera.quaternion);
        obj.rotateZ(
          Math.atan2(
            tangent.dot(V().setFromMatrixColumn(camera.matrixWorld, 1)),
            tangent.dot(V().setFromMatrixColumn(camera.matrixWorld, 0)),
          ),
        );
        const size = 0.024 + 0.053 * s ** 3;
        obj.scale.set(size * (1 + 5 * h ** 7), size, 1);
        obj.updateMatrix();
        sparks.setMatrixAt(n, obj.matrix);
        sparks.setColorAt(
          n++,
          (h > 0.96 ? C(2.1, 0.72, 0.44) : C(0.64, 0.93, 1.82)).multiplyScalar((1 - age / life) * (0.28 + 1.6 * q * q)),
        );
      }
      sparks.count = n;
      sparks.instanceMatrix.needsUpdate = sparks.instanceColor.needsUpdate = true;
    });
    for (let layer = 0; layer < 4; layer++) {
      const draw = band(layer === 0 ? veil : layer === 3 ? rim : textures[layer % 3], N);
      updates.push((f) => {
        const head = heavy
            ? keyed(
                [
                  [385, 0],
                  [388, 0.46],
                  [391, 0.68],
                  [395, 1],
                ],
                f,
              )
            : ref === 355
              ? keyed(
                  [
                    [348, 0],
                    [350, 0.53],
                    [352, 0.76],
                    [354, 0.91],
                    [355, 1],
                  ],
                  f,
                )
              : ref === 335
                ? keyed(
                    [
                      [327, 0],
                      [332, 0.54],
                      [336, 1],
                    ],
                    f,
                  )
                : clamp((f - start) / (peak - start)),
          age = Math.max(0, f - peak),
          fade = (1 - ramp(peak + 1, end, f)) * (ref === 345 ? 1 - 0.96 * ramp(348, 352, f) : 1);
        draw(f >= start && f < end, (t) => {
          const i = Math.round(t * N),
            p = points[i],
            n = normals[i],
            behind = head - t;
          const taper = Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.57),
            crest = Math.exp(-68 * (behind - 0.042) ** 2) * Math.exp(-age * 0.46);
          const flow = Math.sin(t * 13 - f * 0.23 + layer * 2.4) + 0.42 * Math.sin(t * 27 + f * 0.17);
          const w =
            width *
            taper *
            (ref === 355 ? 0.24 + 0.76 * ramp(0.19, 0.59, t) : 1) *
            Math.min(1, Math.sqrt(Math.max(0, behind) * 11 + 0.015)) *
            (layer === 0 ? 1.49 : layer === 1 ? 0.98 : layer === 2 ? 0.105 : 0.036) *
            (1 + 0.23 * flow + 0.43 * crest);
          const offset =
            width *
            taper *
            ((layer === 0 ? 0 : layer === 1 ? 0.16 : layer === 3 ? -0.19 : -0.14) +
              flow * (layer === 0 || layer === 3 ? 0.038 : 0.19) +
              age * 0.006);
          const b =
            fade *
            ramp(0, 0.026, behind) *
            (ref === 335 ? 0.012 + 0.95 * ramp(0.57, 0.78, t) + 0.95 * (1 - ramp(333, 340, f)) : 1) *
            (0.24 + 0.76 * taper) *
            (1 - 0.86 * ramp(1, 10, age)) *
            (ref === 364 ? 0.14 + 0.86 * ramp(head - 0.42, head, t) : 1) *
            (layer === 0 ? 0.85 : layer === 1 ? 0.55 : layer === 3 ? 1.2 : 1);
          const cool = 1 - ramp(0, 12, age),
            k = crest * (heavy ? 5.6 : 3.6);
          return [
            p.clone().addScaledVector(n, offset - w * 0.27),
            p.clone().addScaledVector(n, offset + w * 0.73),
            layer === 3
              ? C(b * 1.15, b * 1.15, b * 1.15)
              : C((0.12 + 0.24 * cool + k) * b, (0.09 + 0.44 * cool + k * 1.16) * b, (0.58 + 0.42 * cool + k * 1.08) * b),
          ];
        });
        if (layer === 0)
          hot(
            points[Math.round(N * clamp(head - 0.045))],
            gate(f, start, start + 1, peak, peak + 3) * (heavy ? 1.05 : ref === 355 ? 0.72 : 0.3),
            heavy ? 2.45 : ref === 355 ? 1.95 : 1.18,
            C(0.92, 1.48, 2.35),
          );
      });
    }
  }
  // Hold a snapshot at the outgoing end of each arc, letting the next pose leave it behind.
  for (const [ref, birth, end, x, y, tilt] of [
    [342, 338, 354, 255, 91, -0.42],
    [352, 345, 358, 70, 91, -0.78],
    [357, 354, 374, 225, 128, 0.47],
  ]) {
    const project = at(ref);
    cast.update(birth);
    const echo = clone(cast.sword),
      mat = echoMaterial();
    const centre = project([x, y, -1.68]);
    echo.position.set(0, 0, 0);
    echo.scale.setScalar(0.62);
    echo.rotation.set(0, -1.03, 0);
    echo.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(V(0, 0, 1), tilt));
    const bone = (name) => echo.getObjectByName("mixamorig" + name);
    bone("LeftUpLeg").rotation.x += 0.84;
    bone("RightUpLeg").rotation.x -= 0.73;
    bone("LeftLeg").rotation.x -= 0.94;
    bone("RightLeg").rotation.x -= 0.31;
    // Stretch the frozen gesture across the inside of the turn.
    const aim = (o, axis, dir) => {
      const q = o.getWorldQuaternion(new T.Quaternion()),
        parent = o.parent.getWorldQuaternion(new T.Quaternion());
      const turn = new T.Quaternion().setFromUnitVectors(axis.normalize().applyQuaternion(q), dir.normalize());
      o.quaternion.copy(parent.invert().multiply(turn).multiply(q));
    };
    aim(bone("RightArm"), bone("RightForeArm").position.clone(), V(-1, 0.18, 0.42));
    aim(bone("RightForeArm"), bone("RightHand").position.clone(), V(-1, 0.16, 0.07));
    aim(bone("RightHand"), V(0, 0, 1), V(-1, 0.12, -0.11));
    echo.getObjectByName("BellfallSword").scale.z = 0.85;
    const anchor = bone("Spine2").getWorldPosition(V());
    echo.position.copy(centre).sub(anchor);
    echo.traverse((o) => {
      if (o.isMesh) {
        o.material = mat;
        o.castShadow = false;
        o.receiveShadow = false;
        o.frustumCulled = false;
        o.renderOrder = 8;
      }
    });
    scene.add(echo);
    updates.push((f) => {
      const k = gate(f, birth - 1, birth + 1, ref === 352 ? 351 : birth + 3, end);
      echo.visible = k > 0.001;
      mat.opacity = 0.44 * k;
    });
  }
  cast.update(0);
  // Low-opacity vortices drift above the cuts and stay behind the moving edge.
  const vapour = await new T.TextureLoader().loadAsync("./assets/smoke-0.png");
  for (const hit of [334, 344, 354, 364, 391, 395]) {
    for (let j = 0; j < 8; j++) {
      const t = hit - 3 + j * 0.85,
        origin = cast.trace(t),
        a = r() * 6.28;
      const m = new T.Sprite(
        new T.SpriteMaterial({
          map: vapour,
          color: C(0.19, 0.32, 0.64),
          transparent: true,
          depthWrite: false,
          blending: T.AdditiveBlending,
        }),
      );
      scene.add(m);
      m.renderOrder = 5;
      updates.push((f) => {
        m.visible = f >= t && f < t + 29;
        if (!m.visible) return;
        const age = f - t;
        m.position.copy(origin);
        m.position.y += 0.024 * age;
        m.position.x += 0.014 * age * Math.cos(a);
        m.material.rotation = a + 0.019 * age;
        m.scale.set(0.8 + 0.025 * age, 0.25 + 0.031 * age, 1);
        m.material.opacity = 0.19 * gate(age, 0, 3, 8, 29);
      });
    }
  }
  // Thin folded veils follow the local eddies. The two edges shear at different
  // speeds so the folds alternately catch the key light and disappear.
  const [cx, cz] = film.marks.caster0,
    [sx, sz] = film.marks.sword0;
  for (const [mode, count] of [
    ["gold", 14],
    ["air", 11],
    ["close", 4],
    ["ink", 7],
  ]) {
    for (let j = 0; j < count; j++) {
      const draw = band(textures[j % 3], 86),
        phase = r() * 6.28,
        delay = r() * 2,
        side = j % 2 ? 1 : -1;
      updates.push((f) => {
        const gold = mode === "gold",
          air = mode === "air",
          close = mode === "close";
        const start = (gold ? 43 : air ? 282 : close ? 177 : 524) + delay,
          age = f - start;
        const k = gold
          ? gate(age, 0, 4, 9, 22)
          : air
            ? gate(age, 0, 4, 11, 29)
            : close
              ? gate(age, 0, 3, 7, 19)
              : gate(age, 0, 19, 39, 45);
        draw(k > 0.001, (t) => {
          const taper = Math.sin(Math.PI * t) ** 0.65,
            a = phase + t * 4.7 + age * 0.091,
            fold = Math.sin(a * 2.2 + phase),
            u = ramp(0, 10, age);
          let p, d, col;
          if (gold) {
            const h = j < 7,
              rad = (h ? 0.48 : 0.29) * (1 + 0.29 * fold) * (0.42 + 0.58 * u);
            p = V(
              cx + (h ? -0.31 : side * (1.19 + 0.2 * Math.sin(phase))) * u + rad * Math.cos(a),
              0.35 + u * (h ? 1.45 + 1.9 * t : 0.38 + 0.94 * t) + 0.18 * Math.sin(a),
              cz + 0.69 + rad * Math.sin(a),
            );
            d = V(0.28 * fold, 0.31 + 0.17 * Math.cos(a), 0.27 * Math.sin(a));
            const hot = 1 - ramp(50, 57, f);
            col = C(0.51 + hot * 2.6, 0.12 + hot * 1.52, 0.014 + hot * 0.043);
          } else if (air) {
            const rad = (0.41 + u * 2.08) * (1 + 0.09 * fold),
              b = phase + t * 1.64 + age * 0.014;
            p = V(sx + rad * Math.cos(b), 0.62 + 0.44 * Math.sin(a) + 0.32 * t, sz + rad * Math.sin(b));
            d = V(0.37 * Math.cos(b), 0.28 + 0.31 * fold, 0.4 * Math.sin(b));
            col = C(0.16, 0.26, 0.45);
          } else if (close) {
            const b = phase + 4.3 * t + age * 0.26,
              rad = 1.71 + 0.58 * t;
            p = V(rad * Math.cos(b), 0.54 + 3.42 * t + 0.18 * fold, rad * Math.sin(b));
            d = V(0.22 * Math.cos(b), 0.57, 0.22 * Math.sin(b));
            col = C(0.48, 0.11, 0.018);
          } else {
            const warm = j > 4;
            p = V(
              (warm ? 1.6 : -0.68) * t + 0.26 * Math.sin(a),
              0.76 + t * (warm ? 1.65 : 3.49) * u,
              0.36 * Math.cos(a) + 0.46,
            );
            d = V(0.47, 0.25 * fold, 0.35 * Math.sin(a));
            col = warm ? C(1.32, 0.46, 0.07) : C(0.21, 0.4, 0.79);
          }
          return [p, p.clone().addScaledVector(d, taper), col.multiplyScalar(k * taper * (0.46 + 0.39 * fold))];
        });
      });
    }
  }
  finishingStroke({ at, cam, band, glow, updates, veil, rim, beamMap, textures, cast });
  // Broken contact streaks lie on the floor; perspective and camera shake come for free.
  const floor = (project, eye, p) => {
    const d = project(p).sub(eye);
    return eye.clone().addScaledVector(d, (0.022 - eye.y) / d.y);
  };
  for (const [ref, start, end, from, to, width] of [
    [342, 330, 406, [143, 154], [268, 174], 0.32],
    [355, 344, 405, [42, 132], [163, 161], 0.23],
    [364, 354, 406, [92, 178], [240, 157], 0.18],
    [372, 361, 418, [21, 116], [256, 168], 0.17],
    [395, 391, 463, [171, 108], [297, 159], 0.31],
    [495, 468, 593, [77, 131], [411, 195], 1.32],
  ]) {
    const project = at(ref, ref === 495 ? 430 : 404, ref === 495 ? 242 : 227),
      a = ref === 495 ? V(-6.68, 0.022, -4.7) : floor(project, cam.position, from),
      b = ref === 495 ? V(7.98, 0.022, 3.66) : floor(project, cam.position, to),
      side = b
        .clone()
        .sub(a)
        .cross(V(0, 1, 0))
        .normalize();
    // Fine ash is distributed along the actual scar and drifts up after the edge passes.
    const split = band(scar, 190);
    const burn = new T.Mesh(
      new T.PlaneGeometry(1, 1),
      new T.MeshBasicMaterial({ color: 0x090611, transparent: true, depthWrite: false }),
    );
    const length = a.distanceTo(b),
      mid = a.clone().lerp(b, 0.5);
    burn.rotation.order = "YXZ";
    burn.rotation.x = -Math.PI / 2;
    burn.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
    scene.add(burn);
    updates.push((f) => {
      const k = gate(f, start, start + 4, end - 27, end),
        reach = ramp(start, start + 6, f);
      burn.visible = ref !== 495 && k > 0.001;
      burn.material.opacity = k * 0.62;
      burn.position.copy(a).lerp(mid, reach);
      burn.position.y = 0.013;
      burn.scale.set(length * reach, width * 0.14, 1);
      split(k > 0.001, (t) => {
        const p = a
          .clone()
          .lerp(b, t * reach)
          .addScaledVector(side, width * (0.019 * Math.sin(39 * t) + 0.011 * Math.sin(97 * t)));
        p.y = 0.029;
        const w = width * (0.52 + 0.48 * Math.sin(Math.PI * t)) * (1 + 0.13 * Math.sin(61 * t));
        const e =
          k *
          (0.32 + 1.05 * pulse(f, start, 14)) *
          (0.42 + 0.58 * Math.sin(Math.PI * t)) *
          (ref === 495 ? 1 - 0.68 * ramp(565, 588, f) : 0.68);
        return [
          p.clone().addScaledVector(side, -w * 0.51),
          p.clone().addScaledVector(side, w * 0.49),
          ref === 495 ? C(0.05 * e, 0.24 * e, 0.42 * e) : C(0.44 * e, 0.68 * e, 1.24 * e),
        ];
      });
    });
    const n = 1060,
      dust = new T.InstancedMesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ ...add, map: lightMap }), n);
    const seeds = Array.from({ length: n }, () => [r(), r() - 0.5, r(), r(), r()]);
    dust.frustumCulled = false;
    dust.setColorAt(0, C(1, 1, 1));
    scene.add(dust);
    const o = new T.Object3D();
    updates.push((f) => {
      dust.visible = f >= start && f < end;
      if (!dust.visible) return;
      let count = 0;
      for (const [t, drift, life, size, heat] of seeds) {
        const age = f - start - 4 * t,
          fade = 1 - age / ((end - start) * (0.44 + 0.56 * life));
        if (age < 0 || fade < 0) continue;
        o.position
          .copy(a)
          .lerp(b, t)
          .addScaledVector(side, drift * (width * (1.3 + 2.7 * life ** 3) + 0.018 * age));
        o.position.y += 0.022 + size ** 5 * 0.002 * age;
        o.quaternion.copy(camera.quaternion);
        const s = 0.034 + 0.084 * size ** 4;
        o.scale.set(s * (1 + 2.6 * heat ** 9), s, 1);
        o.rotateZ(-0.19 + 0.13 * drift);
        o.updateMatrix();
        dust.setMatrixAt(count, o.matrix);
        dust.setColorAt(
          count++,
          (heat > 0.961 ? C(2, 0.63, 0.25) : C(0.53, 0.79, 1.56)).multiplyScalar(
            fade * (ref === 495 ? 0.29 : 0.4) * (0.14 + 0.86 * Math.sin(Math.PI * t)),
          ),
        );
      }
      dust.count = count;
      dust.instanceMatrix.needsUpdate = dust.instanceColor.needsUpdate = true;
    });
    for (let j = 0; j < 9; j++) {
      const draw = band(textures[j % 3], 72),
        off = (r() - 0.5) * width * 2.5;
      updates.push((f) =>
        draw(f >= start && f < end, (t) => {
          const p = a
            .clone()
            .lerp(b, t)
            .addScaledVector(side, off + 0.038 * Math.sin(t * 38 + j) + 0.015 * Math.sin(t * 119 + j * 2));
          const w = width * (j ? 0.27 : 1.7) * Math.sin(Math.PI * t) ** 0.62;
          const k =
            gate(f, start + t * 3, start + 4 + t * 3, end - 38, end) *
            (0.11 + pulse(f, start, 9)) *
            (0.5 + 0.5 * Math.sin(t * 57 + j * 7)) *
            (ref === 495 ? 0.24 * (1 - 0.7 * ramp(566, 588, f)) : 0.36);
          return [
            p,
            p.clone().addScaledVector(side, w),
            ref === 495 ? C(0.1 * k, 1.3 * k, 1.6 * k) : C(0.6 * k, 0.74 * k, 1.25 * k),
          ];
        }),
      );
    }
  }
  return { update: (f) => updates.forEach((fn) => fn(f)) };
}

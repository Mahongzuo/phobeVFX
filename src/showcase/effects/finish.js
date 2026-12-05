import * as T from "three/webgpu";
import { gate, ramp, keyed, pulse, clamp, mix } from "../timeline.js";
const V = (...a) => new T.Vector3(...a),
  C = (...a) => new T.Color(...a),
  pi = Math.PI;
// Control points in the moving 430 x 242 reference frame. Depth changes sign as
// the front edge curls back under the suspended figure.
export function finishingStroke({ at, cam, band, glow, updates, veil, rim, beamMap, textures, cast }) {
  const hook = [band(veil), band(rim)];
  const line = band(beamMap),
    wash = band(veil),
    split = band(beamMap),
    wake = band(textures[1]),
    tip = glow(),
    air = glow();
  const routes = [
    // Left contact hook, broad in the first exposure, then a narrow reflected edge.
    [
      [
        [62, 116, -2],
        [82, 144, -2],
        [133, 151, -2],
        [182, 146, -1],
        [243, 125, 0.4],
        [368, 62, 2],
      ],
      [
        [77, 119, -2],
        [51, 115, -2],
        [65, 144, -2],
        [128, 174, -1],
        [244, 151, 1],
        [414, 86, 2],
      ],
      466,
      472,
      490,
      510,
    ],
    // Main rolled sheet with an overhanging shoulder and a pointed lower return.
    [
      [
        [290, 203, -1],
        [222, 186, -2],
        [156, 136, -2],
        [162, 91, -1],
        [221, 82, 0],
        [331, 143, 1],
      ],
      [
        [281, 211, -1],
        [201, 184, -2],
        [165, 132, -2],
        [179, 94, -1],
        [252, 98, 0],
        [355, 151, 1],
      ],
      470,
      476,
      494,
      523,
    ],
    // The second turn is nearly edge-on as it goes down, wider on the return.
    // Keep curvature gentle so the ribbon never pinches into a sharp V-kink.
    [
      [
        [292, 82, 1],
        [270, 88, 0],
        [274, 138, -2],
        [308, 198, -2],
        [352, 180, -1],
        [415, 96, 1],
      ],
      [
        [304, 72, 1],
        [312, 92, 0],
        [334, 156, -1],
        [366, 206, -2],
        [394, 180, -1],
        [451, 111, 1],
      ],
      468,
      474,
      484,
      505,
    ],
    // A quieter fold behind the impact.
    [
      [
        [65, 129, 1],
        [96, 100, 1],
        [139, 98, 1],
        [174, 120, 1],
        [221, 146, 1],
        [266, 180, 1],
      ],
      [
        [121, 164, 1],
        [84, 107, 1],
        [102, 60, 1],
        [148, 74, 1],
        [202, 128, 1],
        [257, 184, 1],
      ],
      474,
      481,
      490,
      507,
    ],
    // Initial rising tail peels off the outgoing beam.
    [
      [
        [273, 188, 0],
        [312, 149, 0],
        [360, 89, 1],
        [350, 70, 1],
      ],
      [
        [322, 195, 0],
        [386, 130, 0],
        [407, 89, 1],
        [382, 73, 1],
      ],
      466,
      468,
      469,
      474,
    ],
  ].map(([a, b, start, peak, hold, end]) => ({
    a,
    b,
    start,
    peak,
    hold,
    end,
    body: band(veil),
    edge: band(rim),
    silk: band(textures[2]),
  }));
  updates.push((f) => {
    const on = f >= 465 && f < 570;
    if (!on) {
      for (const d of [...hook, line, wash, split, wake, ...routes.flatMap((q) => [q.body, q.edge, q.silk])]) d(false);
      tip(V(), 0, 0, C());
      air(V(), 0, 0, C());
      return;
    }
    const project = at(f, 430, 242),
      up = V().setFromMatrixColumn(cam.matrixWorld, 1),
      view = cam.getWorldDirection(V());
    const x = keyed(
        [
          [465, 361],
          [466, 312],
          [468, 24],
          [470, 37],
          [475, 57],
          [485, 64],
          [501, 75],
          [555, 113],
        ],
        f,
      ),
      y = keyed(
        [
          [465, 152],
          [468, 96],
          [472, 105],
          [485, 116],
          [505, 119],
          [555, 126],
        ],
        f,
      );
    const a = project([x, y, -1.62]),
      b = project([
        keyed(
          [
            [466, 362],
            [468, 388],
            [478, 443],
            [500, 486],
          ],
          f,
        ),
        keyed(
          [
            [466, 168],
            [468, 168],
            [480, 198],
            [530, 203],
          ],
          f,
        ),
        0.35,
      ]);
    // Join the draw to the flying point before time stops.
    a.lerp(cast.tip, 1 - ramp(465, 467.4, f));
    const energy = keyed(
      [
        [465, 0],
        [467, 0.91],
        [469, 2.1],
        [471, 2.7],
        [477, 1.15],
        [485, 0.78],
        [503, 0.44],
        [525, 0.21],
        [567, 0.022],
        [570, 0],
      ],
      f,
    );
    const spread = 1 - ramp(475, 507, f);
    tip(a, energy * 0.57, 1.43 + 2.1 * pulse(f, 469, 3), C(0.33, 0.76, 0.92));
    air(a.clone().lerp(b, 0.19), energy * 0.19, 12, C(0.45, 0.72, 1.03));
    for (const [j, draw] of [line, wash, split, wake].entries())
      draw(true, (t) => {
        const p = a
            .clone()
            .lerp(b, t)
            .addScaledVector(up, (j === 1 ? -0.1 : 0.058) * Math.sin(Math.PI * Math.min(1, t * 3))),
          taper = Math.pow(Math.max(0, Math.min(1, t * 24)), 0.58) * Math.pow(Math.max(0, 1 - t), 0.36);
        const w = taper * [0.11 + 0.36 * spread, 0.38 + 1.12 * spread, 0.056, 0.42 + 0.54 * spread][j] * (1 - 0.34 * t);
        const offset = [0, -0.075, 0.1 + 0.042 * Math.sin(4 * t), -0.2][j] * taper;
        const k = energy * [3.5, 0.46, 1.35, 0.22][j] * (1 - 0.36 * t);
        return [
          p.clone().addScaledVector(up, offset + w * 0.49),
          p.clone().addScaledVector(up, offset - w * 0.51),
          C(k, k * 1.15, k * 1.56),
        ];
      });
    // A reflected curl rounds the leading point, then peels away below the cut.
    const curl = gate(f, 468, 473, 488, 511);
    const hookPath = new T.CatmullRomCurve3(
      [
        [43, -10],
        [14, -9],
        [-3, -4],
        [-6, 1],
        [3, 10],
        [22, 17],
        [55, 21],
      ].map(([dx, dy]) => project([x + dx, y + dy, -1.8])),
    );
    hook.forEach((draw, i) =>
      draw(curl > 0.002, (t) => {
        const p = hookPath.getPointAt(t),
          n = hookPath.getTangentAt(t).cross(view).normalize(),
          w = Math.sin(pi * t) ** 0.64;
        const k = curl * w * (0.28 + 0.85 * Math.exp(-((t - 0.38) ** 2) / 0.033));
        return [
          p,
          p.clone().addScaledVector(n, w * (i ? 0.075 : 0.55)),
          i ? C(1.55 * k, 1.55 * k, 1.55 * k) : C(0.35 * k, 0.78 * k, k),
        ];
      }),
    );
    routes.forEach(({ a: A, b: B, start, peak, hold, end, body, edge, silk }, j) => {
      const k = gate(f, start - 0.7, peak, hold, end),
        m = ramp(474, 490, f),
        head = clamp((f - start + 1) / (peak - start + 1)),
        tail = ramp(hold, end, f) * 0.26;
      if (k < 0.001) {
        body(false);
        edge(false);
        silk(false);
        return;
      }
      const curve = new T.CatmullRomCurve3(
        A.map((v, i) => project(v.map((x, n) => mix(x, B[i][n], m) + (n === 0 ? 34 * ramp(489, 524, f) : 0)))),
        false,
        "centripetal",
      );
      const cache = [];
      let prevN = null;
      for (let i = 0; i <= 152; i++) {
        const u = i / 152,
          t = mix(tail, head, u),
          p = curve.getPointAt(t),
          tan = curve.getTangentAt(t),
          n = tan.clone().cross(view).normalize();
        // Dampen abrupt normal swings at tight bends to prevent ribbon twisting/pinching.
        if (prevN) {
          if (n.dot(prevN) < 0) n.negate();
          n.lerp(prevN, 0.32).normalize();
        }
        prevN = n.clone();
        const taper = Math.sin(pi * u) ** 0.56,
          roll = [
            0.52,
            0.06 + 0.94 * Math.exp(-((t - 0.45) ** 2) / 0.028),
            0.2 + 0.8 * Math.sin(pi * t) ** 0.72 * (0.45 + 0.55 * (1 - t)),
            0.65,
            0.46,
          ][j];
        const width = [0.96, -1.92, 1.48, 0.98, 0.88][j] * taper * roll * (0.78 + 0.22 * m);
        const hot = (1 - ramp(476, 490, f)) * 0.88 + 0.16 + 0.58 * Math.exp(-((t - 0.58) ** 2) / 0.02);
        cache.push({ p, n, width, taper, hot, t });
      }
      for (const [l, draw] of [body, edge, silk].entries())
        draw(true, (u) => {
          const { p, n, width: w, taper, hot, t } = cache[Math.round(u * 152)],
            offset = l === 1 ? (w < 0 ? 0.01 : -0.048) : l === 2 ? w * 0.24 : -w * 0.14;
          const span = l === 1 ? 0.048 * taper : l === 2 ? w * 0.4 : w;
          const flicker = 0.26 + 0.74 * Math.exp(-((t - 0.47) ** 2) / 0.055);
          const q =
            k *
            (j === 3 ? 0.28 : j === 0 ? 0.44 : 1) *
            (0.16 + 0.84 * taper) *
            (l === 1 ? 0.34 + 0.76 * flicker : l === 2 ? 0.48 * (1 - 0.42 * ramp(0.55, 1, t)) : 0.86 * (1 - 0.35 * ramp(0.55, 1, t)));
          const col =
            l === 1
              ? C(q * 2.86, q * 2.86, q * 2.86)
              : l === 2
                ? C(0.15 * q, 0.22 * q, 0.6 * q)
                : C(q * (0.18 + hot), q * (0.28 + hot * 1.18), q * (0.91 + hot * 1.42));
          // Lift a low return along its view ray, preserving its projected silhouette.
          const lift = (v) => (v.y < 0.12 ? v.lerp(cam.position, (0.12 - v.y) / (cam.position.y - v.y)) : v);
          return [lift(p.clone().addScaledVector(n, offset)), lift(p.clone().addScaledVector(n, offset + span)), col];
        });
    });
  });
}

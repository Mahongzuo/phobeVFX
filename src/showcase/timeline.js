// Beat sheet of the reference film, in frames at 60 fps. Every module takes its timing
// from here, so a retimed beat moves the camera, actors, simulations and grade together.
export const FPS = 60;
export const FRAMES = 836;
export const DURATION = FRAMES / FPS;

export const F = {
  fadeIn: 30,
  // The caster ignites.
  igniteStart: 38,
  ignite: 44,
  igniteRing: 48,
  igniteCool: 58,
  igniteOut: 76,
  // Two half-bells break out of the ground, far side first.
  riseFar: 93,
  riseNear: 102,
  riseDone: 160,
  slide: 170,
  // The halves meet.
  close: 177,
  closeFlash: 179,
  wardFire: 184,
  wardEnd: 196,
  fireOut: 286,
  // The swordsman.
  chargeStart: 252,
  chargeBurst: 284,
  chargeEnd: 320,
  dash: 326,
  dashHit: 334,
  slashEnd: 372,
  heavyStart: 385,
  heavyFlare: 391,
  shatter: 394,
  settle: 440,
  // Lance, time stop and detonation.
  lance: 466,
  lanceFlash: 474,
  timeStop: 475,
  fluidStart: 518,
  detonate: 568,
  detonateFlash: 569,
  cloudFormed: 590,
  cloudGone: 652,
  crystalsGone: 760,
  fadeOut: 815,
  end: FRAMES - 1,
};

export const chapters = [
  [0, "对峙"],
  [F.riseFar, "召钟"],
  [F.chargeStart, "连斩"],
  [F.lance, "时停"],
  [F.detonate, "烟爆"],
];

export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const mix = (a, b, t) => a + (b - a) * t;
// Hermite ramp from frame a to frame b.
export const ramp = (a, b, f) => {
  const k = clamp((f - a) / (b - a));
  return k * k * (3 - 2 * k);
};
export const linear = (a, b, f) => clamp((f - a) / (b - a));
// Rises over a..b, holds, falls over c..d.
export const gate = (f, a, b, c, d) => ramp(a, b, f) * (1 - ramp(c, d, f));
// Instant attack at frame a, exponential fall with the given half-life in frames.
export const pulse = (f, a, halfLife) => (f < a ? 0 : Math.pow(0.5, (f - a) / halfLife));
// Piecewise-linear lookup through [[frame, value], ...].
export function keyed(keys, f) {
  if (f <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++)
    if (f <= keys[i][0]) {
      const [a, va] = keys[i - 1],
        [b, vb] = keys[i];
      return mix(va, vb, (f - a) / (b - a));
    }
  return keys.at(-1)[1];
}
export function seeded(s) {
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

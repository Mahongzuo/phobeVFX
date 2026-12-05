// Renderer, ground, lights and the lens: everything the effect layers are drawn into.
import * as T from "three/webgpu";
import { pass, uniform, uv, vec2, vec3, vec4, float, Fn, length, smoothstep, fract, sin, dot } from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { F, keyed, pulse, ramp, clamp } from "./timeline.js";

async function createRenderer(canvas) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
  const needed = ["core-features-and-limits", "float32-filterable", "float32-blendable"].filter((f) =>
    adapter?.features.has(f),
  );
  const device = adapter ? await adapter.requestDevice({ requiredFeatures: needed }).catch(() => undefined) : undefined;
  const renderer = new T.WebGPURenderer({
    device,
    forceWebGL: !device,
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  await renderer.init();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  return renderer;
}

// Flashes of the film: [frame of the peak, strength, half-life in frames, colour]. Strengths are
// set against the film's own brightness curve (reference/brightness.csv): only the detonation
// whites the frame out; the bell closing and the lance are bright at the centre.
const FLASHES = [[F.detonateFlash, 1.42, 0.64, [0.68, 0.94, 1]]];
// The grade by beat: warm dusk, then the swordsman's violet, the teal of stopped time, cold aftermath.
const TINT = [
  [0, [1.06, 0.95, 0.88]],
  [F.chargeStart, [1.04, 0.95, 0.9]],
  [F.chargeBurst, [0.94, 0.95, 1.08]],
  [F.lance, [0.92, 0.94, 1.1]],
  [F.timeStop, [0.72, 0.9, 1.14]],
  [F.detonate, [0.8, 0.93, 1.12]],
  [F.end, [0.82, 0.92, 1.12]],
];
const SUN = 2.6; // strength of the key light
// The film opens a little brighter than it plays, and lifts again once the cloud has cleared.
const EXPOSURE = [
  [0, 1.25],
  [F.closeFlash, 1.0],
  [F.lance, 1.0],
  [F.timeStop, 0.82],
  [F.detonate, 0.9],
  [F.cloudGone, 1.35],
  [F.crystalsGone, 2.1],
  [F.end, 2.2],
];

export async function createStage(canvas) {
  const renderer = await createRenderer(canvas);
  const scene = new T.Scene();
  scene.background = new T.Color(0x201820);
  scene.fog = new T.FogExp2(0x1c1418, 0.018);
  const camera = new T.PerspectiveCamera(23, 16 / 9, 0.3, 400);

  const loader = new T.TextureLoader();
  const [ground, norm] = await Promise.all([
    loader.loadAsync("./assets/basalt.jpg"),
    loader.loadAsync("./assets/basalt-normal.jpg"),
  ]);
  ground.colorSpace = T.SRGBColorSpace;
  for (const m of [ground, norm]) {
    m.wrapS = m.wrapT = T.RepeatWrapping;
    m.repeat.set(15, 15);
    m.anisotropy = 8;
  }
  const floor = new T.Mesh(
    new T.PlaneGeometry(320, 320),
    new T.MeshStandardMaterial({
      map: ground,
      normalMap: norm,
      color: 0xc4b9c2,
      normalScale: new T.Vector2(0.52, 0.52),
      roughness: 0.82,
      metalness: 0.1,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // A dark field under one low warm key from the camera's upper left; shadows fall to the right.
  const hemi = new T.HemisphereLight(0xa9a6c8, 0x5a4440, 1.1);
  const sun = new T.DirectionalLight(0xffdcb8, SUN);
  sun.position.set(-14, 20, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 70 });
  sun.shadow.normalBias = 0.03;
  sun.shadow.bias = -0.0004;
  const rim = new T.DirectionalLight(0xb9c4ff, 0.7);
  rim.position.set(6, 9, -12);
  scene.add(hemi, sun, rim);
  // Lights the effect layers drive: [colour, range].
  const lamp = (color, range = 30) => {
    const l = new T.PointLight(color, 0, range, 1.6);
    scene.add(l);
    return l;
  };
  const lamps = { gold: lamp(0xffb43a), fire: lamp(0xff4a1c), cold: lamp(0x6aa8ff), burst: lamp(0x66e8ff, 60) };

  // The lens: motion and zoom blur, colour fringing, bloom, flash, grade, vignette, grain.
  const u = {
    blur: uniform(new T.Vector2()),
    radial: uniform(0),
    fringe: uniform(0.004),
    flash: uniform(new T.Color(0, 0, 0)),
    lift: uniform(new T.Color(0, 0, 0)),
    tint: uniform(new T.Color(1, 1, 1)),
    fade: uniform(1),
    spread: uniform(1),
    grain: uniform(0.00024),
    grainSeed: uniform(0),
    vignette: uniform(0.55),
  };
  const pipeline = new T.RenderPipeline(renderer);
  const color = pass(scene, camera).getTextureNode("output");
  const TAPS = 10;
  const lens = Fn(() => {
    const p = uv();
    const out = p.sub(0.5);
    const acc = vec3(0).toVar();
    for (let i = 0; i < TAPS; i++) {
      const k = i / (TAPS - 1) - 0.5;
      const q = p.add(u.blur.mul(k)).sub(out.mul(u.radial.mul(k + 0.5)));
      acc.addAssign(
        vec3(color.sample(q.add(out.mul(u.fringe))).r, color.sample(q).g, color.sample(q.sub(out.mul(u.fringe))).b),
      );
    }
    return vec4(acc.div(TAPS), 1);
  });
  const glow = bloom(color, 0.37, 0.35, 1.12);
  pipeline.outputNode = Fn(() => {
    const c = lens().add(glow).rgb.toVar();
    c.mulAssign(u.tint);
    c.addAssign(u.lift);
    // A flash fills the frame at its peak and draws back to the centre as it dies.
    c.addAssign(u.flash.mul(float(1).sub(smoothstep(0, u.spread, length(uv().sub(0.5))))));
    const edge = smoothstep(0.3, 0.95, length(uv().sub(0.5)).mul(1.3));
    c.mulAssign(float(1).sub(edge.mul(u.vignette)));
    const noise = fract(sin(dot(uv().add(u.grainSeed), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
    c.addAssign(noise.mul(u.grain));
    c.mulAssign(u.fade);
    return vec4(c, 1);
  })();

  function resize() {
    const box = canvas.parentElement.getBoundingClientRect();
    const mode = document.querySelector("#quality").value;
    const budget = mode === "full" ? Infinity : mode === "low" ? 960 * 540 :
      (matchMedia("(pointer: coarse)").matches ? 1280 * 720 : 1920 * 1080);
    const ratio = Math.sqrt(budget / Math.max(1, box.width * box.height));
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5, ratio));
    renderer.setSize(Math.max(2, box.width), Math.max(2, box.height), false);
    camera.aspect = box.width / Math.max(1, box.height);
    camera.updateProjectionMatrix();
  }

  const flash = new T.Color();
  // blur: the picture's travel over the shutter, in uv units, from camera.js.
  function grade(f, blur) {
    u.tint.value.setRGB(...lerp3(TINT, f));
    // Hold the blacks behind the suspended stroke while keeping luminous edges legible.
    const suspended = ramp(465, 478, f) * (1 - ramp(605, 654, f));
    u.tint.value.g *= 1 - 0.11 * suspended;
    u.tint.value.b *= 1 - 0.19 * suspended;
    const blue = ramp(465, 483, f),
      lateLight = ramp(609, 710, f);
    u.lift.value
      .setRGB(0.0048 - 0.002 * blue, 0.004 + 0.001 * blue, 0.0044 + 0.006 * blue)
      .multiplyScalar(1 - 0.6 * lateLight);
    renderer.toneMappingExposure = keyed(EXPOSURE, f) * (1.16 + 0.09 * blue + 0.17 * lateLight);
    flash.setRGB(0, 0, 0);
    let zoom = 0;
    for (const [at, power, half, rgb] of FLASHES) {
      // One frame of attack, then the fall.
      const k = f < at ? clamp(1 - (at - f)) : pulse(f, at, half);
      flash.r += rgb[0] * power * k;
      flash.g += rgb[1] * power * k;
      flash.b += rgb[2] * power * k;
      zoom = Math.max(zoom, k * Math.min(1, power / 3 + 0.25));
    }
    u.flash.value.copy(flash);
    u.spread.value = 0.32 + 0.72 * zoom;
    u.vignette.value = 0.48 * (1 - 0.68 * zoom);
    u.radial.value = 0.16 * zoom;
    u.blur.value.copy(blur).multiplyScalar(0.44);
    u.fringe.value =
      0.0008 + 0.018 * zoom + 0.006 * ramp(F.timeStop, F.timeStop + 6, f) * (1 - ramp(F.detonate + 20, F.cloudGone, f));
    u.fade.value = ramp(0, F.fadeIn, f) * (1 - ramp(F.fadeOut, F.end, f));
    u.grainSeed.value = (Math.floor(f) * 0.6180339) % 1;
    const night = ramp(467, 479, f) * (1 - ramp(597, 690, f)),
      late = ramp(583, 700, f);
    scene.background.setRGB(0.012 - 0.006 * night, 0.008 + 0.003 * night, 0.014 + 0.016 * night);
    scene.fog.color.copy(scene.background);
    floor.material.normalScale.setScalar(0.54 - 0.27 * ramp(465, 550, f) + 0.21 * late);
    floor.material.color.setRGB(0.59 - 0.31 * night - 0.18 * late, 0.51 - 0.06 * night, 0.56 + 0.18 * night + 0.06 * late);
    rim.intensity = (0.7 + 1.3 * night + 2.1 * late) * (1 - 0.46 * suspended - 0.43 * lateLight);
    rim.position.set(6, 9 - 7.8 * late, -12);
    sun.intensity = SUN * (1 - 0.55 * ramp(F.timeStop, F.timeStop + 8, f) * (1 - ramp(F.detonate, F.cloudGone, f)));
  }
  return { renderer, scene, camera, floor, pipeline, lamps, sun, resize, grade, render: () => pipeline.render() };
}

function lerp3(keys, f) {
  return [0, 1, 2].map((i) =>
    keyed(
      keys.map(([at, v]) => [at, v[i]]),
      f,
    ),
  );
}

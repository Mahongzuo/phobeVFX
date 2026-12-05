// Entry of the showcase: the film's 836 frames, played in real time or stepped frame by frame.
// ?t=seconds opens paused on that moment; ?capture=1 renders only when asked
// (window.bellfall.renderFrame), which is how tools/compare-ref.py takes its frames.
import * as T from "three/webgpu";
import { DURATION, FPS, FRAMES, chapters, clamp } from "./timeline.js";
import { createStage } from "./stage.js";
import { loadCamera } from "./camera.js";
import { createBell } from "./vat.js";
import { createCast } from "./cast.js";
import { createVolumes } from "./volume.js";
import { aftermath } from "./effects/aftermath.js";
import { pavement } from "./effects/pavement.js";
import { ignition } from "./effects/ignition.js";
import { ward } from "./effects/ward.js";
import { strokes } from "./effects/strokes.js";
import { petals } from "./effects/petals.js";
import { details } from "./effects/filigree.js";
import { createEffects } from "./effects/index.js";

const $ = (s) => document.querySelector(s);
const query = new URLSearchParams(location.search);
const capture = query.has("capture");
const state = { time: 0, playing: !capture, speed: 1, ready: false };
const total = DURATION.toFixed(2);
// Captured frames are the picture alone, edge to edge.
if (capture)
  document.head.append(
    Object.assign(document.createElement("style"), {
      textContent:
        "header,footer{display:none!important}#stage{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;margin:0!important;border:0!important;border-radius:0!important}",
    }),
  );
let draw,
  settle = 0;

function seek(t) {
  state.time = clamp(t, 0, (FRAMES - 1) / FPS);
  if (draw) draw(state.time * FPS);
  if (!state.playing) settle = 2;
  $("#seek").value = state.time;
  $("#clock").textContent = state.time.toFixed(2).padStart(5, "0") + " / " + total;
  const chapter = chapters.filter(([a]) => state.time * FPS >= a).at(-1);
  $("#phase").textContent = chapter[1];
  for (const b of $("nav").children) b.classList.toggle("active", Number(b.dataset.frame) === chapter[0]);
}
function playing(p) {
  state.playing = p;
  $("#play").textContent = p ? "Ⅱ" : "▶";
  $("#play").setAttribute("aria-label", p ? "暂停" : "播放");
}
$("#seek").max = DURATION;
for (const [frame, name] of chapters) {
  const b = document.createElement("button");
  b.textContent = name;
  b.dataset.frame = frame;
  b.style.left = (frame / FRAMES) * 100 + "%";
  b.onclick = () => seek(frame / FPS);
  $("nav").append(b);
}
$("#play").onclick = () => playing(!state.playing);
$("#restart").onclick = () => {
  seek(0);
  playing(true);
};
$("#seek").oninput = (e) => {
  playing(false);
  seek(+e.target.value);
};
$("#speed").onchange = (e) => (state.speed = Number(e.target.value));
$("#full").onclick = async () => {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
};
addEventListener("keydown", (e) => {
  if (e.target.matches("input,select,button")) return;
  if (e.code === "Space") {
    e.preventDefault();
    playing(!state.playing);
  }
  if (e.code === "KeyR") $("#restart").click();
  if (["ArrowLeft", "ArrowRight"].includes(e.code)) {
    e.preventDefault();
    playing(false);
    // One film frame per press; ten with Shift.
    seek(state.time + ((e.code === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 10 : 1)) / FPS);
  }
});
playing(state.playing);
seek(0);

// Draw representative poses through the actual pipeline, including depth, shadows,
// volume shaders and post-processing. The film clock stays still behind the cover.
const cues = [
  ["场景", [0, 32]],
  ["升钟", [45, 53, 96, 105, 145]],
  ["合钟", [177, 180, 186, 204]],
  ["蓄力", [260, 281, 289, 319]],
  ["连斩", [326, 331, 336, 344, 355, 365, 391, 395, 410]],
  ["时停", [469, 475, 485, 518, 526, 555]],
  ["烟爆", [568, 571, 579, 590, 612, 655, 790]],
];
const nextPaint = () => new Promise(resolve => {
  if (document.hidden) setTimeout(resolve, 0);
  else requestAnimationFrame(resolve);
});

async function preparePlayback(renderer) {
  const total = cues.reduce((sum, [, frames]) => sum + frames.length, 0);
  let done = 0;
  for (const [label, frames] of cues) {
    for (const f of frames) {
      $("#notice").textContent = "正在准备" + label + " · " + Math.round(100 * done / total) + "%";
      await nextPaint();
      draw(f);
      done++;
    }
  }
  $("#notice").textContent = "准备播放 · 100%";
  if (renderer.backend.isWebGPUBackend) await renderer.backend.device.queue.onSubmittedWorkDone();
}

async function init() {
  const quality = $("#quality");
  if (capture) quality.value = "full";
  const [stage, film] = await Promise.all([createStage($("#screen")), loadCamera()]);
  const { renderer, scene, camera } = stage;
  const [bell, cast, volumes] = await Promise.all([
    createBell(scene, film.marks),
    createCast(scene, film.marks, film.scale, film),
    createVolumes(scene, film.marks),
  ]);
  // Figures first: the effects read where they stand.
  const fine = details(scene, camera, film.marks, cast);

  const layers = [
    bell,
    cast,
    volumes,
    createEffects(scene, camera, film.marks, stage.lamps),
    fine,
    pavement(scene, stage, film.marks.sword0),
    await strokes(scene, camera, film, cast, bell),
    petals(scene),
    aftermath(scene),
    ignition(scene, cast),
  ];
  const shield = ward(scene, bell);
  layers.push(shield);

  $("#backend").textContent = renderer.backend.isWebGPUBackend ? "WebGPU" : "WebGL 2";
  draw = (f) => {
    film.apply(camera, f);
    stage.grade(f, film.blur(camera, f));
    const context = { f, stage, camera, bell, cast, marks: film.marks };
    for (const layer of layers) layer.update(f, context);
    stage.render();
  };
  quality.onchange = () => {
    stage.resize();
    seek(state.time);
    quality.blur();
  };
  stage.resize();
  const warm = query.get("warmup") === "1" || (!capture && query.get("warmup") !== "0");
  if (warm) await preparePlayback(renderer);
  new ResizeObserver(() => {
    stage.resize();
    seek(state.time);
  }).observe($("#stage"));
  stage.resize();
  const requested = query.get("t");
  const still = requested !== null && Number.isFinite(Number(requested));
  if (still) playing(false);
  seek(still ? Number(requested) : state.time);
  if (warm) {
    if (renderer.backend.isWebGPUBackend) await renderer.backend.device.queue.onSubmittedWorkDone();
    await nextPaint();
  }
  $("#notice").hidden = true;
  if (!capture) {
    let last = performance.now();
    // Optional playback meter. Count rendered frames independently of film speed.
    const meter = query.has("fps") ? $("#backend") : null;
    const backend = meter?.textContent;
    let elapsed = 0, frames = 0;
    renderer.setAnimationLoop((now) => {
      const interval = Math.max(0, now - last);
      const dt = Math.min(0.1, interval / 1000);
      last = now;
      if (meter) {
        if (!state.playing || document.hidden || interval > 2000) {
          elapsed = frames = 0;
          meter.textContent = state.playing ? backend : backend + " · 已暂停";
        } else {
          elapsed += interval;
          frames++;
          if (elapsed >= 700) {
            const canvas = renderer.domElement;
            meter.textContent = backend + " · " + canvas.width + "×" + canvas.height +
              " · " + (1000 * frames / elapsed).toFixed(1) + " FPS";
            elapsed = frames = 0;
          }
        }
      }
      if (state.playing) seek((state.time + dt * state.speed) % ((FRAMES - 1) / FPS));
      else if (settle > 0) {
        settle--;
        draw(state.time * FPS);
      }
    });
  }
  const frameShown = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const point = new T.Vector3();
  const project = (x, y, z) => {
    point.set(x, y, z).project(camera);
    return [(point.x + 1) / 2, (1 - point.y) / 2];
  };
  window.bellfall = {
    seek: (t) => {
      playing(false);
      seek(t);
    },
    play: () => playing(true),
    state,
    renderer,
    benchmarkFrame: (f) => draw(f),
    diagnostics: () => ({
      ward: shield.diagnostics(),
      bellOffset: bell.impact.position.toArray(),
      bellLean: bell.impact.rotation.z,
      pose: Object.fromEntries(
        ["Hips", "Spine", "Spine2", "RightArm", "RightForeArm", "RightHand", "LeftHand", "Head"].map((n) => [
          n,
          cast.sword
            .getObjectByName("mixamorig" + n)
            .getWorldPosition(new T.Vector3())
            .toArray(),
        ]),
      ),
      grip: cast.blade.getWorldPosition(new T.Vector3()).toArray(),
      gripScreen: project(...cast.blade.getWorldPosition(new T.Vector3()).toArray()),
      edge: cast.edge.toArray(),
      base: cast.base.toArray(),
      tip: cast.tip.toArray(),
      bladeScreen: [project(...cast.base.toArray()), project(...cast.tip.toArray())],
      star: fine.spikes.position.toArray(),
      lamp: stage.lamps.cold.position.toArray(),
      screen: project(...cast.edge.toArray()),
      feet: [cast.caster, cast.sword].map((r) =>
        ["Left", "Right"].map((side) =>
          r
            .getObjectByName("mixamorig" + side + "Foot")
            .getWorldPosition(new T.Vector3())
            .toArray(),
        ),
      ),
    }),
    // Draws film frame f and resolves once it is on screen.
    async renderFrame(f) {
      playing(false);
      seek(f / FPS);
      await frameShown();
      draw(f);
      await frameShown();
    },
    // Where the film's measured landmarks are in this render, as fractions of the frame.
    // Figures and bell halves are taken where they actually stand on frame f.
    anchors(f) {
      film.apply(camera, f);
      for (const layer of layers) layer.update(f, { f, stage, camera, bell, cast, marks: film.marks });
      const right = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const toward = new T.Vector3().subVectors(camera.position, new T.Vector3()).setY(0).normalize();
      const R = 1.28,
        top = 3.065;
      const out = {};
      const bellAt = (prefix, x, y, z, front) => {
        out[prefix + "Base"] = project(x, y, z);
        out[prefix + "Top"] = project(x, y + top, z);
        out[prefix + "L"] = project(x - R * right.x, y + 0.08, z - R * right.z);
        out[prefix + "R"] = project(x + R * right.x, y + 0.08, z + R * right.z);
        out[prefix + front] = project(x + R * toward.x, y, z + R * toward.z);
      };
      const [near, far] = bell.halves.map((h) => h.position);
      bellAt("near", near.x, near.y, near.z, "Front");
      bellAt("far", far.x, far.y, far.z, "Front");
      bellAt("lip", 0, 0, 0, "Front");
      out.bellTop = out.lipTop;
      out.pile = project(0, 0, 0);
      const figure = (names, root, height, mid) => {
        const p = root.position,
          h = height * root.scale.y;
        for (const n of names) {
          out[n + "Feet"] = project(p.x, p.y, p.z);
          out[n + "Head"] = project(p.x, p.y + h, p.z);
          out[n + "Mid"] = project(p.x, p.y + h * mid(n), p.z);
        }
      };
      figure(["caster0", "caster"], cast.caster, 1.84, () => 0.5);
      figure(["sword0", "sword1", "sword2"], cast.sword, 1.94, (n) => (n === "sword2" ? 0.5 : 0.35));
      return out;
    },
  };
  state.ready = true;
}
init().catch((e) => {
  console.error(e);
  $("#notice").hidden = false;
  $("#notice").textContent = "场景载入失败。" + (e.message || String(e));
  window.bellfall = { state: { ready: false, error: e.message || String(e) } };
});

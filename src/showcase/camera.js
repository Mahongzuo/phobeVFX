// Plays the camera solved from the film (blender/showcase/camera_solve.py): one sample per
// frame of position, target and field of view, plus the shake of each impact.
import * as T from "three/webgpu";
import { F, FRAMES, clamp, mix, pulse, ramp } from "./timeline.js";

// Impacts: [frame, amplitude in world units at the target, half-life in frames].
const SHAKES = [
  [F.ignite, 0.05, 5],
  [F.close, 0.3, 6],
  [F.chargeBurst, 0.1, 5],
  [F.dashHit, 0.16, 4],
  [344, 0.12, 4],
  [354, 0.12, 4],
  [364, 0.16, 4],
  [392, 0.38, 7],
  [F.lanceFlash, 0.3, 6],
  [F.detonate, 0.6, 10],
];

export async function loadCamera() {
  const data = await (await fetch("./assets/showcase/camera.json")).json();
  if (data.frames.length !== FRAMES) throw new Error(`camera.json has ${data.frames.length} frames, the film ${FRAMES}`);
  const sample = (f) => {
    const x = clamp(f, 0, FRAMES - 1),
      i = Math.min(FRAMES - 2, Math.floor(x)),
      k = x - i;
    return data.frames[i].map((v, n) => mix(v, data.frames[i + 1][n], k));
  };
  const target = new T.Vector3(),
    ghost = new T.PerspectiveCamera(),
    a = new T.Vector3(),
    b = new T.Vector3(),
    blur = new T.Vector2();
  function place(camera, f) {
    const [px, py, pz, tx, ty, tz, fov] = sample(f);
    let sx = 0,
      sy = 0;
    for (const [at, amp, half] of SHAKES) {
      const k = amp * pulse(f, at, half);
      sx += k * Math.sin((f - at) * 2.9 + at);
      sy += k * Math.cos((f - at) * 3.7 + at * 1.3);
    }
    // Frame the stationary centre of the seal until the camera pushes in.
    const hold = 1 - ramp(177, 205, f);
    camera.position.set(px + 0.38 * hold, py, pz - 0.97 * hold);
    target.set(tx + sx + 0.38 * hold, ty + sy, tz - 0.97 * hold);
    camera.fov = fov;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  return {
    marks: { ...data.marks, caster0: [0, 0] },
    scale: data.scale,
    apply: (camera, f) => place(camera, f),
    // How far the picture travels during the exposure (half a frame either side), in uv units.
    // Taken from the solved path, so a paused frame blurs exactly as it does in motion.
    blur(camera, f) {
      ghost.aspect = camera.aspect;
      place(ghost, f);
      const point = target.clone(); // what the camera looks at on this frame
      place(ghost, f - 0.5);
      a.copy(point).project(ghost);
      place(ghost, f + 0.5);
      b.copy(point).project(ghost);
      // Clip space spans 2 across the picture and uv 1; uv runs downward. Shutter: half the frame.
      return blur.set((b.x - a.x) / 2, -(b.y - a.y) / 2).multiplyScalar(0.5);
    },
  };
}

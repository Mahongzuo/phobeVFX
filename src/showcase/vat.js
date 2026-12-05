// The bell: two halves that rise and meet, the closed bell, and its shards played from the
// rigid body bake (blender/showcase/fracture_vat.py), then the cyan plates and chips the
// cloud uncovers. The bake holds, per frame and piece, position, shown flag and quaternion.
import * as T from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { F, clamp, mix, ramp, gate, pulse, keyed } from "./timeline.js";

// Fetches a .gz file whether or not the server already decoded it.
export async function loadGz(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const raw = await res.arrayBuffer();
  const head = new Uint8Array(raw, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return raw;
  return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

// The four sword cuts light up on these frames (one per slash).
const CUT_FRAMES = [F.dashHit, 344, 354, 364];

export async function createBell(scene, marks) {
  const [gltf, meta, raw] = await Promise.all([
    new GLTFLoader().loadAsync("./assets/showcase/bell-shards.glb"),
    fetch("./assets/showcase/bell-vat.json").then((r) => r.json()),
    loadGz("./assets/showcase/bell-vat.bin.gz"),
  ]);
  if (!meta.passed) throw new Error("bell-vat.json is marked as failed by the bake: " + meta.problems.join("; "));
  const data = new Float32Array(raw);
  const stride = meta.pieces * 8;
  if (data.length !== meta.frames * stride)
    throw new Error(`bell-vat.bin.gz holds ${data.length} floats, expected ${meta.frames * stride}`);
  const node = (name) => {
    const o = gltf.scene.getObjectByName(name);
    if (!o) throw new Error(`bell-shards.glb has no node ${name}`);
    return o;
  };
  const shards = meta.names.slice(0, meta.shards).map(node);
  const group = new T.Group();
  for (const o of shards) {
    group.add(o);
    o.traverse((m) => {
      if (m.isMesh) m.castShadow = m.receiveShadow = true;
    });
  }
  // Fracture faces glow teal while time is stopped.
  const inner = new Set();
  group.traverse((m) => {
    if (m.isMesh && m.material.name === "Fracture interior") inner.add(m.material);
  });
  for (const m of inner) {
    m.color.set(0x4a4450); // broken stone, as in the film, until time stops
    m.emissive = new T.Color(0x1fd0d8);
  }

  // What is left after the detonation never moves, so each kind is one mesh in its final pose.
  const pos = new T.Vector3(),
    quat = new T.Quaternion(),
    one = new T.Vector3(1, 1, 1),
    mat4 = new T.Matrix4();
  const last = (meta.frames - 1) * stride;
  function gather(from, count) {
    const parts = [];
    for (let i = from; i < from + count; i++) {
      const at = last + i * 8;
      pos.fromArray(data, at);
      const small = from !== meta.shards,
        k = small ? 0.71 : 0.64 + 0.12 * Math.sin(i * 7.41);
      pos.x *= small ? 1.24 : 1.13;
      pos.z *= 1.14;
      pos.y *= k;
      mat4.compose(pos, quat.fromArray(data, at + 4), one.setScalar(k));
      node(meta.names[i]).traverse((m) => {
        if (!m.isMesh) return;
        const g = new T.BufferGeometry();
        g.setAttribute("position", m.geometry.getAttribute("position").clone());
        g.setAttribute("normal", m.geometry.getAttribute("normal").clone());
        if (m.geometry.index) g.setIndex(m.geometry.index.clone());
        parts.push(g.applyMatrix4(mat4));
      });
    }
    return mergeGeometries(parts);
  }
  const crystal = new T.MeshStandardMaterial({
    color: 0x49d8e6,
    emissive: 0x18b7d6,
    emissiveIntensity: 0.6,
    roughness: 0.16,
    metalness: 0.1,
    transparent: true,
    opacity: 0.8,
    side: T.DoubleSide,
    depthWrite: false,
  });
  const plates = new T.Mesh(gather(meta.shards, meta.plates), crystal);
  const chips = new T.Mesh(gather(meta.shards + meta.plates, meta.chips), crystal.clone());
  plates.renderOrder = chips.renderOrder = 2;

  const halves = [node("HalfNear"), node("HalfFar")];
  for (const h of halves)
    h.traverse((m) => {
      if (m.isMesh) m.castShadow = m.receiveShadow = true;
    });

  for (const h of halves)
    h.traverse((m) => {
      if (!m.isMesh) return;
      m.material = m.material.clone();
      m.material.roughness = 0.46;
      m.material.color.multiplyScalar(0.72);
      // Fracture faces share the late cyan material in the GLB. The rising halves
      // have their own dark bronze interior, even when seeking back from the blast.
      m.material.emissive.set(0);
      if (m.material.name === "Fracture interior") {
        m.material.color.set(0x332122);
        m.material.emissive.setRGB(0.006, 0.0008, 0.0005);
      }
    });
  const near = new T.Vector3(marks.near[0], 0, marks.near[1]);

  // Each sword cut is its own strip of the Cuts mesh (a quarter of the V range).
  const cutsMesh = node("Cuts");
  let cutSource;
  cutsMesh.traverse((m) => {
    if (m.isMesh) cutSource = m.geometry;
  });
  const cuts = [0, 1, 2, 3].map((c) => {
    const g = cutSource.toNonIndexed();
    const uv = g.getAttribute("uv"),
      keep = [];
    // The bake wrote V = cut / 4 (+ up to 0.24 across the strip); glTF stores it flipped.
    for (let v = 0; v < uv.count; v += 3) {
      const mean = 1 - (uv.getY(v) + uv.getY(v + 1) + uv.getY(v + 2)) / 3;
      if (clamp(Math.floor(mean / 0.25), 0, 3) === c) keep.push(v, v + 1, v + 2);
    }
    const p = g.getAttribute("position"),
      out = new Float32Array(keep.length * 3);
    keep.forEach((v, i) => out.set([p.getX(v), p.getY(v), p.getZ(v)], i * 3));
    const strip = new T.BufferGeometry();
    strip.setAttribute("position", new T.BufferAttribute(out, 3));
    return new T.Mesh(
      strip,
      new T.MeshBasicMaterial({
        color: new T.Color(1.6, 2.6, 4.2),
        transparent: true,
        opacity: 0,
        blending: T.AdditiveBlending,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    );
  });
  const fissures = node("Fissures");
  const seam = new T.MeshBasicMaterial({
    color: new T.Color(0.65, 1.85, 3.6),
    transparent: true,
    opacity: 0,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
  });
  fissures.traverse((m) => {
    if (m.isMesh) m.material = seam;
  });
  // Rock on the lower lip. Move the cuts and the baked body in one transform,
  // keeping ground scars and the independently solved camera stationary relative to this kick.
  const impact = new T.Group();
  impact.add(group, ...cuts, fissures);
  scene.add(impact, plates, chips, ...halves);
  // Frame, ground slide X/Z, lean toward screen right, pitch, lift.
  const hits = [
    [331, 0, 0, 0, 0, 0],
    [334, -0.23, -0.09, -0.075, -0.047, 0.04],
    [336, -0.35, -0.12, -0.116, -0.063, 0.067],
    [340, -0.19, -0.07, 0.034, 0.019, 0],
    [343, -0.17, -0.07, 0.005, 0, 0],
    [346, 0.12, 0.08, 0.13, 0.052, 0.082],
    [348, 0.27, 0.14, 0.17, 0.064, 0.11],
    [351, 0.17, 0.07, 0.081, 0.028, 0.02],
    [353, 0.14, 0.04, 0.055, 0.01, 0],
    [355, 0.46, -0.04, 0.19, -0.066, 0.13],
    [357, 0.61, -0.12, 0.22, -0.095, 0.09],
    [360, 0.43, -0.09, -0.039, 0.016, 0],
    [363, 0.38, -0.06, 0.022, 0.006, 0],
    [365, 0.14, 0.08, -0.13, 0.065, 0.082],
    [367, 0.04, 0.11, -0.105, 0.054, 0.035],
    [370, 0.08, 0.03, 0.045, -0.027, 0],
    [374, 0.015, 0, -0.016, 0.009, 0],
    [380, 0, 0, 0, 0, 0],
    [389, 0, 0, 0, 0, 0],
    [391, -0.09, -0.045, -0.047, -0.035, 0.034],
    [394, 0, 0, 0, 0, 0],
  ];
  const axes = [1, 2, 3, 4, 5].map((j) => hits.map((row) => [row[0], row[j]]));

  const qa = new T.Quaternion(),
    qb = new T.Quaternion();
  function update(f) {
    const [dx, dz, lean, pitch, lift] = axes.map((keys) => keyed(keys, f));
    impact.rotation.set(pitch, 0.24 * lean, -lean);
    impact.position.set(dx * 0.64, lift * 0.28 + 1.07 * Math.hypot(lean, pitch), dz);
    // The halves: far side first, up through the ground, then together.
    // The last gap stays open for two exposures before the impact.
    const slide = keyed(
      [
        [F.slide, 1],
        [172, 0.99],
        [174, 0.78],
        [175, 0.43],
        [176, 0.4],
        [F.close, 0],
      ],
      f,
    );
    halves.forEach((h, i) => {
      const sign = i ? -1 : 1,
        from = i ? F.riseFar : F.riseNear;
      h.visible = f >= from && f < F.close;
      h.position.copy(near).multiplyScalar(sign * slide);
      h.position.y =
        -3.06 *
        (1 -
          keyed(
            [
              [from - 1, 0],
              [from + 3, 0.16],
              [from + 12, 0.42],
              [from + 25, 0.69],
              [from + 42, 0.94],
              [from + 56, 1],
            ],
            f,
          ));
    });
    // The closed bell is the bake's first frame; from the shatter on the bake plays.
    group.visible = f >= F.close;
    if (group.visible) {
      const x = clamp(f - meta.start, 0, meta.frames - 1),
        i = Math.min(meta.frames - 2, Math.floor(x)),
        k = x - i;
      const gone = 1 - ramp(F.detonate + 5, F.detonate + 30, f);
      for (let n = 0; n < shards.length; n++) {
        const a = i * stride + n * 8,
          b = a + stride,
          o = shards[n];
        o.position.set(mix(data[a], data[b], k), mix(data[a + 1], data[b + 1], k), mix(data[a + 2], data[b + 2], k));
        qa.fromArray(data, a + 4);
        qb.fromArray(data, b + 4);
        o.quaternion.copy(qa).slerp(qb, k);
        const scatter = ramp(469, 482, f);
        o.position.x *= 1 + 0.12 * scatter;
        o.position.z *= 1 + 0.09 * scatter;
        o.scale.setScalar(gone * (1 - (0.36 + 0.085 * Math.sin(n * 5.3)) * scatter));
      }
      group.visible = gone > 0;
    }
    const teal = ramp(F.timeStop, F.timeStop + 10, f) * (1 - ramp(F.detonate, F.detonate + 6, f));
    for (const m of inner) m.emissiveIntensity = 0.039 * teal;
    cuts.forEach((c, n) => {
      c.material.opacity = f < CUT_FRAMES[n] || f >= meta.beats.shatter ? 0 : 0.026 + 0.58 * pulse(f, CUT_FRAMES[n], 2.4);
      c.visible = c.material.opacity > 0;
    });
    seam.opacity = 0.068 * gate(f, F.heavyStart, F.heavyFlare, meta.beats.shatter, meta.beats.shatter + 3);
    fissures.visible = seam.opacity > 0;
    // The remains: uncovered by the thinning cloud, brighter for a moment, then they dissolve.
    const shown = f >= F.detonate + 12;
    plates.visible = chips.visible = shown && f < F.crystalsGone;
    if (shown) {
      const fadeOut = 1 - ramp(F.cloudGone + 40, F.crystalsGone, f);
      crystal.opacity = 0.37 * fadeOut * ramp(587, 622, f);
      crystal.emissiveIntensity =
        0.085 *
        keyed(
          [
            [F.detonate, 1.0],
            [F.cloudGone, 0.45],
            [F.cloudGone + 30, 0.9],
            [F.crystalsGone, 0.3],
          ],
          f,
        );
      chips.material.opacity = 0.27 * ramp(580, 618, f) * (1 - ramp(F.cloudGone + 10, F.crystalsGone - 30, f));
      chips.material.emissiveIntensity = crystal.emissiveIntensity * 0.8;
    }
  }
  return { update, halves, near, meta, impact };
}

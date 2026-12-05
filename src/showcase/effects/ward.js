import * as T from "three/webgpu";
import {
  positionLocal as p,
  normalView,
  positionViewDirection,
  texture,
  atan,
  vec2,
  vec3,
  uniform,
  smoothstep,
  abs,
  dot,
  sin,
  exp,
} from "three/tsl";
import { gate, keyed, seeded } from "../timeline.js";
import { summon } from "./summon.js";

const tau = Math.PI * 2;
function engraving() {
  // Cylindrical atlas, shared across the split. R scrollwork, G branching seams, B hot edges.
  const c = document.createElement("canvas");
  c.width = 3072;
  c.height = 1536;
  const g = c.getContext("2d"),
    rand = seeded(821);
  g.fillStyle = "black";
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = "lighter";
  g.strokeStyle = "red";
  g.lineCap = "round";
  function line(w, draw) {
    g.lineWidth = w;
    g.beginPath();
    draw();
    g.stroke();
  }
  // Work in units of 1/480 of the bell height axis, measured from the foot.
  g.translate(0, 1536);
  g.scale(1, -1);
  for (const y of [155, 177, 214, 245, 259, 506, 518, 546, 602, 619, 665, 925, 944, 980, 1032, 1088, 1112, 1208]) {
    line(3, () => {
      g.moveTo(0, y);
      g.lineTo(3072, y);
    });
  }
  for (let i = 0; i < 16; i++) {
    g.save();
    g.translate(96 + 192 * i, 0);
    for (const [base, h] of [
      [271, 224],
      [674, 237],
      [1116, 110],
    ]) {
      g.save();
      g.translate(0, base);
      g.scale(1, h / 220);
      if (i % 4 === 0 && base === 674) {
        g.lineWidth = 4;
        g.strokeRect(-67, 6, 134, 208);
        g.strokeRect(-59, 13, 118, 194);
        for (let k = 0; k < 6; k++)
          line(9, () => {
            const y = 40 + k * 27;
            g.moveTo(-40, y);
            g.lineTo(k % 3 ? 40 : -8, y);
            g.moveTo(9, y);
            g.lineTo(40, y);
          });
      } else
        for (const sign of [-1, 1]) {
          g.save();
          g.scale(sign, 1);
          line(4, () => {
            g.moveTo(0, 5);
            g.bezierCurveTo(22, 62, 112, 52, 82, 142);
            g.bezierCurveTo(59, 215, 6, 171, 0, 217);
          });
          for (const [x, y, r] of [
            [39, 115, 46],
            [24, 51, 18],
            [66, 181, 22],
            [82, 29, 13],
            [16, 171, 16],
          ]) {
            for (const s of [1, 0.78])
              line(s === 1 ? 4 : 2, () => {
                for (let k = 0; k <= 75; k++) {
                  const a = k * 0.14 + 0.42,
                    b = s * r * (1 - k / 82);
                  g.lineTo(x + b * Math.cos(a), y + b * 0.83 * Math.sin(a));
                }
              });
          }
          g.restore();
        }
      g.restore();
    }
    g.restore();
  }
  function vein(x, y, dx, dy, w, n, branch) {
    const pts = [[x, y]];
    for (let i = 0; i < n; i++) {
      x += dx + (rand() - 0.5) * 24;
      y += dy * (0.4 + rand());
      pts.push([x, y]);
      if (branch && rand() < 0.14) vein(x, y, (rand() - 0.5) * 31, dy * 0.58, w * 0.46, 6 + rand() * 11, false);
    }
    for (const [col, k] of [
      ["#00002c", 6],
      ["#00006a", 2.4],
      ["lime", 1],
    ]) {
      g.strokeStyle = col;
      for (let i = 1; i < pts.length; i++)
        line(Math.max(0.6, w * k * (1 - i / pts.length)), () => {
          g.moveTo(...pts[i - 1]);
          g.lineTo(...pts[i]);
        });
    }
  }
  for (let i = 0; i < 18; i++)
    vein(((i + 0.3 + rand() * 0.4) * 3072) / 18, 64, (rand() - 0.5) * 9, 16, 4 + rand() * 7, 20 + rand() * 55, true);
  vein(1790, 93, -0.14, 17, 17, 78, true);
  const map = new T.CanvasTexture(c);
  map.wrapS = T.RepeatWrapping;
  map.anisotropy = 8;
  return map;
}
export function ward(scene, bell) {
  const map = engraving(),
    heat = uniform(0),
    gold = uniform(0),
    spread = uniform(0),
    phase = uniform(0),
    trace = uniform(0),
    veil = uniform(0);
  const angle = atan(p.x, p.z.add(0.00001)),
    h = p.y;
  const ink = texture(map, vec2(angle.div(tau).add(0.5), h.div(3.2)));
  const grain = sin(angle.mul(15).add(h.mul(9)))
    .mul(0.07)
    .add(sin(h.mul(37).sub(angle.mul(29))).mul(0.04));
  const light = exp(abs(p.x.sub(0.74).add(grain).add(phase)).mul(-4)).add(smoothstep(2.23, 2.56, h).mul(0.87));
  const patch = smoothstep(0.28, 0.73, light.add(spread.mul(smoothstep(0.12, 0.85, abs(p.x)))).add(grain));
  const wall = new T.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
  });
  wall.forceSinglePass = true;
  const wallRim = abs(dot(normalView, positionViewDirection)).oneMinus().pow(2.1);
  const red = ink.g
    .mul(0.56)
    .add(ink.b.mul(0.22))
    .add(ink.r.mul(0.14))
    .mul(heat)
    .mul(
      sin(angle.mul(5).add(h.mul(2)).sub(phase))
        .mul(0.37)
        .add(0.63),
    );
  const metal = ink.r.mul(0.115).add(0.004).mul(trace);
  // Keep the dark bronze body legible inside the ward: focus gold radiance on engravings,
  // molten fracture veins, and grazing Fresnel edges rather than flooding the whole bell white-yellow.
  const blaze = patch
    .mul(ink.r.mul(1.05).add(wallRim.mul(0.36)).add(0.016).add(grain.mul(0.18)))
    .add(ink.g.mul(0.74).mul(patch.add(0.24)))
    .add(ink.b.mul(0.12).mul(patch.add(0.16)))
    .mul(gold);
  const blazeCore = ink.g.mul(0.55).add(wallRim.mul(0.28)).mul(patch).mul(gold);
  wall.colorNode = vec3(0.95, 0.014, 0.006)
    .mul(red)
    .add(vec3(1, 0.52, 0.24).mul(metal))
    .add(vec3(1.95, 0.72, 0.08).mul(blaze))
    .add(vec3(1.15, 0.88, 0.26).mul(blazeCore));
  const phantom = new T.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.FrontSide,
  });
  const rim = abs(dot(normalView, positionViewDirection)).oneMinus().pow(3.2);
  const bands = sin(h.mul(16).sub(phase.mul(2))).mul(0.25).add(0.75);
  phantom.colorNode = vec3(1.25, 0.44, 0.075)
    .mul(veil)
    .mul(rim.mul(0.42).add(ink.r.mul(0.055)).add(0.002))
    .mul(bands)
    .mul(
      sin(angle.mul(9).add(h.mul(11)).add(phase))
        .mul(0.32)
        .add(0.68),
    );
  const solid = new T.Group(),
    ghost = new T.Group();
  scene.add(solid, ghost);
  bell.halves.forEach((half) => {
    const skins = [];
    half.traverse((o) => {
      if (o.isMesh) skins.push(o);
    });
    for (const o of skins) {
      const skin = new T.Mesh(o.geometry, wall);
      skin.renderOrder = 3;
      o.add(skin);
      solid.add(skin.clone());
      const echo = new T.Mesh(o.geometry, phantom);
      echo.renderOrder = 3;
      ghost.add(echo);
    }
  });
  const air = summon(scene, bell);
  const glyph = scene.getObjectByName("WardGlyph金");
  return {
    diagnostics: () => ({
      closed: solid.visible,
      outline: ghost.visible,
      glyph: glyph.parent.visible && glyph.visible && glyph.material.opacity > 0.001,
    }),
    update(f, ctx) {
      air(f, ctx);
      solid.visible = f >= 177 && f < 270;
      ghost.visible = f > 177 && f < 231;
      if (f < 90 || f >= 270) return;
      phase.value = 0.14 * Math.sin(f * 0.18) + 0.07 * (Math.min(186, Math.max(177, f)) - 177);
      heat.value = gate(f, 91, 112, 167, 179) * 0.88 + 0.29 * gate(f, 182, 191, 215, 248);
      trace.value = gate(f, 91, 111, 232, 270);
      gold.value = keyed(
        [
          [176.99, 0],
          [177, 0.84],
          [179, 0.44],
          [182, 0.26],
          [185, 0.085],
          [190, 0.015],
          [213, 0],
        ],
        f,
      );
      spread.value = gate(f, 177, 179, 182, 186) * 0.84;
      veil.value = gate(f, 177, 180, 193, 224) * 0.34;
      solid.scale.setScalar(1 + 0.16 * gate(f, 177, 179, 181, 188));
      ghost.scale.set(2.45, 1.82, 2.45);
      ghost.rotation.y = 0.005 * (f - 177);
    },
  };
}

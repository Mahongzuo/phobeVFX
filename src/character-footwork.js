// Analytic two-bone IK for the two imported Mixamo rigs. Targets are ankle
// positions; restoring the sampled pose before the next mixer tick keeps IK
// independent of frame rate and allows the shot timeline to seek backwards.
import * as T from "three";

export function createFootwork(model) {
  let skin;
  model.traverse((o) => {
    if (!skin && o.isSkinnedMesh) skin = o.skeleton;
  });
  const hips = model.getObjectByName("mixamorigHips");
  const legs = ["Left", "Right"].map((side) => {
    const bones = ["UpLeg", "Leg", "Foot", "ToeBase"].map((n) =>
      model.getObjectByName("mixamorig" + side + n),
    );
    const bind = skin.boneInverses[skin.bones.indexOf(bones[2])]
      .clone()
      .invert();
    return {
      bones,
      original: bones.map((b) => b.quaternion.clone()),
      rest: new T.Vector3().setFromMatrixPosition(bind),
      rotation: new T.Quaternion().setFromRotationMatrix(bind),
      target: new T.Vector3(),
      lift: 0,
      offsetX: 0,
      offsetZ: 0,
    };
  });
  const hip = new T.Vector3(),
    ankle = new T.Vector3();
  const axis = new T.Vector3(),
    bend = new T.Vector3(),
    kneeGoal = new T.Vector3();
  const from = new T.Vector3(),
    to = new T.Vector3(),
    forward = new T.Vector3();
  const parentQ = new T.Quaternion(),
    delta = new T.Quaternion(),
    basis = new T.Quaternion(),
    yawQ = new T.Quaternion();
  const up = new T.Vector3(0, 1, 0);
  const inverseParent = new T.Quaternion(),
    sole = new T.Quaternion();
  let saved = false,
    hipY = hips.position.y;

  function restore() {
    if (!saved) return;
    hips.position.y = hipY;
    for (const leg of legs)
      leg.bones.forEach((b, i) => b.quaternion.copy(leg.original[i]));
    saved = false;
  }
  function aim(bone, child, target) {
    bone.getWorldPosition(from);
    child.getWorldPosition(to).sub(from).normalize();
    from.subVectors(target, from).normalize();
    delta.setFromUnitVectors(to, from);
    bone.parent.getWorldQuaternion(parentQ);
    bone.quaternion.premultiply(
      delta.premultiply(inverseParent.copy(parentQ).invert()).multiply(parentQ),
    );
  }
  // offsets are in stage axes, so a sideways or backwards step retains its
  // movement direction even when the upper body faces a locked target.
  function plant(space, x, z, yaw, weight = 1, crouch = 0) {
    if (weight <= 0) return;
    hipY = hips.position.y;
    saved = true;
    space.getWorldQuaternion(basis);
    yawQ.setFromAxisAngle(up, yaw);
    let lower = 0;
    for (const leg of legs) {
      const [thigh, shin, foot] = leg.bones;
      leg.bones.forEach((b, i) => leg.original[i].copy(b.quaternion));
      const dest = leg.target.copy(leg.rest).applyQuaternion(yawQ);
      dest.x += x + leg.offsetX;
      dest.z += z + leg.offsetZ;
      dest.y += leg.lift;
      space.localToWorld(dest);
      thigh.getWorldPosition(hip);
      const length = shin.position.length() + foot.position.length() - 0.001;
      const across = (hip.x - dest.x) ** 2 + (hip.z - dest.z) ** 2;
      lower = Math.max(
        lower,
        hip.y - dest.y - Math.sqrt(Math.max(0.001, length * length - across)),
      );
    }
    // When the stance widens, let the hips settle far enough for both heels to stay down.
    const drop = Math.min(0.14, lower) + crouch;
    const settle = T.MathUtils.smoothstep(crouch, 0, 0.018);
    hips.position.y -= (drop + settle * Math.max(0, lower - drop)) * weight;
    forward.set(Math.sin(yaw), 0, Math.cos(yaw)).applyQuaternion(basis);
    for (const leg of legs) {
      const [thigh, shin, foot, toe] = leg.bones;
      thigh.getWorldPosition(hip);
      foot.getWorldPosition(ankle);
      const target = leg.target.lerp(ankle, 1 - weight);
      axis.subVectors(target, hip);
      const a = shin.position.length(),
        b = foot.position.length();
      const length = T.MathUtils.clamp(
        axis.length(),
        Math.abs(a - b) + 0.00001,
        a + b - 0.00001,
      );
      axis.normalize();
      bend.copy(forward).addScaledVector(axis, -forward.dot(axis)).normalize();
      const along = (length * length + a * a - b * b) / (2 * length);
      kneeGoal
        .copy(hip)
        .addScaledVector(axis, along)
        .addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)));
      foot.getWorldQuaternion(delta);
      sole
        .copy(delta)
        .slerp(
          parentQ.copy(basis).multiply(yawQ).multiply(leg.rotation),
          weight,
        );
      aim(thigh, shin, kneeGoal);
      aim(shin, foot, target);
      foot.quaternion.copy(
        shin.getWorldQuaternion(parentQ).invert().multiply(sole),
      );
      toe.quaternion.slerp(identity, weight);
    }
  }
  const identity = new T.Quaternion();
  return { legs, plant, restore };
}

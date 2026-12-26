// Eight tapered capsules per actor. Limit work to the closest visitor and
// bird in the lamplight, independently of flock size. No extra shadow passes.
const PARTS = 8;
export const casterShader = /* glsl */ `
  uniform highp vec4 diyoBones[${4 * PARTS}];
  uniform vec2 diyoWeights[DIYO_COUNT];

  #ifdef DIYO_PAVING
    float contactAt(highp vec3 p, highp vec4 joint, float size) {
      highp vec3 delta = p - joint.xyz;
      float height = max(0., abs(delta.y) - joint.w);
      return step(.001, joint.w) * (1. - smoothstep(0., size, height))
        * (1. - smoothstep(0., size, length(delta.xz)));
    }
    float diyoContact(highp vec3 p) {
      // Toe and heel positions from the two strides, then belly and claws.
      float feet = max(max(contactAt(p, diyoBones[4], .16), contactAt(p, diyoBones[5], .16)),
                       max(contactAt(p, diyoBones[10], .16), contactAt(p, diyoBones[11], .16)));
      float claws = max(contactAt(p, diyoBones[21], .085), contactAt(p, diyoBones[23], .085));
      float belly = max(contactAt(p, diyoBones[16], .29), contactAt(p, diyoBones[17], .29));
      return max(feet, min(1., claws * .7 + belly * .55));
    }
  #endif

  float diyoOcclusion(int base, highp vec3 light, highp vec3 ray, float sourceRadius) {
    // Closest approach of each limb to the finite light-to-stone segment.
    // A shadow widens with the gap between the blocker and the receiver.
    highp float invLen2 = 1. / max(dot(ray, ray), .00001);
    // Reject rays that miss the entire figure before testing its limbs.
    highp vec3 centre = diyoBones[base].xyz - light;
    float nearT = clamp(dot(centre, ray) * invLen2, 0., 1.);
    highp vec3 delta = centre - ray * nearT;
    if (dot(delta, delta) > 1.21) return 0.;
    float blocked = 0.;
    for (int i = 0; i < ${PARTS}; i++) {
      highp vec4 a = diyoBones[base + 2*i];
      if (a.w <= 0.) continue;
      highp vec4 b = diyoBones[base + 2*i + 1];
      highp vec3 d = b.xyz - a.xyz;
      highp vec3 p = a.xyz - light;
      highp vec3 lateral = d - ray * (dot(d, ray) * invLen2);
      float u = clamp(-dot(p, lateral) / max(dot(lateral, lateral), .000001), 0., 1.);
      highp vec3 closest = p + d * u;
      float t = clamp(dot(closest, ray) * invLen2, 0., 1.);
      float gap = length(closest - t * ray) - mix(a.w, b.w, u);
      float blur = .004 + sourceRadius * (1. - t);
      blocked = max(blocked, 1. - smoothstep(-blur, blur, gap));
    }
    return blocked;
  }

  float diyoMovingVisibility(vec2 weights, highp vec3 light, highp vec3 ray, float scale) {
    float lit = 1.;
    if (weights.x > .0) lit *= 1. - weights.x * diyoOcclusion(0, light, ray, .038 * scale);
    if (weights.y > .0) lit *= 1. - weights.y * diyoOcclusion(${2 * PARTS}, light, ray, .038 * scale);
    return lit;
  }
`;

export function movingCasters(THREE, spots) {
  const bones = Array.from({ length: PARTS * 4 }, () => new THREE.Vector4(0, 0, 0, 0));
  const weights = spots.map(() => new THREE.Vector2());
  const point = new THREE.Vector3();
  let cursor = 0;
  function endpoint(node, r, x = 0, y = 0, z = 0) {
    point.set(x, y, z).applyMatrix4(node.matrixWorld);
    bones[cursor++].set(point.x, point.y, point.z, r);
  }

  function person({ group, joints }) {
    group.updateWorldMatrix(true, false);
    cursor = 0;
    if (!joints) {
      endpoint(group, .24, 0, .08);
      endpoint(group, .16, 0, 1.1);
      endpoint(group, .13, 0, 1.27);
      endpoint(group, .13, 0, 1.29);
      return;
    }
    endpoint(group, .2, 0, .83);
    endpoint(group, .18, 0, 1.33);
    endpoint(group, .1, 0, 1.49);
    endpoint(group, .114, 0, 1.61);
    for (let i = 0; i < 6; i += 3) {
      const foot = joints[i], knee = joints[i + 1], hip = joints[i + 2];
      endpoint(group, .059, foot.x, foot.y, foot.z + .13);
      endpoint(group, .065, foot.x, foot.y, foot.z);
      endpoint(group, .067, foot.x, foot.y, foot.z);
      endpoint(group, .079, knee.x, knee.y, knee.z);
      endpoint(group, .083, knee.x, knee.y, knee.z);
      endpoint(group, .1, hip.x, hip.y, hip.z);
    }
  }

  function joint(rig, key, radius) {
    const node = rig[key]?.bone || rig.root.bone;
    node.updateWorldMatrix(true, false);
    endpoint(node, radius);
  }

  function pigeon({ group, animator }) {
    cursor = PARTS * 2;
    const s = group.scale.x;
    if (!animator?.valid) {
      group.updateWorldMatrix(true, false);
      endpoint(group, .09 * s, 0, 0, -.12);
      endpoint(group, .12 * s, 0, 0, .09);
      endpoint(group, .07 * s, 0, .06, .13);
      endpoint(group, .075 * s, 0, .09, .2);
      return;
    }
    // Read just the animated joint chains we need, before Three's render pass.
    const { bones: rig, wingRig, wingL, wingR, outerL, outerR } = animator;
    joint(rig, 'tail1', .082 * s); joint(rig, 'chest2', .145 * s);
    joint(rig, 'neck1', .084 * s); joint(rig, 'head', .087 * s);
    joint(rig, 'lHip', .038 * s); joint(rig, 'lToe2', .018 * s);
    joint(rig, 'rHip', .038 * s); joint(rig, 'rToe2', .018 * s);
    if (wingRig?.visible) {
      for (let i = 0; i < 2; i++) {
        const inner = i ? wingR : wingL, outer = i ? outerR : outerL;
        outer.updateWorldMatrix(true, false);
        endpoint(inner, .086 * s);
        endpoint(outer, .069 * s);
        endpoint(outer, .069 * s);
        endpoint(outer, .025 * s, i ? -.445 : .445, 0, -.103);
      }
    }
  }

  function distance(actor) {
    if (!actor?.group?.visible) return Infinity;
    const pos = actor.group.position;
    if (Math.abs(pos.x) > 6 || Math.abs(pos.z) > 6 || pos.y > 7) return Infinity;
    let closest = Infinity;
    for (const spot of spots) closest = Math.min(closest, spot.pos.distanceToSquared(pos));
    return closest;
  }

  function weight(actor, pos) {
    if (!actor) return 0;
    // Fade before the distance cutoff so that distant flybys never pop.
    return 1 - THREE.MathUtils.smoothstep(pos.distanceToSquared(actor.group.position), 1.3 ** 2, 1.95 ** 2);
  }

  function update(life, guide) {
    let visitor, bird;
    let humanDist = 1.95 ** 2, birdDist = humanDist;
    for (const actor of life?.people || []) {
      const d = distance(actor);
      if (d < humanDist) { visitor = actor; humanDist = d; }
    }
    for (const actor of life?.pigeons || []) {
      const d = distance(actor);
      if (d < birdDist) { bird = actor; birdDist = d; }
    }
    if (distance(guide) < birdDist) bird = guide;
    for (let i = 0; i < spots.length; i++) {
      const pos = spots[i].pos;
      weights[i].set(weight(visitor, pos), weight(bird, pos));
    }
    for (const v of bones) v.w = 0;
    if (visitor) person(visitor);
    if (bird) pigeon(bird);
  }
  return { bones, weights, update };
}

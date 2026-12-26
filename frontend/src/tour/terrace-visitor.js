import { dressVisitor } from './visitor-clothing';
import { assetUrl } from '@/utils/assetUrl';
import { fetchBinary } from '@/utils/fetchGz';
import { downshiftMaterialForLowTier } from './model-cache';

// In metres. The narrow crossing between the front step and Garuda pedestal
// opens out into a wide turn at either end of the raised platform.
const TERRACE = [
  [2.03, 3.78], [2.92, 3.77], [3.52, 3.99], [3.64, 4.56], [3.26, 5.02],
  [2.57, 5.07], [1.27, 4.57], [.52, 4.31], [0, 4.3], [-.55, 4.31],
  [-1.92, 4.88], [-2.92, 5.04], [-3.56, 4.77], [-3.59, 4.17],
  [-3.04, 3.79], [-2.03, 3.8], [-.55, 4.26], [0, 4.28], [.55, 4.26],
];
const SQUARE = [
  [-3.8, 6.6], [2.7, 6.5], [6.35, 5.7], [6.85, 1.5], [6.8, -4.5],
  [4.6, -6.5], [-3.5, -6.6], [-6.7, -4.1], [-6.9, 1.5], [-6.3, 5.55],
];

function lampLight(THREE, mesh, group) {
  // The shoes and clothing catch the same firelight that they block. Use the
  // two nearest wicks in this material alone, without extra scene lights.
  const lamps = [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)];
  mesh.material.onBeforeCompile = shader => {
    shader.uniforms.terraceLamps = { value: lamps };
    shader.fragmentShader = 'uniform highp vec4 terraceLamps[2];\n' + shader.fragmentShader.replace(
      '#include <lights_fragment_end>', `#include <lights_fragment_end>
      for (int i = 0; i < 2; i++) {
        vec3 delta = (viewMatrix * vec4(terraceLamps[i].xyz, 1.)).xyz + vViewPosition;
        float d2 = dot(delta, delta);
        float diffuse = max(0., dot(normal, delta) * inversesqrt(d2 + .002));
        reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1., .337, .064)
          * (terraceLamps[i].w * diffuse / (.065 + d2));
      }`,
    );
  };
  const delta = new THREE.Vector3();
  function lightVisitor(lights, strength) {
    let first = Infinity, second = Infinity;
    lamps[0].w = lamps[1].w = 0;
    for (const light of lights) {
      const d = delta.copy(light).distanceToSquared(group.position);
      if (d >= second) continue;
      if (d < first) {
        second = first;
        lamps[1].copy(lamps[0]);
        first = d;
        lamps[0].copy(light);
      } else {
        second = d;
        lamps[1].copy(light);
      }
    }
    lamps[0].w *= strength;
    lamps[1].w *= strength;
  }
  return lightVisitor;
}

// A small, untextured patch follows both shoes, including on diffuse-only
// devices without solar shadows. The lamp shader handles terrace contact at night.
function footShadow(THREE, group, joints) {
  const opacity = { value: 1 };
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { left: { value: joints[0] }, right: { value: joints[3] }, opacity },
    vertexShader: `varying vec2 ground;
      void main() {
        ground = vec2(position.x, -position.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `varying vec2 ground;
      uniform vec3 left, right;
      uniform float opacity;
      float contact(vec3 foot) {
        vec2 radius = vec2(.13, .23) + foot.y * .42;
        vec2 d = (ground - foot.xz - vec2(0., .04)) / radius;
        return (1. - smoothstep(.05, .2, foot.y)) * (1. - smoothstep(0., 1., dot(d, d)));
      }
      void main() {
        float shade = max(contact(left), contact(right));
        gl_FragColor = vec4(.055, .035, .025, opacity * (.6 * shade +
          .19 * (1. - smoothstep(.0, .47, length(ground)))));
      }`,
  });
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(1, 1.5), material);
  patch.name = 'Foot contact';
  patch.rotation.x = -Math.PI / 2;
  patch.position.y = .003;
  group.add(patch);
  return { opacity, dispose() { patch.geometry.dispose(); material.dispose(); } };
}

// Load the two independent rigs in sequence. They have separate textures,
// so no source models or cloned skeletons need to stay in a permanent cache.
export async function loadVisitor(THREE, GLTFLoader, tier, speed, terrace, clone) {
  const name = terrace ? 'woman' : 'man';
  const url = assetUrl(`/assets/models/patan-${name}.glb?v=2`);
  const data = await fetchBinary(url);
  const { scene: group, animations } = await new GLTFLoader().parseAsync(data, '');
  // Duplicate the rig in its bind pose, before attaching the foot shadow.
  // Both courtyard visitors share the geometry and textures.
  const copy = clone && clone(group);
  const actors = [animateVisitor(THREE, tier, speed, terrace, group, animations)];
  if (copy) {
    const body = copy.getObjectByName('char1');
    body.material = body.material.clone();
    copy.scale.setScalar(.94);
    actors.push(animateVisitor(THREE, tier, speed * .91, false, copy, animations, true));
  }
  return actors;
}

function animateVisitor(THREE, tier, speed, terrace, group, animations, shared = false) {
  const mesh = group.getObjectByName('char1');
  const clip = THREE.AnimationClip.findByName(animations, 'walk');
  const low = tier === 'low';
  if (low) {
    const original = mesh.material;
    mesh.material = downshiftMaterialForLowTier(THREE, original);
    original.normalMap?.dispose();
    original.dispose();
  }
  // The mesh is in centimetres under a scale node. A fixed bound encloses
  // the full animated stride and avoids skinning vertices for culling.
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 88, 0), 115);
  mesh.castShadow = !low && !shared;
  mesh.receiveShadow = !low;
  group.name = terrace ? 'Terrace visitor' : shared ? 'Square visitor' : 'Courtyard visitor';
  const mixer = new THREE.AnimationMixer(group);
  const action = mixer.clipAction(clip).play();
  const standing = mixer.clipAction(THREE.AnimationClip.findByName(animations, 'observe'))
    .setEffectiveWeight(0).play();
  const prayer = mixer.clipAction(THREE.AnimationClip.findByName(animations, 'namaste'))
    .setEffectiveWeight(0).play();
  const updateLamps = terrace ? lampLight(THREE, mesh, group) : undefined;
  const updateCloth = dressVisitor(THREE, mesh, terrace, shared);
  const bones = ['LeftFoot', 'LeftLeg', 'LeftUpLeg', 'RightFoot', 'RightLeg', 'RightUpLeg']
    .map(key => group.getObjectByName(key));
  const joints = bones.map(() => new THREE.Vector3());
  const shadow = footShadow(THREE, group, joints);
  function lightVisitor(lights, strength) {
    if (!updateLamps) return;
    shadow.opacity.value = 1 - strength;
    updateLamps(lights, strength);
  }
  const inverse = new THREE.Matrix4();
  const head = group.getObjectByName('Head');
  const chest = group.getObjectByName('Spine');
  const neck = group.getObjectByName('neck');
  const look = new THREE.Quaternion();
  const headBase = head.quaternion.clone(), neckBase = neck.quaternion.clone();
  const chestBase = chest.quaternion.clone();
  // Reuse a small set of sole vertices during the walk-to-stand blend.
  // Skinning interpolated leg rotations can otherwise push a heel into stone.
  const soles = [], vertex = new THREE.Vector3();
  const positions = mesh.geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    if (positions.getY(i) < .013) soles.push(i);
  }
  // The head joints have different bind orientations. Express temple
  // up and right in each head's own frame before applying a glance.
  const headFrame = head.getWorldQuaternion(new THREE.Quaternion()).invert();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(headFrame);
  const headPitch = new THREE.Vector3(1, 0, 0).applyQuaternion(headFrame);
  const pitch = new THREE.Vector3(1, 0, 0);
  const ground = terrace ? .084 : -.02;
  const path = terrace ? TERRACE : SQUARE;
  const curve = new THREE.CatmullRomCurve3(path
    .map(([x, z]) => new THREE.Vector3(shared ? -x * 1.18 : x, ground, shared ? z * 1.16 : z)), true);
  curve.arcLengthDivisions = 600;
  const length = curve.getLength();
  const behind = new THREE.Vector3(), ahead = new THREE.Vector3();
  const approach = new THREE.Vector3(), exit = new THREE.Vector3();
  const along = (offset, out) => curve.getPointAt((travelled + offset + length) % length / length, out);
  // Distance covered during a complete left/right cycle, measured from
  // the planted foot in each in-place walk animation.
  const stride = (terrace ? 1.354 : 1.472) * group.scale.x;
  let travelled = 0, elapsed = 0, pace = speed;
  let accumulated = 0, pendingDistance = 0, soleLift = 0;
  const correction = new THREE.Vector3();
  action.time = terrace ? .34 : .8;

  // Route distances are in metres. Stop clear of the steps, the column
  // and lamp bowls. A brief turn precedes each gesture.
  const stops = terrace ? [3.99, 10.52] : shared ? [2.54, 18.1, 34.3, 50] : [1.74, 13, 25.7, 38.4];
  let stopIndex = 0, remaining = stops[0], pause = 0, duration = 0;
  let pray = terrace || shared;
  const ease = THREE.MathUtils.smootherstep;
  function update(dt, camera) {
    if (!group.visible) return;
    accumulated += dt;
    const far = camera && camera.distanceToSquared(group.position) > 18 ** 2;
    elapsed += dt;
    // Measure the bend ahead in metres so turning speed is independent of FPS.
    along(0, group.position);
    approach.subVectors(group.position, along(-.3, behind)).normalize();
    exit.subVectors(along(.46, ahead), group.position).normalize();
    const bend = 1 - approach.dot(exit);
    const rhythm = 1 + .053 * Math.sin(.87 * elapsed) + .03 * Math.sin(1.45 * elapsed);
    const desired = speed * rhythm * (terrace ? .94 : 1.07) * (1 - Math.min(.25, bend * .96));
    // Brake over the last step. Zero distance freezes the walk clock,
    // while the two standing poses remain free to blend and breathe.
    let distance = 0;
    if (!duration) {
      pace += (desired - pace) * (1 - Math.exp(-dt * 4));
      pace = Math.min(pace, Math.sqrt(1.45 * remaining));
      distance = Math.min(remaining, dt * pace);
      remaining -= distance;
      if (remaining < .0001) {
        pace = 0;
        duration = (pray ? 5.8 : 4.4) + Math.random() * 1.7;
      }
    } else {
      pause += dt;
      if (pause >= duration) {
        const previous = stops[stopIndex];
        stopIndex = (stopIndex + 1) % stops.length;
        remaining = stops[stopIndex] - previous + (stopIndex === 0 ? length : 0);
        pray = !pray;
        pause = duration = 0;
      }
    }
    const leaving = duration ? duration - pause : Infinity;
    const settled = Math.max(1 - ease(remaining, 0, .39), 1 - ease(pace, 0, .62));
    const raise = pray ? ease(pause, .52, 1.62) * ease(leaving, .68, 1.7) : 0;
    const bow = pray ? ease(pause, 1.65, 2.65) * ease(leaving, 1.7, 2.5) : 0;
    const turn = ease(pause + .62 - Math.min(.62, remaining), 0, 1.32) * ease(leaving, 0, 1.1);
    travelled = (travelled + distance) % length;
    along(0, group.position);
    along(-.22, behind);
    along(.22, ahead);
    const yaw = Math.atan2(ahead.x - behind.x, ahead.z - behind.z);
    const bearing = Math.atan2(-group.position.x, -group.position.z) - yaw;
    group.rotation.y = yaw + turn * Math.atan2(Math.sin(bearing), Math.cos(bearing));
    group.userData.activity = raise > .5 ? 'prayer' : settled > .98 ? 'observe' : 'walk';
    pendingDistance += distance;
    // Only reduce the skeletal sampling rate. The path stays smooth.
    if (far && accumulated < 1 / 24) {
      group.position.y += soleLift;
      group.position.add(correction);
      return;
    }
    // Three skips unchanged tracks when a pose is held. Restore each
    // unmodified orientation before mixing so a nod cannot accumulate.
    head.quaternion.copy(headBase);
    neck.quaternion.copy(neckBase);
    chest.quaternion.copy(chestBase);
    action.setEffectiveWeight(1 - settled);
    standing.setEffectiveWeight(settled * (1 - raise));
    prayer.setEffectiveWeight(settled * raise);
    mixer.update(pendingDistance * clip.duration / stride);
    updateCloth(accumulated, elapsed, action.time * 2 * Math.PI / clip.duration,
      1 - settled, group.rotation.y, raise, bow);
    pendingDistance = 0;
    headBase.copy(head.quaternion);
    neckBase.copy(neck.quaternion);
    chestBase.copy(chest.quaternion);
    const glance = Math.max(0, Math.sin(elapsed * .72)) ** 2;
    const towardsTemple = Math.sin(yaw) * group.position.z - Math.cos(yaw) * group.position.x;
    const scan = settled * (1 - raise);
    const gaze = .37 * glance * Math.tanh(towardsTemple) * (1 - settled)
      + scan * .47 * Math.sin(pause * 1.43);
    head.quaternion.multiply(look.setFromAxisAngle(up, gaze));
    const tilt = .29 * bow - scan * (.18 + .13 * Math.sin(.94 * pause));
    head.quaternion.multiply(look.setFromAxisAngle(headPitch, tilt));
    neck.quaternion.multiply(look.setFromAxisAngle(pitch, tilt * .45));
    chest.quaternion.multiply(look.setFromAxisAngle(pitch,
      .16 * bow + settled * .012 * Math.sin(elapsed * 2.08)));
    group.updateMatrixWorld(true);
    soleLift = 0;
    if (settled > 0 && settled < 1) {
      let height = ground;
      for (const index of soles) {
        mesh.getVertexPosition(index, vertex).applyMatrix4(mesh.matrixWorld);
        height = Math.min(height, vertex.y);
      }
      soleLift = ground - height;
      group.position.y += soleLift;
    }
    inverse.copy(group.matrixWorld).invert();
    for (let i = 0; i < bones.length; i++) {
      const joint = joints[i].setFromMatrixPosition(bones[i].matrixWorld).applyMatrix4(inverse);
      if (i % 3 === 0) joint.y = Math.max(.052, joint.y - (terrace ? .096 : .112));
    }

    // On tight corners keep the planted shoe on the arc instead of sliding
    // it along the tangent. Blend support during heel strike and toe-off.
    const left = THREE.MathUtils.smoothstep(joints[3].y - joints[0].y, -.04, .04);
    const z = THREE.MathUtils.lerp(joints[3].z, joints[0].z, left);
    along(z, ahead).sub(group.position);
    ahead.y = 0;
    ahead.x -= Math.sin(yaw) * z;
    ahead.z -= Math.cos(yaw) * z;
    correction.lerp(ahead.multiplyScalar(1 - settled), 1 - Math.exp(-accumulated * 13));
    accumulated = 0;
    group.position.add(correction);
  }

  function dispose() {
    mixer.stopAllAction();
    mixer.uncacheRoot(group);
    shadow.dispose();
    mesh.skeleton.dispose();
    if (!shared) {
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.normalMap?.dispose();
    }
    mesh.customDepthMaterial?.dispose();
    mesh.material.dispose();
  }
  update(0);
  return { group, joints, update, lightVisitor, dispose };
}

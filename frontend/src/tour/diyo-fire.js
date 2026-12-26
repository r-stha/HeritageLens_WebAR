import { attachDiyoLight } from './diyo-light';
import { smokeVertex, smokeFragment } from './diyo-smoke';

// The lamp batches share one set of motion values per wick. All lengths are in
// tour metres, so the same flame is visible from the stairs and in wet paving.
const vertex = /* glsl */ `
  attribute vec4 motion;
  varying vec4 vMotion;
  varying vec3 vLocal, vEye;
  void main() {
    vMotion = motion;
    vLocal = position;
    mat4 lamp = modelMatrix * instanceMatrix;
    vec3 eye = cameraPosition - lamp[3].xyz;
    vEye = eye * mat3(lamp) / dot(lamp[0].xyz, lamp[0].xyz);
    gl_Position = projectionMatrix * viewMatrix * lamp * vec4(position, 1.);
  }
`;

// Integrate light along the camera ray through a bent, narrowing column.
// The cooler sheath at the wick gives way to incandescent soot above it.
const fire = /* glsl */ `
  varying vec4 vMotion;
  varying vec3 vLocal, vEye;
  uniform float strength, time;

  void main() {
    vec3 ray = normalize(vLocal - vEye);
    const vec3 halfBox = vec3(.105, .15, .105);
    vec3 entry = vLocal - vec3(0., .21, 0.);
    vec3 exitDist = (halfBox - sign(ray) * entry) / max(abs(ray), vec3(.00001));
    // The distant lamps cover only a few pixels. Reserve extra samples
    // for close-ups, where individual slices would be visible.
    int count = dot(vEye, vEye) < 4. ? STEPS : 12;
    float stride = max(0., min(exitDist.x, min(exitDist.y, exitDist.z))) / float(count);
    vec3 p = vLocal + ray * (.5 * stride);
    float light = 0.;
    float blue = 0.;
    float outer = 0.;
    float phase = time * 10. + vMotion.x * 21. + vMotion.z * 35.;
    for (int i = 0; i < STEPS; ++i) {
      if (i >= count) break;
      float h = clamp((p.y - .061) / vMotion.z, 0., 1.);
      // Disturbances travel up from a stationary wick. Only the tip
      // follows the full gust. The short ripple breaks radial symmetry.
      float wave = sin(phase - h * 8.2);
      vec2 curl = vec2(wave, cos(phase * .73 - h * 7.));
      vec2 centre = h * h * vMotion.xy + curl * (.011 * h * (1.3 - h));
      float shape = sqrt(h) * (1. - h) * (1.24 - .87 * h);
      float width = .105 * shape * (1. + .055 * wave + .035 * sin(h * 19. - phase * 1.7));
      vec2 q = (p.xz - centre) * vec2(1., 1.09);
      // Filter thin regions along the ray to avoid isolated samples at grazing angles.
      float footprint = stride * (.62 + .16 * abs(ray.y)) + .0005;
      float r = length(q) / sqrt(width * width + footprint * footprint);
      float shell = 1. - smoothstep(.67, 1.07, r);
      float base = smoothstep(.0, .060, h) * smoothstep(0., footprint * 1.45, width);
      float hot = smoothstep(.135, .37, h + .104 * r);
      float hollow = smoothstep(.115, .38, h + .18 * r);
      light += shell * base * hot * hollow * (1. - .54 * h);
      outer += (1. - smoothstep(.76, 1.34, r)) * base * hot;
      blue += (1. - smoothstep(.0, .32, abs(r - .79))) * base * (1. - hot);
      p += ray * stride;
    }
    float path = stride * 15. * vMotion.w;
    vec3 energy = path * (light * vec3(10., 3.55, .92)
      + outer * vec3(2.4, .105, .008) + blue * vec3(.26, .82, 2.6));
    float opacity = 1. - exp(-path * (light * 9. + outer * 2. + blue * 2.5));
    // Unpremultiply for Three's normal blending. Keep the white core
    // independent of the exposure preset, including in the mirror pass.
    vec3 rgb = (1. - exp(-energy)) / max(opacity, .001);
    gl_FragColor = vec4(rgb, opacity * strength);
    #include <colorspace_fragment>
  }
`;

// Oil and a charred cotton wick share a lathed profile. Reflect the flame
// along the view direction on the oil rather than painting a fixed highlight.
const oil = /* glsl */ `
  varying vec4 vMotion;
  varying vec3 vLocal, vEye;
  uniform float strength;
  void main() {
    float radius = length(vLocal.xz);
    float power = strength * vMotion.w;
    vec3 color;
    if (radius < .0095) {
      float ember = smoothstep(.061, .080, vLocal.y);
      color = vec3(.011, .005, .003) + power * ember * vec3(1., .085, .008);
    } else {
      vec3 view = normalize(vEye - vLocal);
      vec3 flame = normalize(vec3(.12 * vMotion.x, .102, .12 * vMotion.y) - vLocal);
      vec3 halfDir = normalize(flame + view);
      float sheen = exp(-dot(halfDir.xz, halfDir.xz) * 20.);
      float glint = pow(max(0., dot(normalize(vLocal.xz), view.xz)), 42.);
      float rim = smoothstep(.097, .111, radius);
      color = vec3(.028, .009, .002) + power * vec3(1., .32, .035)
            * (.10 * exp(-17. * radius) + .85 * sheen + .045 * rim + .18 * glint);
    }
    gl_FragColor = vec4(color, 1.);
    #include <colorspace_fragment>
  }
`;

const haloVertex = /* glsl */ `
  attribute vec4 motion;
  varying float power;
  varying vec2 offset;
  void main() {
    vec3 centre = vec3(.14 * motion.x, .061 + motion.z * .37, .14 * motion.y);
    vec4 eye = modelViewMatrix * instanceMatrix * vec4(centre, 1.);
    offset = uv * 2. - 1.;
    power = motion.w * mix(.58, 1., smoothstep(.4, 2.2, -eye.z));
    float scale = length(instanceMatrix[0].xyz);
    eye.xy += position.xy * scale;
    // Place the optical glow just in front of its own rim, keeping its
    // projected size and position. Stone between the eye and lamp still occludes it.
    eye.xyz *= 1. - min(.45, .14 * scale / max(.01, -eye.z));
    gl_Position = projectionMatrix * eye;
  }
`;
const halo = /* glsl */ `
  varying float power;
  varying vec2 offset;
  uniform float strength;
  void main() {
    float r2 = dot(offset, offset);
    float glow = .34 * exp(-16. * r2) + .14 * exp(-4.6 * r2);
    glow *= 1. - smoothstep(.62, 1., r2);
    gl_FragColor = vec4(1., .215, .021, glow * strength * power);
    #include <colorspace_fragment>
  }
`;

// Only the contact shadow is flat. Light falls on the actual surfaces.
const contactShadow = /* glsl */ `
  varying vec3 vLocal;
  void main() {
    float contact = .85 * (1. - smoothstep(.068, .123, length(vLocal.xz)));
    gl_FragColor = vec4(0., 0., 0., contact);
  }
`;

export function createDiyoFire(THREE, group, temple, spots, bowlGeo, lowTier, track) {
  const uniforms = { time: { value: 0 }, strength: { value: 0 } };
  const { lights, updateCasters } = track(attachDiyoLight(THREE, temple, spots, uniforms.strength));
  const motion = new THREE.InstancedBufferAttribute(new Float32Array(spots.length * 4), 4);
  motion.setUsage(THREE.DynamicDrawUsage);
  bowlGeo.setAttribute('motion', motion);
  const transform = new THREE.Matrix4();
  function batch(name, geometry, fragmentShader, options = {}) {
    track(geometry).setAttribute('motion', motion);
    const material = track(new THREE.ShaderMaterial({
      uniforms, vertexShader: vertex, fragmentShader, ...options,
    }));
    const mesh = track(new THREE.InstancedMesh(geometry, material, spots.length));
    mesh.name = name;
    spots.forEach(({ pos, scale }, i) => {
      mesh.setMatrixAt(i, transform.makeScale(scale, scale, scale).setPosition(pos));
    });
    group.add(mesh);
    return mesh;
  }

  const profile = [[.111, .045], [.098, .043], [.0095, .043], [.007, .045],
    [.006, .076], [.004, .081], [0, .082]];
  batch('Diyo oil and wick', new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)), lowTier ? 16 : 32,
  ), oil);

  const ground = new THREE.PlaneGeometry(.25, .25).rotateX(-Math.PI / 2);
  batch('Diyo contact shadow', ground, contactShadow, {
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
  }).renderOrder = 6;

  const ribbon = new THREE.PlaneGeometry(1, 1, 1, lowTier ? 14 : 28);
  const drift = new THREE.InstancedBufferAttribute(new Float32Array(spots.length * 2), 2);
  spots.forEach(({ phase, pos }, i) => drift.setXY(i, phase, pos.z * .23 - pos.x * .68));
  ribbon.setAttribute('drift', drift);
  const smoke = batch('Diyo smoke', ribbon, smokeFragment, {
    vertexShader: smokeVertex, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, forceSinglePass: true,
  });
  smoke.renderOrder = 7;

  const flames = batch('Diyo flames', new THREE.BoxGeometry(.21, .30, .21).translate(0, .21, 0), fire, {
    defines: { STEPS: lowTier ? 18 : 28 }, transparent: true, depthWrite: false,
  });
  const halos = batch('Diyo glow', new THREE.PlaneGeometry(.82, .82), halo, {
    vertexShader: haloVertex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  flames.renderOrder = 8;
  halos.renderOrder = 9;
  smoke.visible = flames.visible = halos.visible = false;

  return (t, strength, life, guide) => {
    const lit = strength > .015;
    smoke.visible = flames.visible = halos.visible = lit;
    uniforms.strength.value = lit ? strength : 0;
    if (!lit) {
      life?.people[0]?.lightVisitor?.([], 0);
      return 0;
    }
    updateCasters(life, guide);
    // Bound the shader clock on long tours, including mediump phones.
    uniforms.time.value = t % (20 * Math.PI);
    let mean = 0;
    for (let i = 0; i < spots.length; i++) {
      const { phase, speed, pos, scale } = spots[i];
      const beat = t * speed + phase;
      const gust = Math.sin(2.7 * t + drift.getY(i));
      const flicker = .55 * Math.sin(beat) + .28 * Math.sin(beat * 1.73) + .17 * Math.sin(beat * 3.12);
      const flutter = Math.sin(beat * 4.61 + Math.sin(beat * .81));
      const power = 1 + .17 * flicker + .031 * flutter - .055 * Math.abs(gust);
      const height = .222 + .016 * Math.cos(phase) + .031 * flicker - .016 * gust * gust;
      const leanX = .034 * gust + .017 * Math.sin(beat * .83);
      const leanZ = .022 * Math.sin(beat * .64) + .011 * Math.sin(beat * 1.3);
      motion.setXYZW(i, leanX, leanZ, height, power);
      // Follow the luminous centre. A growing flame is both hotter and larger.
      lights[i].set(pos.x + scale * leanX * .36, pos.y + scale * (.061 + height * .42),
        pos.z + scale * leanZ * .36, .48 * scale * power * power);
      mean += power;
    }
    life?.people[0]?.lightVisitor?.(lights, strength);
    motion.needsUpdate = true;
    return mean / spots.length;
  };
}

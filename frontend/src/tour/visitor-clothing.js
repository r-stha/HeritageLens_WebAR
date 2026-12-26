import { visitorFace } from './visitor-face';

// The fitted garments share the original skinned mesh. UVs in [0,1] use
// the scan. Each new panel occupies a separate unit interval starting at 2.
const fabric = /* glsl */ `
  vec3 cloth(vec2 uv, vec3 base, vec3 bind) {
    float value = dot(base, vec3(.28,.57,.15));
    vec3 black = vec3(.023,.019,.026);
    vec3 red = vec3(.56,.014,.023);
    #ifdef COURTYARD_GUEST
      vec3 cream = vec3(.56,.49,.39);
    #else
      vec3 cream = vec3(.86,.76,.58);
    #endif
    vec3 gold = vec3(.89,.46,.073);
    if (uv.x < 1.5) {
      #ifdef HAKU_PATASI
        if (bind.y < .48) return vec3(.092,.061,.052) * (.32 + value);
        // Keep the printed fabric off the fingers, including dark creases.
        if (bind.y < 1.326 && (bind.y > .86 || abs(bind.x) < .30 ||
            (bind.y > .826 && base.g > 2.5 * base.b))) {
          vec2 p = vec2(bind.x + .68*bind.z, bind.y) * 56.;
          float dotPrint = 1. - smoothstep(.06,.119,length(fract(p) - .5));
          return (black * 1.65 + vec3(dotPrint * .34)) * (.45 + value);
        }
      #else
        if (bind.y < .73 && bind.y > .115) return cream * (.56 + 3. * value);
        if (bind.y < 1.474 && bind.y > .79 && abs(bind.x) < .355 && (bind.y < 1.39 || abs(bind.x) > .09 || base.r < base.b * 1.3)) {
          float edge = abs(bind.x - .006);
          #ifdef COURTYARD_GUEST
            vec3 vest = vec3(.185,.021,.028);
          #else
            vec3 vest = vec3(.028,.052,.081);
          #endif
          if (edge > .169 + .042 * (1. - smoothstep(1.23, 1.45, bind.y)) ||
              (bind.y > 1.16 && edge < (bind.y-1.16)*.48)) vest = cream;
          else if (edge < .008) vest *= .33;
          return vest * (.59 + 2.8*value);
        }
      #endif
      return eyelids(bind, base);
    }
    float tag = floor(uv.x) - 2.;
    vec2 p = vec2(fract(uv.x)/.95,uv.y);
    float grain = .945 + .035 * sin(p.y*620.) + .02 * cos(p.x*430.);
    vec3 c = black;
    if (tag < .5) {
      float border = min(p.y,abs(p.x-.466)*3.9);
      if (border < .128) c = red * (.76 + .22 * sin(border*42.));
      if (abs(border-.112)<.004 || abs(border-.016)<.004) c = gold;
      if (abs(border-.144)<.006) c = red;
    } else if (tag < 1.5) {
      c = cream * 1.11;
      if (p.y < .055 || p.y > .95) c *= .7;
    } else if (tag < 2.5) {
      float border = min(p.x,1.-p.x);
      c = red * .76;
      if (border < .095) c = black;
      if (abs(border-.116)<.016 || abs(border-.044)<.01) c = gold;
      if (border>.16 && abs(fract(p.y*14.)-.5)+abs(fract(p.x*5.)-.5)<.16) c = cream;
    } else if (tag < 3.5 || tag == 7.) {
      c = cream;
      if (p.y < .024) c *= .67;
    } else if (tag < 4.5) {
      c = gold;
    } else if (tag < 5.5) {
      vec2 tile = abs(fract(p*vec2(12.,2.))-.5);
      float d = tile.x + tile.y;
      c = d<.14 ? red : d<.28 ? black : d<.36 ? cream : d<.5 ? red : d<.62 ? gold : black;
      if (p.y < .064 || p.y > .95) c = red;
      #ifdef COURTYARD_GUEST
        c = mix(black, vec3(.105,.137,.15), d);
      #endif
    } else c = red;
    return c * grain;
  }
`;

// Deform in the bind pose so folds follow the skeleton through the bow.
// Reuse this displacement in the sun shadow pass.
const drape = /* glsl */ `
  uniform vec4 strideCloth; // delayed swing, double-step, turn, walking weight
  uniform vec4 poseCloth;   // breath, raised hands, bow, arm momentum
  vec3 draped(vec3 p, vec2 panel) {
    if (panel.x < 2.) {
      #ifdef HAKU_PATASI
        // The blouse sleeves are part of the scan. Feather both ends of
        // the forearm so the gathered fabric cannot move the wrist or torso.
        if (abs(p.x) > .20 && p.y > .86 && p.y < 1.17) {
          float loose = smoothstep(.20, .265, abs(p.x)) * smoothstep(.86, .96, p.y)
            * (1. - smoothstep(1.03, 1.17, p.y));
          float fold = sin(82. * p.y + 1.7 * poseCloth.y + strideCloth.x);
          p.y += loose * (.006 * poseCloth.y + .002 * fold);
          p.z += loose * (.004 * sign(p.x) * strideCloth.x + .003 * fold + .004 * poseCloth.w);
        }
      #endif
      return p;
    }
    float tag = floor(panel.x) - 2.;
    float u = fract(panel.x) / .95;
    float v = panel.y;
    float freeEdge = (1. - v) * (1. - v);
    float swing = strideCloth.x;
    float turn = strideCloth.z;
    if (tag == 0. || tag == 3.) {
      // The two sides follow opposite legs. Delay is greatest at the hem.
      float size = tag == 0. ? 1. : .54;
      float side = clamp(p.x * 4., -1., 1.);
      float wave = sin(25.13274 * u + 3. * v + 2. * swing);
      float fold = wave * (.0016 + .005 * strideCloth.w + .001 * poseCloth.x);
      float weight = size * freeEdge;
      p.xz += weight * (vec2(.015 * swing - .011 * turn,
        .022 * side * swing - .013 * strideCloth.w + .008 * poseCloth.z)
        + 4. * p.xz * fold + vec2(-p.z, p.x) * (.14 * turn));
      p.y += weight * (.006 * strideCloth.y + fold);
    } else if (tag == 2.) {
      // Pin the shawl underneath the belt and across the shoulder.
      float loose = 4. * v * (1. - smoothstep(.46, .94, v)) * (1. - v);
      float pull = .003 * poseCloth.x + .006 * poseCloth.z + .004 * poseCloth.y;
      p.z += sign(p.z) * loose * (.004 + pull + .003 * sin(15. * u - 2. * v + swing));
      p.x += loose * (.004 * swing - .003 * turn);
    } else if (tag == 7.) {
      // Compress the gathered sleeve towards the elbow, leaving both ends fixed.
      float loose = 4. * v * (1. - v);
      float bend = poseCloth.y + .4 * poseCloth.w;
      float fold = sin(34. * v + 1.6 * bend + .75 * swing);
      p.y += loose * (.009 * bend + .003 * swing * sign(p.x));
      p.z += loose * (.005 * fold * (.35 + bend) + .006 * poseCloth.w
        + .004 * swing * sign(p.x) + .002 * poseCloth.x);
    }
    return p;
  }
`;

export function dressVisitor(THREE, mesh, terrace, shared) {
  const { material } = mesh;
  const strideCloth = { value: new THREE.Vector4(0, 0, 0, 0) };
  const poseCloth = { value: new THREE.Vector4(0, 0, 0, 0) };
  const blink = { value: 0 };

  function deform(shader) {
    shader.uniforms.strideCloth = strideCloth;
    shader.uniforms.poseCloth = poseCloth;
    shader.vertexShader = (terrace ? '#define HAKU_PATASI\n' : '') + drape + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n transformed = draped(transformed, uv);');
  }
  if (mesh.castShadow) {
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = deform;
    mesh.customDepthMaterial = depth;
  }
  const compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => terrace ? 'visitor-wrap' : shared ? 'visitor-guest' : 'visitor-daura';
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    deform(shader);
    shader.uniforms.blink = blink;
    shader.vertexShader = 'varying vec3 garmentPosition;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n garmentPosition = position;');
    shader.fragmentShader = (terrace ? '#define HAKU_PATASI\n' : shared ? '#define COURTYARD_GUEST\n' : '') +
      'varying vec3 garmentPosition;\n' + visitorFace + fabric + shader.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
          diffuseColor.rgb = cloth(vMapUv, diffuseColor.rgb, garmentPosition);`)
        .replace('#include <normal_fragment_maps>', `if (vMapUv.x < 1.5) {
          #include <normal_fragment_maps>
        }`);
  };

  // Smooth in seconds, including when distant rigs update less often.
  // Each visitor has independent state, even when sharing a mesh and textures.
  let previousYaw, laggedRaise = 0, nextBlink = 1 + Math.random() * 3;
  const ease = THREE.MathUtils.smootherstep;
  return function updateCloth(dt, elapsed, phase, walking, yaw, raise, bow) {
    const delta = yaw - (previousYaw ?? yaw);
    previousYaw = yaw;
    const turn = Math.tanh(Math.atan2(Math.sin(delta), Math.cos(delta)) / Math.max(.001, dt * 2));
    const follow = 1 - Math.exp(-dt * 8);
    const stride = strideCloth.value;
    stride.x += (Math.sin(phase) * walking - stride.x) * follow;
    stride.y += (Math.sin(2 * phase) * walking - stride.y) * follow;
    stride.z += (turn - stride.z) * follow;
    stride.w += (walking - stride.w) * follow;
    laggedRaise += (raise - laggedRaise) * follow;
    const pose = poseCloth.value;
    pose.set(Math.sin(elapsed * 2.08), laggedRaise, pose.z + (bow - pose.z) * follow,
      (raise - laggedRaise) * 4);

    const t = elapsed - nextBlink;
    const close = ease(t, 0, .076) * (1 - ease(t, .101, .238));
    blink.value = Math.max(close, ease(bow, .06, .65));
    if (t > .238) nextBlink = elapsed + 2.6 + Math.random() * 3.7;
  };
}

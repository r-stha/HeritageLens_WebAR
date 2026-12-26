import { assetUrl } from './assetUrl'

// Scanned brick with matched OpenGL normals and roughness. Keep the cheap
// diffuse-only path for devices that cannot afford the wet surface shader.
export function createGroundMaterial(THREE, {
  tileSize = 1.87, radius, size, fog = true, lowTier = false, reflections = false,
} = {}) {
  const repeat = (size ?? (radius ? radius * 2 : 520)) / tileSize;
  const loader = new THREE.TextureLoader();
  function texture(channel) {
    const map = loader.load(assetUrl(`/assets/textures/brick-${channel}.webp`));
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(repeat, repeat);
    map.anisotropy = lowTier ? 2 : 8;
    return map;
  }

  const map = texture('color');
  map.colorSpace = THREE.SRGBColorSpace;
  if (lowTier) return new THREE.MeshLambertMaterial({ map, fog });

  const wetUniforms = {
    uWetness: { value: 0.0 },
    uTime: { value: 0.0 },
    uRainStrength: { value: 0.0 },
    uReflection: { value: null },
    uMirrorVP: { value: new THREE.Matrix4() },
  };
  const mat = new THREE.MeshStandardMaterial({
    map,
    normalMap: texture('normal'),
    normalScale: new THREE.Vector2(0.78, 0.78),
    roughnessMap: texture('roughness'),
    roughness: 1,
    fog,
  });
  if (reflections) mat.defines.PLANAR_REFLECTION = 1;
  mat.userData.wetUniforms = wetUniforms;
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, wetUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorldGround;
        varying vec2 vPaving;`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vWorldGround = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vPaving = position.xy;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorldGround;
        varying vec2 vPaving;
        uniform float uWetness;
        uniform float uTime;
        uniform float uRainStrength;
        #ifdef PLANAR_REFLECTION
          uniform mat4 uMirrorVP;
          uniform sampler2D uReflection;
        #endif
        float hlHash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float hlNoise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hlHash21(i), hlHash21(i + vec2(1.0, 0.0)), f.x),
            mix(hlHash21(i + vec2(0.0, 1.0)), hlHash21(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        float hlPuddleMask(vec2 wp) {
          float n = hlNoise2(wp * 0.17) * 0.65 + hlNoise2(wp * 0.43 + 7.1) * 0.35;
          return smoothstep(0.39, 0.66, n);
        }
        vec2 hlRippleSlope(vec2 wp, float t) {
          vec2 acc = vec2(0.0);
          for (int k = 0; k < 2; k++) {
            vec2 g = wp * (1.8 + float(k) * 1.1) + float(k) * 13.7;
            vec2 id = floor(g);
            vec2 uv = fract(g) - 0.5;
            float seed = hlHash21(id + float(k) * 31.0);
            float phase = fract(t * (1.25 + seed * 0.5) + seed);
            vec2 center = (vec2(hlHash21(id + 3.1), hlHash21(id + 8.7)) - 0.5) * 0.65;
            vec2 d = uv - center;
            float r = length(d) + 1e-4;
            float ring = sin((r - phase * 0.48) * 34.0) * exp(-abs(r - phase * 0.48) * 16.0);
            float env = (1.0 - phase) * smoothstep(0.0, 0.12, phase);
            acc += (d / r) * ring * env;
          }
          return acc;
        }`,
      )
      .replace('#include <map_fragment>', `#include <map_fragment>
        float wet = clamp(uWetness, 0.0, 1.0);
        float pool = wet * hlPuddleMask(vPaving);
        float wear = hlNoise2(vPaving * 0.37) + 0.4 * hlNoise2(vPaving * 1.7);
        diffuseColor.rgb *= mix(vec3(.76,.72,.70), vec3(1.46,1.38,1.29), wear);
        diffuseColor.rgb *= 1.0 - 0.38 * wet - 0.22 * pool;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, mix(0.39, 0.14, pool), wet);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 ripple = vec2(0.);
        if (pool > 0.01) {
          ripple = hlRippleSlope(vPaving, uTime) * (0.12 * pool * uRainStrength);
          normal = normalize(mix(normal, nonPerturbedNormal, pool * 0.91)
                   + tbn * vec3(ripple, 0.0));
        }`)
      .replace('#include <opaque_fragment>', `
        #ifdef PLANAR_REFLECTION
          if (wet > .02) {
            vec4 projected = uMirrorVP * vec4(vWorldGround, 1.);
            vec2 uv = projected.xy / projected.w * .5 + .5;
            uv += (normal.xy - nonPerturbedNormal.xy) * .048;
            float edge = min(min(uv.x, uv.y), min(1.-uv.x, 1.-uv.y));
            float fresnel = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 4.);
            float weight = (.08 * wet + .87 * pool) * (.22 + .75 * fresnel);
            vec4 reflection = texture2D(uReflection, uv);
            outgoingLight = mix(outgoingLight, reflection.rgb,
              weight * reflection.a * smoothstep(.0, .035, edge));
          }
        #endif
        #include <opaque_fragment>`);
  };
  return mat;
}

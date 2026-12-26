import { assetUrl } from '@/utils/assetUrl';
import { fetchBinary } from '@/utils/fetchGz';

const TILE = 128;
const COLUMNS = 16;
const WIDTH = COLUMNS * TILE;

// The masonry and statues are static. Interpolate visibility from eight
// emitter positions per wick instead of redrawing the temple for each lamp.
// See scripts/bake-diyo-shadows.py for the matching radial depth encoding.
export const shadowShader = /* glsl */ `
  uniform highp sampler2D diyoDepth;
  uniform highp vec4 diyoAnchors[DIYO_COUNT];
  uniform highp vec2 diyoTexel;

  float diyoSample(vec3 ray, vec2 tile, float slope) {
    float distanceToSurface = length(ray);
    vec2 oct = ray.xz / max(.0001, dot(abs(ray), vec3(1.)));
    if (ray.y > 0.) {
      oct = (1. - abs(oct.yx)) * (step(vec2(0.), oct) * 2. - 1.);
    }
    // Compare four depths before filtering. Interpolating the distances
    // themselves would leak light across the silhouette of a tread.
    highp vec2 pixel = clamp(63.5 + 64. * oct, 0., 127.);
    highp vec2 uv = (tile * 128. + floor(pixel) + .5) * diyoTexel;
    vec4 depth = texture2D(diyoDepth, uv);
    vec4 blockers = depth * depth * 1.69;
    float bias = .003 + distanceToSurface * (.012 + .060 * slope);
    vec4 lit = smoothstep(vec4(-2.3 * bias), vec4(-.55 * bias), blockers - distanceToSurface);
    vec2 f = fract(pixel);
    return mix(mix(lit.x, lit.y, f.x), mix(lit.z, lit.w, f.x), f.y);
  }

  float diyoVisibility(highp vec4 anchor, highp vec3 light, highp vec3 surface, float facing) {
    // Two consecutive units per slot leave room to also store the bowl scale.
    float index = floor(abs(anchor.w) * .5);
    float scale = abs(anchor.w) - 2. * index;
    highp vec3 wick = anchor.xyz;
    vec3 ray = surface - light;

    // Test the actual moving light against the lip of its own oil bowl.
    // The emitter's finite width softens the shadow beyond the saucer.
    float drop = light.y - wick.y - .055 * scale;
    float t = drop / max(.0001, -ray.y);
    float rim = length(light.xz - wick.xz + ray.xz * min(t, 1.)) / scale;
    float bowl = mix(1., smoothstep(.094, .17, rim), 1. - smoothstep(.87, 1., t));
    if (anchor.w < 0. || bowl < .001) return bowl;

    vec2 tile = vec2(mod(index, 2.) * 8., floor(index * .5));
    highp vec3 centre = wick + vec3(0., .15 * scale, 0.);
    vec3 spread = vec3(.019, .032, .016) * scale;
    vec3 blend = clamp(.5 + .5 * (light - centre) / spread, .04, .96);
    float visible = 0.;
    for (int corner = 0; corner < 8; ++corner) {
      vec3 bits = mod(floor(float(corner) / vec3(1., 2., 4.)), 2.);
      vec3 weight = mix(1. - blend, blend, bits);
      highp vec3 origin = centre + (bits * 2. - 1.) * spread;
      visible += weight.x * weight.y * weight.z
        * diyoSample(surface - origin, tile + vec2(float(corner), 0.), 1. - facing);
    }
    return bowl * visible;
  }
`;

// Pack the 2x2 comparison footprint into a single fetch per probe. Clamp
// at tile boundaries so a sample cannot see its neighbouring lamp.
function packDepths(pixels) {
  const packed = new Uint8Array(pixels.length * 4);
  for (let i = 0; i < pixels.length; i++) {
    const right = i % TILE === TILE - 1 ? 0 : 1;
    const below = Math.floor(i / WIDTH) % TILE === TILE - 1 ? 0 : WIDTH;
    packed[4 * i] = pixels[i];
    packed[4 * i + 1] = pixels[i + right];
    packed[4 * i + 2] = pixels[i + below];
    packed[4 * i + 3] = pixels[i + below + right];
  }
  return packed;
}

export function createDiyoShadows(THREE, spots) {
  // Until the optional depth texture arrives only the analytic bowl casts.
  const anchors = spots.map(({ pos, scale }) => new THREE.Vector4(pos.x, pos.y, pos.z, -scale));
  const depth = { value: null };
  const texel = { value: new THREE.Vector2() };
  let disposed = false;
  async function load() {
    const bytes = await fetchBinary(assetUrl('assets/models/krishna-diyo.bin'));
    if (disposed || bytes.byteLength < 16) return;
    const [magic, count, size, columns] = new Uint32Array(bytes, 0, 4);
    if (magic !== 0x314f5944 || !count || size !== TILE || columns !== COLUMNS) return;
    const height = Math.ceil(count * 8 / columns) * size;
    if (bytes.byteLength !== 16 + count * 16 + WIDTH * height) return;
    const positions = new Float32Array(bytes, 16, count * 4);
    const pixels = new Uint8Array(bytes, 16 + positions.byteLength);
    const texture = new THREE.DataTexture(packDepths(pixels), WIDTH, height, THREE.RGBAFormat);
    texel.value.set(1 / WIDTH, 1 / height);
    texture.minFilter = texture.magFilter = THREE.NearestFilter;
    texture.needsUpdate = true;
    depth.value = texture;
    // Match by position, never by traversal order. Other models or moved
    // candles must not inherit the wrong lion or stair silhouettes.
    for (const anchor of anchors) {
      for (let i = 0; i < positions.length; i += 4) {
        if (Math.abs(positions[i] - anchor.x) < .001 &&
            Math.abs(positions[i + 1] - anchor.y) < .001 &&
            Math.abs(positions[i + 2] - anchor.z) < .001 &&
            Math.abs(positions[i + 3] + anchor.w) < .001) {
          anchor.w = i / 2 - anchor.w;
          break;
        }
      }
    }
  }
  load().catch(() => { /* The flame and bowl still work without the optional atlas. */ });
  return { anchors, depth, texel, dispose() { disposed = true; depth.value?.dispose(); } };
}

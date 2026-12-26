import { assetUrl } from './assetUrl'

// The upper hemisphere of a photographic sky supplies small cloud structures.
// Use its chroma and brightness as a mask, keeping the simulated sky colours,
// precipitation, sun and moon independent of the original photograph.
export function cloudUniforms(THREE) {
  const ready = { value: false }
  const map = new THREE.TextureLoader().load(assetUrl('/assets/textures/clouds.webp'), () => {
    ready.value = true
  })
  map.wrapS = THREE.RepeatWrapping
  return { cloudPhoto: { value: map }, cloudReady: ready }
}

export const cloudDetail = `
  if (cloudReady && dir.y > 0.0) {
    float azimuth = atan(dir.x, -dir.z) * 0.159155 + 0.25;
    vec2 uv = vec2(azimuth, asin(min(dir.y, 1.)) * 0.63662);
    vec3 photo = texture2D(cloudPhoto, uv + vec2(cloudDrift.x * .12, 0.)).rgb;
    float mask = smoothstep(.43, .81, photo.r - .7 * (photo.b - photo.r));
    float overcast = smoothstep(.61, .93, coverage);
    float alpha = mix(mask, .54 + mask * .46, overcast)
                  * smoothstep(.02, .5, coverage) * smoothstep(.0, .13, dir.y);
    float shade = smoothstep(.4, 1., photo.r);
    vec3 tint = mix(cloudShadowCol, cloudCol, shade);
    float layer = finalAlpha * (.12 + overcast * .38);
    cloudShade = mix(tint, cloudShade, layer);
    finalAlpha = max(alpha, layer);
  }`

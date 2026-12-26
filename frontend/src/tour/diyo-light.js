import { movingCasters, casterShader } from './diyo-casters';
import { createDiyoShadows, shadowShader } from './diyo-shadows';

// Local diffuse light on the batched temple only. A bounded contribution
// here avoids adding a scene-wide Three point light for every single wick.
const lighting = /* glsl */ `
  if (diyoStrength > 0. && vDiyoPosition.y < diyoCeiling) {
    vec3 stoneNormal = inverseTransformDirection(normal, viewMatrix);
    // Ground contact also screens some of the broad sky and porch fill.
    #ifdef DIYO_PAVING
      float contact = diyoContact(vDiyoPosition) * diyoStrength;
      reflectedLight.indirectDiffuse *= 1. - contact * .83;
      reflectedLight.directDiffuse *= 1. - contact * .59;
    #endif
    float irradiance = 0.;
    for (int i = 0; i < DIYO_COUNT; ++i) {
      vec3 toFlame = diyoLights[i].xyz - vDiyoPosition;
      float d2 = dot(toFlame, toFlame);
      if (d2 < diyoRange2) {
        float facing = max(0., dot(stoneNormal, toFlame) * inversesqrt(d2 + .001));
        if (facing <= 0.) continue;
        float fade = 1. - smoothstep(.12, diyoRange2, d2);
        float visibility = diyoVisibility(diyoAnchors[i], diyoLights[i].xyz, vDiyoPosition, facing);
        if (visibility > .001 && dot(diyoWeights[i], vec2(1.)) > 0.) {
          visibility *= diyoMovingVisibility(diyoWeights[i], diyoLights[i].xyz, -toFlame,
            mod(abs(diyoAnchors[i].w), 2.));
        }
        // A finite emitter keeps the nearest stair riser from clipping.
        irradiance += diyoLights[i].w * facing * fade * visibility / (.026 + d2);
      }
    }
    reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1., .337, .064)
      * (RECIPROCAL_PI * irradiance * diyoStrength * diyoResponse);
  }
`;

export function attachDiyoLight(THREE, temple, spots, strength) {
  const lights = spots.map(() => new THREE.Vector4());
  const casters = movingCasters(THREE, spots);
  const shadows = createDiyoShadows(THREE, spots);
  const ceiling = Math.max(...spots.map(s => s.pos.y)) + 1.8;
  const bounds = new Map();
  temple.traverse(mesh => {
    if (!mesh.isMesh) return;
    const box = new THREE.Box3().setFromObject(mesh);
    for (const mat of [mesh.material].flat()) {
      if (!mat?.isMeshStandardMaterial && !mat?.isMeshLambertMaterial) continue;
      if (!bounds.has(mat)) bounds.set(mat, new THREE.Box3());
      bounds.get(mat).union(box);
    }
  });

  const restore = [];
  for (const [material, box] of bounds) {
    // Several batches (including most of the spire) never see a lamp.
    // The dark lion scans need enough reach for side light to catch the mane.
    const lion = /^Lion_stone/.test(material.name);
    const paving = material.name === 'KM_Plaza_Brick';
    const range = lion || paving ? 1.58 : 1.1;
    const inRange = (_, i) => box.distanceToPoint(spots[i].pos) < range + .21;
    const nearby = lights.filter(inRange);
    if (!nearby.length) continue;
    const compile = material.onBeforeCompile;
    const cacheKey = material.customProgramCacheKey;
    const originalKey = cacheKey.call(material);
    material.customProgramCacheKey = () => originalKey + ':diyo:' + nearby.length + (paving ? ':paving' : '');
    material.onBeforeCompile = function (shader, renderer) {
      // Preserve the temple's existing baked sky visibility and normal maps.
      compile.call(this, shader, renderer);
      shader.uniforms.diyoLights = { value: nearby };
      shader.uniforms.diyoStrength = strength;
      shader.uniforms.diyoCeiling = { value: ceiling };
      shader.uniforms.diyoRange2 = { value: range * range };
      shader.uniforms.diyoResponse = { value: lion ? 4.5 : paving ? 8.5 : 1 };
      shader.uniforms.diyoAnchors = { value: shadows.anchors.filter(inRange) };
      shader.uniforms.diyoBones = { value: casters.bones };
      shader.uniforms.diyoWeights = { value: casters.weights.filter(inRange) };
      shader.uniforms.diyoDepth = shadows.depth;
      shader.uniforms.diyoTexel = shadows.texel;
      shader.vertexShader = 'varying highp vec3 vDiyoPosition;\n' + shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvDiyoPosition = (modelMatrix * vec4(transformed, 1.)).xyz;',
      );
      shader.fragmentShader = `
        #define DIYO_COUNT ${nearby.length}
        ${paving ? '#define DIYO_PAVING' : ''}
        varying highp vec3 vDiyoPosition;
        uniform highp vec4 diyoLights[DIYO_COUNT];
        uniform float diyoStrength, diyoCeiling, diyoRange2, diyoResponse;
        ${shadowShader}
        ${casterShader}
      ` + shader.fragmentShader.replace('#include <lights_fragment_end>',
        '#include <lights_fragment_end>\n' + lighting);
    };
    material.needsUpdate = true;
    restore.push(() => {
      material.onBeforeCompile = compile;
      material.customProgramCacheKey = cacheKey;
      material.needsUpdate = true;
    });
  }
  return { lights, updateCasters: casters.update, dispose() { shadows.dispose(); restore.forEach(reset => reset()); } };
}

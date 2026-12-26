import { fetchBinary } from './fetchGz'

// The two static exports have per-instance occlusion (see scripts/bake-occlusion.py).
// An alternate GLB, missing sidecar or changed topology must still load normally.
export async function loadVisibility(url) {
  if (!/\/(krishna-mandir|surrounding)\.glb($|\?)/.test(url)) return null
  try {
    return new Uint8Array(await fetchBinary(url.replace('.glb', '.ao.bin')))
  } catch {
    return null
  }
}

export function visibilityByMesh(scene, bytes) {
  const result = new Map()
  if (!bytes) return result
  let offset = 0
  scene.traverse(mesh => {
    if (!mesh.isMesh) return
    const end = offset + mesh.geometry.attributes.position.count
    result.set(mesh, bytes.subarray(offset, end))
    offset = end
  })
  if (offset !== bytes.length) result.clear()
  return result
}

// Only indirect light loses energy in sheltered areas. Direct sun, oil lamps
// and specular highlights can still reach the shadowed carving.
export function shadeRecesses(material) {
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float skyView; varying float vSkyView;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkyView = skyView;')
    shader.fragmentShader = 'varying float vSkyView;\n' +
      shader.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= mix(0.24, 1.0, vSkyView);
        reflectedLight.indirectSpecular *= mix(0.45, 1.0, vSkyView);`)
  }
}

// A low-resolution linear radiance dome for rough stone, metal and wet paving.
// Keep the moving sun separate so live weather never needs to rebuild the PMREM.
export function courtyardLight(THREE, renderer) {
  const sky = new THREE.Scene()
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 direction;
      void main() {
        vec3 d = normalize(direction);
        float a = atan(d.x, d.z);
        float roof = .11 + .055 * sin(12. * a) + .024 * cos(26. * a);
        vec3 wall = mix(vec3(.24,.16,.12), vec3(.09,.055,.04), smoothstep(-.32, 0., d.y));
        vec3 sky = mix(vec3(1.25,1.36,1.52), vec3(.34,.58,1.), smoothstep(.08, .94, d.y));
        gl_FragColor = vec4(mix(wall, sky, smoothstep(roof, roof+.015, d.y)), 1.);
      }`,
  }))
  sky.add(dome)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const target = pmrem.fromScene(sky)
  pmrem.dispose()
  dome.geometry.dispose()
  dome.material.dispose()
  return target
}

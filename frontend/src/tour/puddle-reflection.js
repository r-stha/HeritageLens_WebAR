// Mirror the eye and its basis in the horizontal paving plane. Reproject the
// last image between captures so camera motion doesn't drag the reflection.
export class PuddleReflection {
  constructor(THREE) {
    this.camera = new THREE.PerspectiveCamera();
    this.target = new THREE.WebGLRenderTarget(512, 320);
    this.forward = new THREE.Vector3();
    this.lastCapture = -Infinity;
    this.skipFrame = false;
  }

  update(renderer, scene, eye, env, now) {
    const { ground, rain, sky } = env;
    const uniforms = ground.material.userData.wetUniforms;
    if (!ground.visible || uniforms.uWetness.value <= 0.02 || renderer.xr.isPresenting) return;
    // At lower frame rates always leave at least one frame for the main view.
    const skip = this.skipFrame;
    this.skipFrame = false;
    if (skip || now - this.lastCapture < 1 / 15) return;
    this.skipFrame = true;
    this.lastCapture = now;

    const { camera, target, forward } = this;
    const height = ground.position.y;
    camera.position.copy(eye.position);
    camera.position.y = 2 * height - eye.position.y;
    eye.getWorldDirection(forward);
    forward.y *= -1;
    camera.up.set(0, -1, 0).applyQuaternion(eye.quaternion);
    camera.up.y *= -1;
    camera.lookAt(forward.add(camera.position));
    camera.projectionMatrix.copy(eye.projectionMatrix);
    camera.updateMatrixWorld();
    uniforms.uMirrorVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    uniforms.uReflection.value = target.texture;

    const previous = renderer.getRenderTarget();
    const shadows = renderer.shadowMap.autoUpdate;
    const visible = [sky.visible, rain.visible];
    try {
      // Keep unoccupied pixels transparent to retain the sky IBL between buildings.
      sky.visible = rain.visible = ground.visible = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(previous);
      renderer.shadowMap.autoUpdate = shadows;
      ground.visible = true;
      [sky.visible, rain.visible] = visible;
    }
  }

  dispose() { this.target.dispose(); }
}

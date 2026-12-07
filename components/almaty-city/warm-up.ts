import * as THREE from "three";

/**
 * Prepares the first frame without stopping the page: the shaders are compiled aside, the textures go to the graphics
 * card, and the page waits for it here, with pauses. In the first frame itself some calls need an answer from the card
 * at once, and the page would stand still until everything asked of it before is done.
 */
export async function warmUp(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, signal: AbortSignal): Promise<void> {
  await renderer.compileAsync(scene, camera);
  signal.throwIfAborted();
  scene.traverse((object) => {
    const { material } = object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
    if (material?.map) renderer.initTexture(material.map);
  });
  const context = renderer.getContext() as WebGL2RenderingContext;
  const fence = context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return;
  context.flush();
  while (!context.isContextLost() && context.getSyncParameter(fence, context.SYNC_STATUS) !== context.SIGNALED) {
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
    signal.throwIfAborted();
  }
  context.deleteSync(fence);
}

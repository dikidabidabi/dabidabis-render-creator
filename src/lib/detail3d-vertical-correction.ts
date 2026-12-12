import * as THREE from "three";

/** Level the perspective projection without changing the orbit or saved camera. */
export function correctVerticalPerspective(camera: THREE.PerspectiveCamera, target: THREE.Vector3): boolean {
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  const direction = camera.getWorldDirection(new THREE.Vector3());
  direction.y = 0;
  if (direction.lengthSq() < 1e-8) return false;
  direction.normalize();
  const position = camera.getWorldPosition(new THREE.Vector3());
  const world = new THREE.Matrix4().lookAt(position, position.clone().add(direction), new THREE.Vector3(0, 1, 0));
  world.setPosition(position);
  const view = world.invert();
  const focus = target.clone().applyMatrix4(view);
  if (focus.z >= -camera.near) return false;
  const scaleY = camera.projectionMatrix.elements[5] ?? 1;
  camera.projectionMatrix.elements[9] = -scaleY * focus.y / focus.z;
  camera.projectionMatrix.multiply(view.multiply(camera.matrixWorld));
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  return true;
}
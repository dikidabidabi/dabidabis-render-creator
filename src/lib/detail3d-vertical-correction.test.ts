import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { correctVerticalPerspective } from "./detail3d-vertical-correction";

for (const name of ["perspektif", "kamera manual"]) {
  test(`koreksi vertikal ${name}: garis tegak sejajar dan titik arah tetap di pusat`, () => {
    const camera = new THREE.PerspectiveCamera(40, 1.6, 0.05, 1000);
    camera.position.set(name === "perspektif" ? 12 : -8, 10, 15);
    const target = new THREE.Vector3(0, 2, 0);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const position = camera.position.clone();
    const orientation = camera.quaternion.clone();
    const before = new THREE.Vector3(3, 0, 0).project(camera).x;
    const beforeTop = new THREE.Vector3(3, 5, 0).project(camera).x;
    assert.ok(Math.abs(before - beforeTop) > 0.001);
    assert.equal(correctVerticalPerspective(camera, target), true);
    const bottom = new THREE.Vector3(3, 0, 0).project(camera);
    const top = new THREE.Vector3(3, 5, 0).project(camera);
    assert.ok(Math.abs(bottom.x - top.x) < 1e-10);
    assert.ok(target.clone().project(camera).length() > 0); // Depth remains valid.
    const center = target.clone().project(camera);
    assert.ok(Math.abs(center.x) < 1e-10 && Math.abs(center.y) < 1e-10);
    assert.deepEqual(camera.position, position);
    assert.deepEqual(camera.quaternion, orientation);
    correctVerticalPerspective(camera, target);
    assert.ok(Math.abs(new THREE.Vector3(3, 5, 0).project(camera).x - top.x) < 1e-10);
    camera.updateProjectionMatrix();
    assert.ok(Math.abs(new THREE.Vector3(3, 0, 0).project(camera).x - new THREE.Vector3(3, 5, 0).project(camera).x) > 0.001);
  });
}
test("kamera tepat vertikal tidak menghasilkan proyeksi tidak valid", () => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 10, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  assert.equal(correctVerticalPerspective(camera, new THREE.Vector3()), false);
  assert.ok(camera.projectionMatrix.elements.every(Number.isFinite));
});
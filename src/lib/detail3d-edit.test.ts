import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { editableDetailMeshes, moveDetailVertices, verticesInMarquee, viewAxes } from "./detail3d-edit";
import type { Detail3dPrism } from "./level-detail-3d";
const prism: Detail3dPrism = { kind: "column", outer: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], holes: [], bottom: 0, top: 3 };
test("dua objek sejenis tetap dapat dipilih terpisah", () => {
  const meshes = editableDetailMeshes([prism, prism], 0, 0, {});
  assert.equal(meshes.length, 2);
  assert.notEqual(meshes[0]?.key, meshes[1]?.key);
  meshes.forEach(mesh => mesh.geometry.dispose());
});
test("multi vertex bergerak XYZ bersama tanpa mengubah objek lain atau titik lain", () => {
  const meshes = editableDetailMeshes([prism], 0, 0, {}), mesh = meshes[0];
  assert.ok(mesh);
  const ids = mesh.vertices.slice(0, 2).map(v => v.id);
  const edits = moveDetailVertices({}, mesh.key, ids, { x: 0.1, y: 0.2, z: 0.3 });
  const changed = editableDetailMeshes([prism], 0, 0, edits)[0];
  assert.ok(changed);
  mesh.vertices.forEach((vertex, i) => {
    const next = changed.vertices[i];
    assert.ok(next);
    const expected = vertex.position.clone().add(ids.includes(vertex.id) ? new THREE.Vector3(0.1, 0.3, 0.2) : new THREE.Vector3());
    assert.ok(next.position.distanceTo(expected) < 1e-6);
    assert.deepEqual(next.indices.map(index => [changed.geometry.getAttribute("position").getX(index), changed.geometry.getAttribute("position").getY(index), changed.geometry.getAttribute("position").getZ(index)]).every(p => new THREE.Vector3(...p).distanceTo(expected) < 1e-6), true);
  });
  mesh.geometry.dispose(); changed.geometry.dispose();
});
test("marquee diagonal dua arah memilih semua vertex dalam kotak", () => {
  const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
  camera.position.set(0, 0, 10); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const vertices = [{ id: "a", position: new THREE.Vector3(0, 0, 0), indices: [] }, { id: "b", position: new THREE.Vector3(0.5, 0.5, 0), indices: [] }, { id: "c", position: new THREE.Vector3(-1.5, 0, 0), indices: [] }];
  assert.deepEqual(verticesInMarquee(vertices, camera, 400, 400, { x: 250, y: 250 }, { x: 150, y: 150 }), ["a", "b"]);
});
test("tujuh view memakai sumbu bidang yang benar", () => {
  for (const view of ["south", "north"] as const) assert.deepEqual(viewAxes(view), { x: true, y: false, z: true });
  for (const view of ["east", "west"] as const) assert.deepEqual(viewAxes(view), { x: false, y: true, z: true });
  for (const view of ["top", "bottom"] as const) assert.deepEqual(viewAxes(view), { x: true, y: true, z: false });
  assert.deepEqual(viewAxes("iso"), { x: true, y: true, z: true });
});
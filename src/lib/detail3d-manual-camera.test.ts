import { test } from "node:test";
import assert from "node:assert/strict";
import { manualCameraFrame, MANUAL_CAMERA_RATIOS, manualCameraFov, MANUAL_CAMERA_FOCAL_DEFAULT_MM } from "./detail3d-manual-camera";
import { canPlaceManualCamera, manualCameraPlacementPoint, moveManualCameraPoint, parseManualCameras, removeManualCamera, type ManualCamera } from "./detail3d-manual-camera";

const camera: ManualCamera = {
  id: "cam-a",
  name: "Kamera Manual 1",
  position: { x: 1, y: 2, z: 3 },
  target: { x: 4, y: 5, z: 6 },
};

test("focal length bawaan mempertahankan sudut pandang kamera manual 40 derajat", () => {
  assert.ok(Math.abs(manualCameraFov(MANUAL_CAMERA_FOCAL_DEFAULT_MM) - 40) < 1e-10);
});

test("focal length 16 mm memperlebar view tanpa melewati batas slider", () => {
  assert.ok(manualCameraFov(16) > manualCameraFov(MANUAL_CAMERA_FOCAL_DEFAULT_MM));
  assert.equal(manualCameraFov(0), manualCameraFov(16));
  assert.ok(manualCameraFov(120) < manualCameraFov(MANUAL_CAMERA_FOCAL_DEFAULT_MM));
  assert.equal(manualCameraFov(200), manualCameraFov(120));
  assert.equal(manualCameraFov(NaN), manualCameraFov(MANUAL_CAMERA_FOCAL_DEFAULT_MM));
});

test("kedua titik kamera baru berada 1,7 m dari lantai lokal tanpa mengubah posisi denah", () => {
  assert.deepEqual(manualCameraPlacementPoint(camera.position, 0), { x: 1, y: 1.7, z: 3 });
  assert.deepEqual(manualCameraPlacementPoint(camera.target, 0), { x: 4, y: 1.7, z: 6 });
});

test("kedua titik kamera full berada 1,7 m di atas lantai yang dikerjakan", () => {
  assert.deepEqual(manualCameraPlacementPoint(camera.position, 7), { x: 1, y: 8.7, z: 3 });
  assert.deepEqual(manualCameraPlacementPoint(camera.target, 7), { x: 4, y: 8.7, z: 6 });
});

test("kamera manual dapat dibuat dari enam arah ortogonal, bukan perspektif atau aksonometri", () => {
  for (const view of ["top", "bottom", "south", "north", "west", "east"] as const) assert.equal(canPlaceManualCamera(view), true);
  assert.equal(canPlaceManualCamera("persp"), false);
  assert.equal(canPlaceManualCamera("iso"), false);
});

test("geser titik kamera pada X/Y/Z mempertahankan titik arah", () => {
  const moved = moveManualCameraPoint([camera], "cam-a", "camera", { x: 0.1, y: -0.2, z: 0.3 });
  assert.deepEqual(moved[0]?.position, { x: 1.1, y: 1.8, z: 3.3 });
  assert.deepEqual(moved[0]?.target, camera.target);
});

test("geser titik arah pada X/Y/Z mempertahankan posisi kamera", () => {
  const moved = moveManualCameraPoint([camera], "cam-a", "target", { x: -0.1, y: 0.2, z: 0.3 });
  assert.deepEqual(moved[0]?.position, camera.position);
  assert.deepEqual(moved[0]?.target, { x: 3.9, y: 5.2, z: 6.3 });
});

test("menghapus kamera manual menghapus satu pasangan kamera dan titik arah", () => {
  assert.deepEqual(removeManualCamera([camera], "cam-a"), []);
});

for (const axis of ["x", "y", "z"] as const) {
  test(`tarikan gizmo ${axis.toUpperCase()} hanya menggeser sumbu kamera yang dipilih`, () => {
    const delta = { x: 0, y: 0, z: 0, [axis]: 0.75 };
    const moved = moveManualCameraPoint([camera], camera.id, "camera", delta);
    assert.deepEqual(moved[0]?.position, { ...camera.position, [axis]: camera.position[axis] + 0.75 });
    assert.deepEqual(moved[0]?.target, camera.target);
  });
}

test("daftar tersimpan mengabaikan titik rusak dan ID kamera duplikat", () => {
  const parsed = parseManualCameras([
    camera,
    { ...camera, name: "Duplikat" },
    { id: "bad", name: "Tidak lengkap", position: { x: 0, y: 0, z: 0 }, target: { x: 0, y: NaN, z: 0 } },
  ]);
  assert.deepEqual(parsed, [camera]);
});
for (const ratio of MANUAL_CAMERA_RATIOS) {
  test(`bingkai kamera ${ratio.value} mempertahankan rasio dan muat di kotak biasa maupun layar penuh`, () => {
    for (const [width, height] of [[1000, 420], [320, 420], [1280, 1500]]) {
      const frame = manualCameraFrame(width!, height!, ratio.aspect);
      assert.ok(Math.abs(frame.width / frame.height - ratio.aspect) < 1e-10);
      assert.ok(frame.width <= width! && frame.height <= height! + 1e-10);
      assert.ok(Math.abs(frame.width - width!) < 1e-10 || Math.abs(frame.height - height!) < 1e-10);
    }
  });
}

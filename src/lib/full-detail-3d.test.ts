import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFullDetail3d, detail3dFloorChoices, fullDetail3dCameraFloorElevation } from "./level-detail-3d";

const room = (levelId: string) => ({ id: `r-${levelId}`, name: "Kantor", levelId, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], color: "#ccc" });

test("Detail 3D full menumpuk semua lantai pada elevasi sebenarnya", () => {
  const sketch = { scale: 1, levels: [{ id: "a", name: "LT 1", mdpl: 0 }, { id: "b", name: "LT 2", mdpl: 4 }], layers: [room("a"), room("b")] };
  const floors = buildFullDetail3d(sketch as never, 20).prisms.filter((p) => p.kind === "floor");
  assert.ok(floors.some((p) => p.top <= 0.01));
  assert.ok(floors.some((p) => p.top > 3.9 && p.top < 4.1));
});

const sketch = { levels: [{ id: "a", name: "LT 1", mdpl: 10, typicalCount: 2, typicalHeight: 3 }, { id: "b", name: "LT 3", mdpl: 14 }], layers: [room("a"), room("b")] };
test("semua lantai termasuk salinan tipikal tampil secara bawaan", () => {
  assert.deepEqual(detail3dFloorChoices(sketch.levels).map(floor => floor.id), ["a:0", "a:1", "b:0"]);
  assert.deepEqual(buildFullDetail3d(sketch, 20).prisms.filter(p => p.kind === "floor").map(p => p.top), [0, 3, 7]);
});
test("acuan kamera mengikuti muka lantai full termasuk MDPL dan tinggi tipikal khusus", () => {
  const custom = { ...sketch, levels: [{ ...sketch.levels[0]!, typicalHeight: 4.5 }, sketch.levels[1]!] };
  assert.deepEqual(detail3dFloorChoices(custom.levels).map(floor => floor.elevationM), [0, 4.5, 8.5]);
  assert.deepEqual(detail3dFloorChoices(custom.levels).map(floor => floor.elevationM), buildFullDetail3d(custom, 20).prisms.filter(p => p.kind === "floor").map(p => p.top));
});
test("lantai tanpa ceklis tidak tampil dan elevasi lantai lain tidak bergeser", () => {
  const model = buildFullDetail3d(sketch, 20, { hiddenFloorIds: new Set(["a:0"]) });
  assert.deepEqual(model.prisms.filter(p => p.kind === "floor").map(p => p.top), [3, 7]);
  assert.deepEqual(model.rooms.map(r => r.id), ["r-b"]);
});
test("salinan tipikal dapat dinonaktifkan terpisah", () => {
  assert.deepEqual(buildFullDetail3d(sketch, 20, { hiddenFloorIds: new Set(["a:1"]) }).prisms.filter(p => p.kind === "floor").map(p => p.top), [0, 7]);
});
test("semua lantai boleh dinonaktifkan dan diaktifkan kembali", () => {
  const hiddenFloorIds = new Set(["a:0", "a:1", "b:0"]);
  assert.equal(buildFullDetail3d(sketch, 20, { hiddenFloorIds }).prisms.length, 0);
  hiddenFloorIds.delete("b:0");
  assert.deepEqual(buildFullDetail3d(sketch, 20, { hiddenFloorIds }).prisms.filter(p => p.kind === "floor").map(p => p.top), [7]);
});
test("kamera Full memakai lantai berisi Lahan, lalu Lantai Dasar", () => {
  const levels = [{ id: "b", name: "Basemen", mdpl: -3 }, { id: "d", name: "Lantai Dasar", mdpl: 0 }, { id: "s", name: "Level Site", mdpl: 1.2 }, { id: "u", name: "Lantai 2", mdpl: 4 }];
  assert.equal(fullDetail3dCameraFloorElevation(levels, [{ name: "Lahan", levelId: "s" }]), 4.2);
  assert.equal(fullDetail3dCameraFloorElevation(levels, []), 3);
  assert.equal(fullDetail3dCameraFloorElevation([{ id: "x", name: "Basemen", mdpl: -3 }, { id: "l", name: "Lahan Parkir", mdpl: -1 }]), 2);
});

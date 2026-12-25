import { test } from "node:test";
import assert from "node:assert/strict";
import { moveRoofPoint, roofGeom, type Roof } from "./roofs";
const roof: Roof = { id: "roof", levelId: "level", points: [], spine: [{ x: 0, y: 0 }, { x: 800, y: 0 }], widthM: 4, kind: "pelana", baseHeightM: 3, slopeDeg: 30, createdAt: 0 };
test("geser X/Y mm mengubah hanya titik terpilih dan memperbarui footprint", () => {
  const next = moveRoofPoint(roof, 0, { x: 1000 / 1000 * 100, y: -500 / 1000 * 100 }, 100);
  assert.deepEqual(next.spine, [{ x: 100, y: -50 }, { x: 800, y: 0 }]);
  assert.deepEqual(next.points, roofGeom(next, 100)!.footprint);
  assert.equal(next.widthM, 4);
  assert.equal(next.baseHeightM, 3);
  assert.deepEqual(roof.spine![0], { x: 0, y: 0 });
});
test("titik atap lama dapat digeser tanpa mengubah lebar riil", () => {
  const legacy = { ...roof, spine: undefined, widthM: undefined, points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 400 }, { x: 0, y: 400 }] };
  const next = moveRoofPoint(legacy, 0, { x: -100, y: 200 }, 100);
  assert.equal(next.widthM, 4);
  assert.deepEqual(next.spine![0], { x: -100, y: 200 });
});
test("geser menolak titik berhimpit dan nilai tidak valid", () => {
  assert.equal(moveRoofPoint(roof, 0, roof.spine![1]!, 100), roof);
  assert.equal(moveRoofPoint(roof, 0, { x: NaN, y: 0 }, 100), roof);
});

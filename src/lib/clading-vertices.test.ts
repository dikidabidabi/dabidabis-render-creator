import { test } from "node:test";
import assert from "node:assert/strict";
import { cladingVertexId, moveCladingVertices } from "./clading-vertices";
import { cladingPlanCut } from "./clading-ops";
import { cladingPrisms, type Clading } from "./clading";
import { buildDetailSection } from "./detail-section";
const base: Clading = { id: "c", name: "C", levelId: "a", boxes: [{ min: { x: 0, y: 0, z: 0 }, max: { x: 100, y: 100, z: 3 } }] };
test("geser XY titik clading mengubah sudut denah atas dan bawah bersama", () => {
  const next = moveCladingVertices(base, [cladingVertexId({ boxIndex: 0, index: 2, cap: "top" })], { x: 0.5, y: 0.2, z: 0 }, 100);
  assert.deepEqual(next.boxes[0]?.points?.[2], { x: 150, y: 120 });
  assert.equal(next.boxes[0]?.heights, undefined);
});
test("geser Z satu titik atas membuat puncak miring tanpa memindahkan titik lain", () => {
  const next = moveCladingVertices(base, [cladingVertexId({ boxIndex: 0, index: 2, cap: "top" })], { x: 0, y: 0, z: 1 }, 100);
  assert.deepEqual(next.boxes[0]?.heights?.top, [3, 3, 4, 3]);
  assert.deepEqual(next.boxes[0]?.heights?.bottom, [0, 0, 0, 0]);
  const tops = cladingPrisms([next], 100, 0).filter(p => p.kind === "clading").map(p => p.top);
  assert.ok(Math.max(...tops) > 3.9);
});
test("multi titik bergerak bersama dan perubahan muncul di denah potong 1 m", () => {
  const ids = [0, 1].flatMap(index => (["bottom", "top"] as const).map(cap => cladingVertexId({ boxIndex: 0, index, cap })));
  const next = moveCladingVertices(base, ids, { x: 0, y: -0.5, z: 0 }, 100);
  assert.deepEqual(next.boxes[0]?.points?.slice(0, 2), [{ x: 0, y: -50 }, { x: 100, y: -50 }]);
  const ys = cladingPlanCut([next], 100).skin.flat().map(p => p.y);
  assert.ok(Math.min(...ys) < -49);
});
test("tinggi miring ikut pada detail potongan", () => {
  const next = moveCladingVertices(base, [1, 2].map(index => cladingVertexId({ boxIndex: 0, index, cap: "top" })), { x: 0, y: 0, z: 1 }, 100);
  const result = buildDetailSection({ levels: [{ id: "a", name: "Lantai 1", mdpl: 0 }], layers: [], clading: [next] }, { p1: { x: -50, y: 50 }, p2: { x: 150, y: 50 } }, 100);
  assert.ok((result?.maxH ?? 0) > 3.9);
});
test("titik yang membuat tinggi clading kurang dari 6 cm ditolak", () => {
  assert.equal(moveCladingVertices(base, [cladingVertexId({ boxIndex: 0, index: 0, cap: "top" })], { x: 0, y: 0, z: -2.96 }, 100), base);
});

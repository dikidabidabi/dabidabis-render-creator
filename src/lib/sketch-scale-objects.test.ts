import { test } from "node:test";
import assert from "node:assert/strict";
import { scaleSketchObjects } from "./sketch-scale-objects";
import { roofPrisms } from "./roof-prisms";
import { cladingPrisms, type Clading } from "./clading";
import type { Roof } from "./roofs";

const roof: Roof = {
  id: "roof", levelId: "level", kind: "pelana", createdAt: 1,
  points: [{ x: -200, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 400 }, { x: -200, y: 400 }],
  spine: [{ x: -200, y: 200 }, { x: 600, y: 200 }],
  widthM: 4, baseHeightM: 3, slopeDeg: 30,
};
const clading: Clading = {
  id: "clading", levelId: "level", name: "Clading", color: "#245b9e", linkId: "shared",
  boxes: [{ min: { x: -100, y: 200, z: 1 }, max: { x: 200, y: 500, z: 4 } }],
};
const object: Clading = {
  id: "object", levelId: "level", name: "3D Object", entity: "object3d", material: "beton",
  boxes: [{ min: { x: -100, y: 200, z: 1 }, max: { x: 200, y: 500, z: 4 },
    points: [{ x: -100, y: 200 }, { x: 200, y: 200 }, { x: 150, y: 500 }],
    heights: { bottom: [1, 1.2, 1.4], top: [3, 3.5, 4] },
  }],
};

test("atap mengikuti skala seperti denah, ukuran dan mesh dalam meter tetap", () => {
  const scaled = scaleSketchObjects({ roofs: [roof] }, 0.5).roofs[0]!;
  assert.deepEqual(scaled.points, roof.points.map(p => ({ x: p.x / 2, y: p.y / 2 })));
  assert.deepEqual(scaled.spine, roof.spine!.map(p => ({ x: p.x / 2, y: p.y / 2 })));
  assert.equal(scaled.widthM, 4);
  assert.equal(scaled.baseHeightM, 3);
  assert.equal(scaled.slopeDeg, 30);
  assert.deepEqual(roofPrisms([scaled], 50), roofPrisms([roof], 100));
  const legacy = { ...roof, spine: undefined };
  assert.deepEqual(roofPrisms(scaleSketchObjects({ roofs: [legacy] }, 0.5).roofs, 50), roofPrisms([legacy], 100));
});
test("clading mengikuti skala termasuk box lama tanpa mengubah Z, warna atau instance", () => {
  const scaled = scaleSketchObjects({ clading: [clading] }, 0.5).clading[0]!;
  assert.deepEqual(scaled.boxes[0]?.min, { x: -50, y: 100, z: 1 });
  assert.deepEqual(scaled.boxes[0]?.max, { x: 100, y: 250, z: 4 });
  assert.equal(scaled.color, clading.color);
  assert.equal(scaled.linkId, clading.linkId);
  assert.deepEqual(cladingPrisms([scaled], 50, 0), cladingPrisms([clading], 100, 0));
});
test("3D Object mengikuti skala termasuk polygon dan tinggi titik miring dalam meter", () => {
  const scaled = scaleSketchObjects({ clading: [object] }, 0.5).clading[0]!;
  assert.deepEqual(scaled.boxes[0]?.points, object.boxes[0]!.points!.map(p => ({ x: p.x / 2, y: p.y / 2 })));
  assert.deepEqual(scaled.boxes[0]?.heights, { bottom: [1, 1.2, 1.4], top: [3, 3.5, 4] });
  assert.equal(scaled.entity, "object3d");
  assert.equal(scaled.material, "beton");
  assert.deepEqual(cladingPrisms([scaled], 50, 0), cladingPrisms([object], 100, 0));
});
test("pergantian skala bolak-balik tidak menggeser objek atau mengubah sumber", () => {
  const source = { roofs: [roof], clading: [clading, object] };
  const before = structuredClone(source);
  let scaled = source;
  for (const factor of [0.5, 0.4, 0.5, 10]) scaled = scaleSketchObjects(scaled, factor);
  assert.deepEqual(scaled, before);
  assert.deepEqual(source, before);
  assert.deepEqual(scaleSketchObjects({}, 0.5), { roofs: [], clading: [] });
});
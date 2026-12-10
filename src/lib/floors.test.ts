import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FLOOR_FINISH_THICKNESS_M,
  FLOOR_THICKNESS_MM,
  floorSlabElevations,
  normalizeFloorThicknessMm,
} from "./floors";

test("ketebalan slab bawaan 150 mm dan dibatasi 130–400 mm", () => {
  assert.equal(FLOOR_THICKNESS_MM, 150);
  assert.equal(normalizeFloorThicknessMm(undefined), 150);
  assert.equal(normalizeFloorThicknessMm(100), 130);
  assert.equal(normalizeFloorThicknessMm(275), 275);
  assert.equal(normalizeFloorThicknessMm(500), 400);
});

test("puncak slab 50 mm di bawah FFL dan dasar mengikuti ketebalan", () => {
  assert.equal(FLOOR_FINISH_THICKNESS_M, 0.05);
  assert.deepEqual(floorSlabElevations(150), { bottom: -0.2, top: -0.05 });
  assert.deepEqual(floorSlabElevations(400), { bottom: -0.45, top: -0.05 });
});

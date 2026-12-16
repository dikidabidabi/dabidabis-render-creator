import { test } from "node:test";
import assert from "node:assert/strict";
import { section3dSoilPrisms, SECTION_SOIL_DEPTH_M } from "./section-soil";

const square = [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 4 }, { x: 0, y: 4 }];

test("tanah berada di bawah elevasi eksisting dan memiliki lubang footprint bangunan", () => {
  const prisms = section3dSoilPrisms([{ outer: square }], -0.5);
  assert.ok(prisms.length > 0);
  assert.ok(prisms.every((prism) => prism.kind === "soil" && prism.top === -0.5 && prism.bottom === -0.5 - SECTION_SOIL_DEPTH_M));
  assert.ok(prisms.some((prism) => prism.holes.length > 0));
  const xs = prisms.flatMap((prism) => prism.outer.map((point) => point.x));
  assert.ok(Math.min(...xs) < 0 && Math.max(...xs) > 5);
});

test("tanah dapat diatur ke elevasi positif tanpa mengubah footprint bangunan", () => {
  const prisms = section3dSoilPrisms([{ outer: square }], 1.25);
  assert.ok(prisms.every((prism) => prism.top === 1.25 && prism.bottom === 0.25));
});

test("tanpa footprint bangunan tidak dibuat bidang tanah yang tak terukur", () => {
  assert.deepEqual(section3dSoilPrisms([], 0), []);
});

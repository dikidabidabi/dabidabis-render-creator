import { test } from "node:test";
import assert from "node:assert/strict";
import { joinedMaterialEdgePaths } from "./wall-materials";
import type { EdgeMaterial } from "./edge-segments";

type Segment = { a: { x: number; y: number }; b: { x: number; y: number }; material?: EdgeMaterial };
const materialFor = (segment: Segment) => segment.material;

test("ujung garis bebas tetap satu segmen agar dapat memakai ujung datar", () => {
  const paths = joinedMaterialEdgePaths(
    [{ a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, material: "standard150" }],
    materialFor,
  );
  assert.equal(paths.length, 1);
  assert.equal(paths[0]!.points.length, 2);
  assert.equal(paths[0]!.closed, false);
});

test("belokan 90 derajat bermaterial sama menjadi satu path bersudut miter", () => {
  const paths = joinedMaterialEdgePaths(
    [
      { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, material: "standard150" },
      { a: { x: 100, y: 0 }, b: { x: 100, y: 100 }, material: "standard150" },
    ],
    materialFor,
  );
  assert.equal(paths.length, 1);
  assert.deepEqual(paths[0]!.points, [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ]);
});

test("material berbeda pada pertemuan tidak disatukan", () => {
  const paths = joinedMaterialEdgePaths(
    [
      { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, material: "standard150" },
      { a: { x: 100, y: 0 }, b: { x: 100, y: 100 }, material: "concrete200" },
    ],
    materialFor,
  );
  assert.equal(paths.length, 2);
  assert.ok(paths.every((path) => path.points.length === 2));
});

test("cabang tiga tidak dipasangkan sembarangan menjadi belokan", () => {
  const paths = joinedMaterialEdgePaths(
    [
      { a: { x: -100, y: 0 }, b: { x: 0, y: 0 }, material: "solid" },
      { a: { x: 100, y: 0 }, b: { x: 0, y: 0 }, material: "solid" },
      { a: { x: 0, y: 0 }, b: { x: 0, y: 100 }, material: "solid" },
    ],
    materialFor,
  );
  assert.equal(paths.length, 3);
  assert.ok(paths.every((path) => path.points.length === 2));
});

test("poligon tertutup dirangkai dan ditutup tanpa ujung bulat", () => {
  const paths = joinedMaterialEdgePaths(
    [
      { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, material: "concrete200" },
      { a: { x: 100, y: 0 }, b: { x: 100, y: 100 }, material: "concrete200" },
      { a: { x: 100, y: 100 }, b: { x: 0, y: 0 }, material: "concrete200" },
    ],
    materialFor,
  );
  assert.equal(paths.length, 1);
  assert.equal(paths[0]!.points.length, 4);
  assert.equal(paths[0]!.closed, true);
});

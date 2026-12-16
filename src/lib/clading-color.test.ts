import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cladingPrisms,
  DEFAULT_CLADING_COLOR,
  mergeClading,
  normalizeClading,
  type Clading,
} from "./clading";
import { detail3dMergedMeshes, detail3dStyle } from "./level-detail-3d-mesh";

const box: Clading["boxes"][number] = {
  min: { x: 0, y: 0, z: 0 },
  max: { x: 100, y: 100, z: 3 },
};
const clading = (id: string, color?: string): Clading => ({
  id,
  name: `Clading ${id}`,
  levelId: "L",
  boxes: [box],
  ...(color ? { color } : {}),
});

test("warna clading tersimpan, sedangkan data lama memakai warna bawaan", () => {
  const [red, legacy, invalid] = normalizeClading([
    clading("red", "#A12B2B"),
    clading("legacy"),
    clading("invalid", "red"),
  ]);
  assert.equal(red?.color, "#a12b2b");
  assert.equal(legacy?.color, DEFAULT_CLADING_COLOR);
  assert.equal(invalid?.color, DEFAULT_CLADING_COLOR);
});

test("clading berdekatan dengan warna berbeda tidak menyatu", () => {
  const red = clading("red", "#a12b2b");
  const blue = { ...clading("blue", "#245b9e"), boxes: [{ ...box, min: { ...box.min, x: 100 }, max: { ...box.max, x: 200 } }] };
  const merged = mergeClading([red, blue], 100);
  assert.equal(merged.length, 2);
  assert.deepEqual(merged.map(item => item.color), ["#a12b2b", "#245b9e"]);
});

test("setiap prisma selubung membawa warna clading pemiliknya", () => {
  const prisms = cladingPrisms([clading("red", "#a12b2b"), clading("blue", "#245b9e")], 100, 0);
  for (const [id, color] of [["red", "#a12b2b"], ["blue", "#245b9e"]] as const) {
    const skin = prisms.filter(prism => prism.cladingId === id && prism.kind === "clading");
    assert.ok(skin.length > 0);
    assert.ok(skin.every(prism => prism.color === color));
  }
  assert.ok(prisms.filter(prism => prism.kind === "cladingFrame").every(prism => prism.color === undefined));
});

test("gaya solid dan wireframe memakai warna clading", () => {
  assert.equal(detail3dStyle("clading", "#245b9e").color, "#245b9e");
  assert.equal(detail3dStyle("clading").color, DEFAULT_CLADING_COLOR);
});

test("mesh 3D memisahkan clading berdasarkan warna", () => {
  const prisms = cladingPrisms([clading("red", "#a12b2b"), clading("blue", "#245b9e")], 100, 0)
    .filter(prism => prism.kind === "clading");
  const meshes = detail3dMergedMeshes(prisms, 0, 0);
  assert.equal(meshes.length, 2);
  assert.deepEqual(new Set(meshes.map(mesh => mesh.color)), new Set(["#a12b2b", "#245b9e"]));
  for (const mesh of meshes) {
    mesh.geometry.dispose();
    mesh.edgesGeometry?.dispose();
  }
});

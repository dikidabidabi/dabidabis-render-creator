import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createObject3d, cladingPrisms, normalizeClading, cladingFaces, extrudeCladingFaces, mergeClading, moveClading } from "./clading";
import { cladingPlanCut, pasteClading, syncCladingInstances } from "./clading-ops";
import { cladingVertices, moveCladingVertices } from "./clading-vertices";
import { detailSectionHatch } from "./detail-section";
import { section3dFrame, clipPrismsToSection, sectionCutFaces } from "./section-3d";
import { OBJECT3D_MATERIALS, object3dMaterialKind } from "./object3d-material";
import { orientDetailSketch } from "./detail-geometry";

const points = [{ x: 0, y: 0 }, { x: 160, y: 0 }, { x: 160, y: 160 }, { x: 0, y: 160 }];
function object(material = "beton") {
  const value = createObject3d("object", "level", points, 0, 3, material);
  assert.ok(value);
  return value;
}
describe("3D Object", () => {
  test("five default materials and arbitrary input persist", () => {
    assert.deepEqual(OBJECT3D_MATERIALS, ["beton", "dinding", "tanah", "kayu", "besi"]);
    assert.equal(normalizeClading([object("Batu alam")])[0]?.material, "Batu alam");
    assert.equal(normalizeClading([object()])[0]?.entity, "object3d");
  });
  test("solid body, not a shell or frame", () => {
    const prisms = cladingPrisms([object()], 80, 0);
    assert.equal(prisms.length, 1);
    assert.equal(prisms[0]?.kind, "concrete");
    assert.equal(prisms[0]?.bottom, 0);
    assert.equal(prisms[0]?.top, 3);
    assert.equal(prisms.some(p => p.kind === "cladingFrame"), false);
    assert.deepEqual(prisms[0]?.outer, points.map(p => ({ x: p.x / 80, y: p.y / 80 })));
  });
  test("rotated detail retains solid footprint and vertex heights", () => {
    const src = object();
    const rotated = orientDetailSketch({ layers: [], clading: [src] }, 90);
    const preserved = normalizeClading(rotated.clading)[0];
    assert.ok(preserved);
    assert.equal(cladingPlanCut([preserved], 80).skin[0]?.length, 4);
    assert.ok((preserved.boxes[0]?.min.y ?? 0) < -159);
  });
  test("wall hatch follows pick material", () => assert.equal(detailSectionHatch(object3dMaterialKind("dinding")), "wall"));
  test("concrete hatch follows pick material", () => assert.equal(detailSectionHatch(object3dMaterialKind("beton")), "concrete"));
  test("closed arbitrary polygon extrudes as a filled body", () => {
    const triangle = createObject3d("triangle", "level", points.slice(0, 3), 0, 2, "kayu");
    assert.ok(triangle);
    assert.equal(cladingPrisms([triangle], 80, 0)[0]?.outer.length, 3);
    assert.equal(createObject3d("bad", "level", points.slice(0, 2), 0, 2), null);
    assert.equal(createObject3d("bad", "level", [points[0], points[2], points[1], points[3]].filter((p): p is {x:number;y:number} => !!p), 0, 2), null);
  });
  test("copy keeps material and is independent", () => {
    const src = { ...object("kayu"), linkId: "link" };
    const copied = pasteClading([src], { items: [src], linked: false }, "level", 80, () => "copy")[1];
    assert.ok(copied);
    assert.equal(copied.entity, "object3d"); assert.equal(copied.material, "kayu"); assert.equal(copied.linkId, undefined);
    assert.notEqual(copied.boxes, src.boxes);
  });
  test("instance material edits synchronize", () => {
    const src = object();
    const all = pasteClading([src], { items: [src], linked: true }, "level", 80, () => "instance");
    const next = syncCladingInstances(all, all.map(c => c.id === src.id ? { ...c, material: "dinding" } : c));
    assert.equal(next[1]?.material, "dinding");
  });
  test("movement changes XYZ without moving linked siblings", () => {
    const src = object(); const all = pasteClading([src], { items: [src], linked: true }, "level", 80, () => "instance");
    const before = all[1]?.boxes[0]?.min;
    const moved = syncCladingInstances(all, all.map(c => c.id === src.id ? moveClading(c, 80, 160, 1) : c));
    assert.deepEqual(moved[0]?.boxes[0]?.min, { x: 80, y: 160, z: 1 });
    assert.deepEqual(moved[1]?.boxes[0]?.min, before);
  });
  test("extrude inherits material without adding frames", () => {
    const src = object(); const top = cladingFaces(src.boxes).filter(f => f.axis === "z" && f.sign === 1);
    const next = extrudeCladingFaces(src, top, 1, 80);
    assert.equal(Math.max(...next.boxes.map(b => b.max.z)), 4);
    assert.equal(next.material, "beton"); assert.equal(cladingPrisms([next], 80, 0).some(p => p.kind === "cladingFrame"), false);
  });
  test("plan cut uses solid footprint at one metre", () => {
    const cut = cladingPlanCut([object()], 80);
    assert.equal(cut.skin.length, 1); assert.equal(cut.frame.length, 0);
    assert.deepEqual(cut.skin[0], points);
  });
  test("vertex edit changes solid and plan cut", () => {
    const src = object(); const vertex = cladingVertices(src, 80, 0, 0)[0]; assert.ok(vertex);
    const next = moveCladingVertices(src, [vertex.id], { x: 0.5, y: 0, z: 0 }, 80);
    assert.notDeepEqual(cladingPrisms([next], 80, 0)[0]?.outer, cladingPrisms([src], 80, 0)[0]?.outer);
    assert.notDeepEqual(cladingPlanCut([next], 80).skin, cladingPlanCut([src], 80).skin);
  });
  test("solid appears in section and does not merge into clading or other material", () => {
    const src = object(); const frame = section3dFrame({x: -80,y: 80}, {x: 240,y: 80}, 80);
    assert.ok(frame); const faces = sectionCutFaces(clipPrismsToSection(cladingPrisms([src], 80, 0), frame), frame);
    assert.ok(faces.some(face => face.kind === "concrete" && face.top === 3));
    assert.equal(mergeClading([src, { ...src, id: "wall", material: "dinding" }, { id: "clading", name: "Clading", levelId: "level", boxes: src.boxes }], 80).length, 3);
  });
});
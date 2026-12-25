import { test } from "node:test";
import assert from "node:assert/strict";
import { roofGableWallPrisms, roofPrisms } from "./roof-prisms";
import { buildLevelDetail3d, buildFullDetail3d, detail3dInputForSketch, detail3dTopAt } from "./level-detail-3d";
import { buildDetailSection } from "./detail-section";
import { clipPrismsToSection, section3dFrame, sectionCutFaces, mergeCutFaces } from "./section-3d";
import { detail3dPrismGeometry } from "./level-detail-3d-mesh";
import type { Roof } from "./roofs";
const roof: Roof = { id: "roof", levelId: "upper", spine: [{ x: 0, y: 200 }, { x: 800, y: 200 }], points: [], widthM: 4, baseHeightM: 3, slopeDeg: 30, kind: "pelana", createdAt: 0 };
const sketch = { levels: [{ id: "base", name: "Lantai Dasar", mdpl: 10 }, { id: "upper", name: "Atas", mdpl: 14, typicalCount: 2, typicalHeight: 4 }], roofs: [roof] };
const cut = { p1: { x: 400, y: -100 }, p2: { x: 400, y: 500 } };
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-5, `${a} != ${b}`);
for (const kind of ["pelana", "limasan"] as const) test(`atap ${kind} mempertahankan kemiringan, lebar dan puncak Sketsa`, () => {
  const prisms = roofPrisms([{ ...roof, kind }], 100);
  assert.ok(prisms.length >= 4);
  const heights = prisms.flatMap(p => p.outer.map(point => detail3dTopAt(p, point)));
  near(Math.min(...heights), 3);
  near(Math.max(...heights), 3 + 2 * Math.tan(Math.PI / 6));
  assert.ok(prisms.every(p => p.roofId === roof.id));
  for (const prism of prisms) {
    const geo = detail3dPrismGeometry(prism, 0, 0);
    assert.ok(geo);
    const pos = geo.getAttribute("position");
    for (let i = 0; i < pos.count; i++) assert.ok(Number.isFinite(pos.getY(i)));
    geo.dispose();
  }
});
test("Detail 3D dan aksonometri menerima atap hanya dari level penempatannya", () => {
  assert.equal(buildLevelDetail3d(detail3dInputForSketch(sketch, "base", 100)).prisms.length, 0);
  const model = buildLevelDetail3d(detail3dInputForSketch(sketch, "upper", 100));
  assert.ok(model.prisms.some(p => p.kind === "roof"));
  near(model.wallHeight, 3 + 2 * Math.tan(Math.PI / 6));
  assert.deepEqual(model.bounds, { minX: 0, maxX: 8, minY: 0, maxY: 4 });
});
test("Full menempatkan atap sekali pada level asli, dan mengikuti ceklis lantai", () => {
  const local = roofPrisms([roof], 100);
  const model = buildFullDetail3d(sketch, 100);
  const roofs = model.prisms.filter(p => p.kind === "roof");
  assert.equal(roofs.length, local.filter(p => p.kind === "roof").length);
  near(Math.max(...roofs.map(p => p.top)), 7 + 2 * Math.tan(Math.PI / 6));
  assert.equal(buildFullDetail3d(sketch, 100, { hiddenFloorIds: new Set(["upper:0"]) }).prisms.length, 0);
});
test("Detail potongan menampilkan bidang miring atap pada elevasi absolut", () => {
  const section = buildDetailSection(sketch, cut, 100);
  assert.ok(section);
  const group = section.groups.find(g => g.kind === "roof");
  assert.ok(group && group.polygons.length);
  const heights = group.polygons.flatMap(poly => poly.flat().map(p => p.h));
  near(Math.min(...heights), 17);
  near(Math.max(...heights), 17 + 2 * Math.tan(Math.PI / 6));
});
test("Potongan 3D memotong atap dengan tinggi miring, bukan balok datar", () => {
  const frame = section3dFrame(cut.p1, cut.p2, 100)!;
  const faces = sectionCutFaces(clipPrismsToSection(roofPrisms([roof], 100), frame), frame);
  assert.ok(faces.some(f => Math.abs((f.t0 ?? f.top) - (f.t1 ?? f.top)) > 0.1));
  assert.ok(mergeCutFaces(faces).length);
});
test("atap lama berbasis footprint dan garis bubungan berbelok tetap terbentuk", () => {
  assert.ok(roofPrisms([{ ...roof, spine: undefined, points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 400 }, { x: 0, y: 400 }] }], 100).length);
  assert.ok(roofPrisms([{ ...roof, spine: [...roof.spine!, { x: 800, y: 800 }] }], 100).length);
});

test("sopi-sopi pelana mengikuti segitiga dan tebal 150 mm seluruhnya ke dalam", () => {
  const walls = roofGableWallPrisms(roof, 100);
  assert.equal(walls.length, 4);
  for (const wall of walls) {
    assert.equal(wall.kind, "wall");
    const xs = wall.outer.map(p => p.x);
    near(Math.max(...xs) - Math.min(...xs), 0.15);
    assert.ok(Math.min(...xs) >= 0 && Math.max(...xs) <= 8);
    const heights = wall.outer.map(p => detail3dTopAt(wall, p));
    near(Math.min(...heights), roof.baseHeightM);
    near(Math.max(...heights), roof.baseHeightM + 2 * Math.tan(Math.PI / 6));
  }
  assert.equal(roofGableWallPrisms({ ...roof, kind: "limasan" }, 100).length, 0);
});
test("sopi-sopi pelana berputar dan mengikuti perubahan skala", () => {
  const rotated = { ...roof, spine: [{ x: -200, y: 0 }, { x: -200, y: 800 }] };
  const walls = roofGableWallPrisms(rotated, 100);
  assert.equal(walls.length, 4);
  for (const wall of walls) near(Math.max(...wall.outer.map(p => p.y)) - Math.min(...wall.outer.map(p => p.y)), 0.15);
  assert.deepEqual(roofGableWallPrisms({ ...rotated, spine: rotated.spine.map(p => ({ x: p.x * 2, y: p.y * 2 })) }, 200), walls);
});
test("dinding pelana masuk Full sekali dan kedua keluaran potongan", () => {
  const model = buildFullDetail3d(sketch, 100);
  const walls = model.prisms.filter(p => p.roofId && p.kind === "wall");
  assert.equal(walls.length, 4);
  near(walls[0]!.bottom, 7);
  const endCut = { p1: { x: 7.5, y: -100 }, p2: { x: 7.5, y: 500 } };
  const section = buildDetailSection(sketch, endCut, 100);
  assert.ok(section?.groups.some(g => g.kind === "wall" && g.polygons.length));
  const frame = section3dFrame(endCut.p1, endCut.p2, 100)!;
  const faces = sectionCutFaces(clipPrismsToSection(roofPrisms([roof], 100), frame), frame);
  assert.ok(faces.some(f => f.kind === "wall"));
});

test("mesh atap tidak menutup sopi-sopi dengan bidang warna atap", () => {
  for (const prism of roofPrisms([roof], 100).filter(p => p.kind === "roof")) {
    const geo = detail3dPrismGeometry(prism, 0, 0)!;
    const pos = geo.getAttribute("position");
    for (let i = 0; i < pos.count; i += 3) {
      for (const end of [0, 8]) assert.ok(![i, i + 1, i + 2].every(k => Math.abs(pos.getX(k) - end) < 1e-5));
    }
    geo.dispose();
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLevelDetail3d, type Detail3dInput, type Detail3dPrism } from "./level-detail-3d";
import { detail3dVerticalSeams, detail3dVisibleVerticalSegments } from "./detail3d-seams";
import { edgeMaterialKey } from "./edge-segments";
import { detail3dMergedMeshes } from "./level-detail-3d-mesh";
import { section3dFrame } from "./section-3d";
import { sectionVisibleLines } from "./section-visibility";

const PPM = 100;
const levelId = "lv1";
const line = { a: { x: 0, y: 0 }, b: { x: 500, y: 0 }, kind: "straight" as const, levelId };
const base = (over: Partial<Detail3dInput>): Detail3dInput => ({
  pxPerMeter: PPM,
  levelId,
  lines: [line],
  edgeAttrs: { [edgeMaterialKey(levelId, line.a, line.b)]: "solid" },
  rooms: [], doors: [], windows: [], wallHeight: 3.5,
  ...over,
});

test("garis tegak internal di atas pintu dihapus, garis kusen di bawahnya tetap ada", () => {
  const model = buildLevelDetail3d(base({
    doors: [{ a: { x: 200, y: 0 }, b: { x: 290, y: 0 }, nx: 0, ny: 1, leaves: 1, widthCm: 90 }],
  }));
  const walls = model.prisms.filter(prism => prism.kind === "wall");
  const seams = detail3dVerticalSeams(walls);
  assert.equal(walls.filter(prism => prism.bottom === 2.4).length, 1);
  for (const x of [2, 2.9]) {
    assert.deepEqual(detail3dVisibleVerticalSegments(seams, "wall", x, 0.075, 2.4, 3.45), []);
    assert.deepEqual(detail3dVisibleVerticalSegments(seams, "wall", x, 0.075, 0, 3.45), [[0, 2.4]]);
  }
});

test("garis sisi jendela hanya tersisa antara ambang dan puncak kaca", () => {
  const model = buildLevelDetail3d(base({
    windows: [{ id: "w", a: { x: 100, y: 0 }, b: { x: 250, y: 0 }, nx: 0, ny: 1, leaves: 2, widthCm: 150 }],
  }));
  const walls = model.prisms.filter(prism => prism.kind === "wall");
  const seams = detail3dVerticalSeams(walls);
  assert.deepEqual(detail3dVisibleVerticalSegments(seams, "wall", 1, 0.075, 0, 3.45), [[0.8, 2.4]]);
  assert.deepEqual(detail3dVisibleVerticalSegments(seams, "wall", 1, 0.075, 2.4, 3.45), []);
});

test("dua prisma yang hanya bertemu pada satu titik tidak kehilangan garis sudut", () => {
  const prism = (x: number, y: number): Detail3dPrism => ({
    kind: "wall",
    outer: [{ x, y }, { x: x + 1, y }, { x: x + 1, y: y + 1 }, { x, y: y + 1 }],
    holes: [], bottom: 0, top: 3,
  });
  const seams = detail3dVerticalSeams([prism(0, 0), prism(1, 1)]);
  assert.equal(seams.size, 0);
  assert.deepEqual(detail3dVisibleVerticalSegments(seams, "wall", 1, 1, 0, 3), [[0, 3]]);
});

const doorModel = () => buildLevelDetail3d(base({
  doors: [{ a: { x: 200, y: 0 }, b: { x: 290, y: 0 }, nx: 0, ny: 1, leaves: 1, widthCm: 90 }],
}));

test("geometri garis Detail 3D tidak lagi memuat sambungan vertikal di atas pintu", () => {
  const walls = doorModel().prisms.filter(prism => prism.kind === "wall");
  const [mesh] = detail3dMergedMeshes(walls, 0, 0);
  assert.ok(mesh?.edgesGeometry);
  const position = mesh.edgesGeometry.getAttribute("position");
  let above = 0;
  let retainedJamb = false;
  for (let index = 0; index + 1 < position.count; index += 2) {
    const ax = position.getX(index), ay = position.getY(index), az = position.getZ(index);
    const bx = position.getX(index + 1), by = position.getY(index + 1), bz = position.getZ(index + 1);
    if (Math.abs(ax - bx) > 1e-6 || Math.abs(az - bz) > 1e-6 || Math.abs(ax - 2) > 1e-5 || Math.abs(Math.abs(az) - 0.075) > 1e-5) continue;
    if (Math.max(ay, by) > 2.4 + 1e-5) above++;
    if (Math.abs(Math.min(ay, by) + 0.05) < 1e-5 && Math.abs(Math.max(ay, by) - 2.4) < 1e-5) retainedJamb = true;
  }
  assert.equal(above, 0);
  assert.equal(retainedJamb, true);
  mesh.geometry.dispose();
  mesh.edgesGeometry.dispose();
});

test("proyeksi Detail potongan tidak menggambar sambungan vertikal di atas pintu", () => {
  const walls = doorModel().prisms.filter(prism => prism.kind === "wall");
  const frame = section3dFrame({ x: 0, y: -100 }, { x: 500, y: -100 }, PPM);
  assert.ok(frame);
  const lines = sectionVisibleLines(walls, frame);
  const above = lines.filter(line => Math.abs(line.a.s - line.b.s) < 1e-6
    && Math.abs(line.a.s - 2) < 1e-5 && Math.max(line.a.h, line.b.h) > 2.4 + 1e-5);
  assert.equal(above.length, 0);
});

test("garis sambungan tetap hilang pada koordinat pecahan setelah model dipusatkan", () => {
  const walls = doorModel().prisms.filter(prism => prism.kind === "wall").map(prism => ({
    ...prism, outer: prism.outer.map(point => ({ x: point.x + 11.123456, y: point.y + 23.654321 })),
  }));
  const [mesh] = detail3dMergedMeshes(walls, 7.345678, 18.876543);
  assert.ok(mesh?.edgesGeometry);
  const position = mesh.edgesGeometry.getAttribute("position");
  const seamX = Math.fround(2 + 11.123456 - 7.345678);
  let above = 0;
  for (let index = 0; index + 1 < position.count; index += 2) {
    if (Math.abs(position.getX(index) - seamX) > 1e-6 || Math.abs(position.getX(index + 1) - seamX) > 1e-6) continue;
    if (Math.abs(position.getZ(index) - position.getZ(index + 1)) > 1e-6) continue;
    if (Math.max(position.getY(index), position.getY(index + 1)) > 2.4 + 1e-5) above++;
  }
  assert.equal(above, 0);
  mesh.geometry.dispose(); mesh.edgesGeometry.dispose();
});

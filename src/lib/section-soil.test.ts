import { test } from "node:test";
import assert from "node:assert/strict";
import polygonClipping from "polygon-clipping";
import { sectionSoilPolygons, type SectionSoilPolygons } from "./section-soil";

const rect = (s0: number, s1: number, bottom: number, top: number): SectionSoilPolygons => [[[{ s: s0, h: bottom }, { s: s1, h: bottom }, { s: s1, h: top }, { s: s0, h: top }]]];
const geom = (polygons: SectionSoilPolygons) => polygons.map(p => p.map(r => r.map(v => [v.s, v.h] as [number, number])));
function intersects(polygons: SectionSoilPolygons, box: SectionSoilPolygons) {
  return polygonClipping.intersection(geom(polygons) as any, geom(box) as any).length > 0;
}

test("tanah menyelubungi basement bertingkat tanpa mengisi ruang", () => {
  const building = [...rect(1, 7, -3.7, 0), ...rect(1, 4, -7.7, -3.7), ...rect(1, 10, 0, 3)];
  const soil = sectionSoilPolygons(building, [], 0);
  assert.equal(soil.bottom, -8.2);
  assert.ok(intersects(soil.polygons, rect(0.6, 0.9, -7, -1)));
  assert.ok(intersects(soil.polygons, rect(4.2, 6.8, -7, -4)));
  assert.ok(intersects(soil.polygons, rect(7.2, 9.8, -3, -1)));
  assert.equal(intersects(soil.polygons, rect(1.2, 3.8, -7.5, -0.1)), false);
  assert.equal(intersects(soil.polygons, rect(4.2, 6.8, -3.5, -0.1)), false);
  assert.ok(intersects(soil.polygons, rect(1.2, 3.8, -8.1, -7.8)));
  assert.equal(intersects(soil.polygons, rect(1.2, 3.8, -8.5, -8.3)), false);
});

test("perimeter terluar menghapus hatch dari lubang ruang tertutup", () => {
  const walls = [...rect(1, 1.2, -4, 0), ...rect(5.8, 6, -4, 0), ...rect(1, 6, -4, -3.8), ...rect(1, 6, -0.2, 0)];
  const soil = sectionSoilPolygons(walls, [], 0);
  assert.equal(intersects(soil.polygons, rect(2, 5, -3, -1)), false);
  assert.equal(soil.bottom, -4.5);
});

test("ruang menutup celah perimeter dan permukaan tanah tidak melintasi basement", () => {
  const soil = sectionSoilPolygons([...rect(1, 1.2, -4, 0), ...rect(1, 6, -4.2, -4)], rect(1, 6, -4, 0), 0);
  assert.equal(intersects(soil.polygons, rect(2, 5, -3, -1)), false);
  assert.ok(soil.surface.every(([s0, s1]) => s1 <= 1 || s0 >= 6));
});

test("isian elevasi positif/negatif mempertahankan batas 50 cm di bawah potongan terbawah", () => {
  const building = rect(1, 6, -4, 3);
  assert.equal(sectionSoilPolygons(building, [], 1.25).bottom, -4.5);
  assert.equal(sectionSoilPolygons(building, [], -0.75).bottom, -4.5);
});

test("tanpa bidang potong tidak dibuat tanah", () => {
  assert.deepEqual(sectionSoilPolygons([], [], 0).polygons, []);
});

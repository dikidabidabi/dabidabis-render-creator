import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDetailSection, detailSectionCladingLinks, detailSectionEnabled, detailSectionGridHits, detailSectionGroups, detailSectionHatch, detailSectionElevation, detailSectionFloorDatum, limitDetailSectionFrames, type DetailSectionSketch } from "./detail-section";
import { DEFAULT_GRID, gridLocalToWorld } from "./structural-grid";
import { edgeMaterialKey } from "./edge-segments";
import { section3dFrame, sectionCoords } from "./section-3d";
import type { Detail3dKind, Detail3dPrism } from "./level-detail-3d";

const square = [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 400 }, { x: 0, y: 400 }];
const cut = { p1: { x: -100, y: 200 }, p2: { x: 600, y: 200 } };
const lines = square.map((p, i) => ({ a: p, b: square[(i + 1) % square.length] ?? p, levelId: "a" }));
const sketch: DetailSectionSketch = {
  levels: [{ id: "a", name: "Lantai 1", mdpl: 0 }, { id: "b", name: "Lantai 2", mdpl: 4 }],
  layers: [{ id: "r", name: "Kantor", levelId: "a", points: square, ceilingHeightM: 2.8 }],
  lines,
  edgeAttrs: Object.fromEntries(lines.map(l => [edgeMaterialKey("a", l.a, l.b), "solid"])),
  floors: [{ levelId: "a", outer: square, thicknessMm: 150 }, { levelId: "b", outer: square, thicknessMm: 150 }],
  clading: [{ id: "c", name: "Clading", levelId: "a", boxes: [{ min: { x: 100, y: 100, z: 0 }, max: { x: 300, y: 300, z: 3 } }] }],
  structuralGrid: { ...DEFAULT_GRID, enabled: true, spansX: [2.5, 2.5], spansY: [4] },
};
test("detail potongan bawaan nonaktif dan hanya aktif pada ceklis true", () => {
  assert.equal(detailSectionEnabled(cut), false);
  assert.equal(detailSectionEnabled({ ...cut, showDetailSlide: false }), false);
  assert.equal(detailSectionEnabled({ ...cut, showDetailSlide: true }), true);
});
test("grid potongan mengikuti rotasi dan dimensi bentang 2,5 m", () => {
  const grid = { ...DEFAULT_GRID, enabled: true, rotation: 30, spansX: [2.5, 2.5], spansY: [4] };
  const rotated = { p1: gridLocalToWorld(grid, -1, 2, 100), p2: gridLocalToWorld(grid, 6, 2, 100) };
  const hits = detailSectionGridHits([grid], rotated, 100);
  assert.equal(hits.length, 3);
  assert.ok(Math.abs((hits[1]?.s ?? 0) - (hits[0]?.s ?? 0) - 2.5) < 1e-6);
});
test("potongan menampilkan plafon 2,8 m dan dimensi lantai 4 m", () => {
  const result = buildDetailSection(sketch, cut, 100);
  assert.ok(result);
  assert.ok(result.groups.some(g => g.kind === "ceiling"));
  assert.ok(result.ceilingDimensions.some(d => d.head - d.base === 2.8));
  assert.deepEqual(result.floors.map(f => f.base), [0, 4]);
});
test("level eksisting bawaan nol dan mengikuti isian negatif/positif", () => {
  const initial = buildDetailSection(sketch, cut, 100);
  assert.ok(initial);
  assert.equal(initial.existingLevel, 0);
  assert.equal(initial.soilBottom, Math.min(0, ...initial.groups.flatMap(g => g.polygons.flatMap(p => p.flat().map(v => v.h)))) - 0.5);
  assert.ok(initial.soilS0 < initial.buildingMinS && initial.soilS1 > initial.buildingMaxS);
  const lower = buildDetailSection({ ...sketch, existingLevelM: -0.75 }, cut, 100);
  const higher = buildDetailSection({ ...sketch, existingLevelM: 1.25 }, cut, 100);
  assert.equal(lower?.existingLevel, -0.75);
  assert.equal(lower?.soilBottom, -1.25);
  assert.equal(higher?.existingLevel, 1.25);
  assert.equal(higher?.soilBottom, initial.soilBottom);
});
test("tanpa plafon menghapus papan, rangka, dan dimensi tinggi plafon", () => {
  const result = buildDetailSection({ ...sketch, layers: [{ ...sketch.layers?.[0], name: "Kantor", points: square, levelId: "a", ceilingHeightM: null }] }, cut, 100);
  assert.ok(result);
  assert.equal(result.groups.some(g => g.kind === "ceiling" || g.kind === "ceilingFrame"), false);
  assert.equal(result.ceilingDimensions.length, 0);
});
test("potongan menyertakan selubung dan rangka clading serta balok 70 cm", () => {
  const result = buildDetailSection(sketch, cut, 100);
  assert.ok(result);
  assert.ok(result.groups.some(g => g.kind === "clading"));
  assert.ok(result.groups.some(g => g.kind === "cladingFrame"));
  assert.ok(result.beyond.some(p => p.kind === "slab" && Math.abs(p.top - p.bottom - 0.7) < 1e-6));
});
test("detail potongan memakai puncak slab −50 mm dan ketebalan level 400 mm", () => {
  const result = buildDetailSection({ ...sketch, floors: sketch.floors?.map(floor => ({ ...floor, thicknessMm: 400 })) }, cut, 100);
  assert.ok(result);
  assert.ok(result.beyond.some(part => part.kind === "slab" && part.bottom === -0.45 && part.top === -0.05));
  assert.ok(result.beyond.some(part => part.kind === "slab" && part.bottom === -0.75 && part.top === -0.05));
});
test("hatch dinding berbeda dari beton, clading tidak memakai hatch beton", () => {
  assert.equal(detailSectionHatch("wall"), "wall");
  assert.equal(detailSectionHatch("concrete"), "concrete");
  assert.equal(detailSectionHatch("column"), "concrete");
  assert.equal(detailSectionHatch("clading"), null);
});
test("AFF mengukur tinggi plafon dari muka lantai ruang, bukan datum bangunan", () => {
  assert.equal(detailSectionElevation(12.3, 9.5), 2.8);
  assert.equal(detailSectionElevation(8.5, 9.5), -1);
});
test("FFL lantai dasar nol, lantai atas positif dan basemen negatif", () => {
  const datum = detailSectionFloorDatum([{ name: "Basemen", base: 96.5 }, { name: "Lantai Dasar", base: 100 }, { name: "Lantai 2", base: 109.5 }]);
  assert.equal(datum, 100);
  assert.deepEqual([96.5, 100, 109.5].map(base => detailSectionElevation(base, datum)), [-3.5, 0, 9.5]);
});
test("ruang terpotong mendapat posisi nama dan FFL; ruang di luar potongan tidak diberi label", () => {
  const result = buildDetailSection({ ...sketch, layers: [...(sketch.layers ?? []), { id: "outside", name: "Ruang luar", levelId: "a", points: square.map(p => ({ x: p.x, y: p.y + 500 })) }] }, cut, 100);
  assert.ok(result);
  assert.deepEqual(result.rooms.map(room => ({ name: room.name, ffl: room.ffl, s0: room.s0, s1: room.s1 })), [{ name: "Kantor", ffl: 0, s0: 1, s1: 6 }]);
});

const projectionBox = (kind: Detail3dKind, d0: number, d1: number): Detail3dPrism => ({
  kind,
  outer: [{ x: 2, y: d0 }, { x: 4, y: d0 }, { x: 4, y: d1 }, { x: 2, y: d1 }],
  holes: [],
  bottom: 0,
  top: 2,
});
test("proyeksi rangka clading dibatasi tepat 1 m di belakang bidang potong", () => {
  const frame = section3dFrame({ x: 0, y: 0 }, { x: 10, y: 0 }, 1);
  assert.ok(frame);
  const limited = limitDetailSectionFrames([
    projectionBox("cladingFrame", 0.25, 0.5),
    projectionBox("cladingFrame", 0.75, 1.25),
    projectionBox("cladingFrame", 1.25, 1.5),
  ], frame).filter(prism => prism.kind === "cladingFrame");
  assert.equal(limited.length, 2);
  assert.ok(limited.every(prism => prism.outer.every(point => sectionCoords(frame, point).d <= 1 + 1e-6)));
  assert.ok(limited.some(prism => Math.abs(Math.max(...prism.outer.map(point => sectionCoords(frame, point).d)) - 1) < 1e-6));
});
test("batas kedalaman rangka tidak memotong selubung clading", () => {
  const frame = section3dFrame({ x: 0, y: 0 }, { x: 10, y: 0 }, 1);
  assert.ok(frame);
  const skin = projectionBox("clading", 1.25, 2.5);
  assert.deepEqual(limitDetailSectionFrames([skin], frame), [skin]);
});
test("proyeksi rangka plafon dibatasi tepat 2 m di belakang bidang potong", () => {
  const frame = section3dFrame({ x: 0, y: 0 }, { x: 10, y: 0 }, 1);
  assert.ok(frame);
  const limited = limitDetailSectionFrames([
    projectionBox("ceilingFrame", 0.5, 1),
    projectionBox("ceilingFrame", 1.5, 2.5),
    projectionBox("ceilingFrame", 2.5, 3),
  ], frame).filter(prism => prism.kind === "ceilingFrame");
  assert.equal(limited.length, 2);
  assert.ok(limited.every(prism => prism.outer.every(point => sectionCoords(frame, point).d <= 2 + 1e-6)));
  assert.ok(limited.some(prism => Math.abs(Math.max(...prism.outer.map(point => sectionCoords(frame, point).d)) - 2) < 1e-6));
});
test("papan plafon tetap digambar penuh di belakang bidang potong", () => {
  const frame = section3dFrame({ x: 0, y: 0 }, { x: 10, y: 0 }, 1);
  assert.ok(frame);
  const board = projectionBox("ceiling", 2.5, 6);
  assert.deepEqual(limitDetailSectionFrames([board], frame), [board]);
});

test("dua garis horizontal menghubungkan sudut luar rangka hollow, bukan sudut lubangnya", () => {
  const faces = [0, 2].flatMap(s => [
    { kind: "cladingFrame" as const, s0: s, s1: s + 0.04, bottom: 0.48, top: 0.482 },
    { kind: "cladingFrame" as const, s0: s, s1: s + 0.002, bottom: 0.482, top: 0.518 },
    { kind: "cladingFrame" as const, s0: s + 0.038, s1: s + 0.04, bottom: 0.482, top: 0.518 },
    { kind: "cladingFrame" as const, s0: s, s1: s + 0.04, bottom: 0.518, top: 0.52 },
  ]);
  const span = { kind: "clading" as const, s0: 0, s1: 2.04, bottom: 0, top: 3 };
  assert.deepEqual(detailSectionCladingLinks(faces, [span]), [
    { a: { s: 0.04, h: 0.48 }, b: { s: 2, h: 0.48 } },
    { a: { s: 0.04, h: 0.52 }, b: { s: 2, h: 0.52 } },
  ]);
  assert.equal(detailSectionCladingLinks(faces, [{ ...span, s1: 0.1 }, { ...span, s0: 1.9 }]).length, 0);
});

test("dinding beton, pelat dan balok yang bertemu menjadi satu bidang tanpa garis pemisah", () => {
  const groups = detailSectionGroups([
    { kind: "concrete", s0: 0, s1: 1, bottom: 0, top: 3 },
    { kind: "slab", s0: 0, s1: 2, bottom: 3, top: 3.15 },
    { kind: "slab", s0: 1, s1: 1.4, bottom: 2.3, top: 3 },
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.kind, "concrete");
  const rings = groups[0]?.polygons.flat() ?? [];
  const hasWallSlabBoundary = rings.some(ring => ring.some((point, index) => {
    const next = ring[(index + 1) % ring.length];
    return next && point.h === 3 && next.h === 3 && ((point.s === 0 && next.s === 1) || (point.s === 1 && next.s === 0));
  }));
  assert.equal(hasWallSlabBoundary, false);
});

test("pelat dan balok hatch beton sedangkan finishing hatch finish lantai", () => {
  assert.equal(detailSectionHatch("slab"), "concrete");
  assert.equal(detailSectionHatch("floor"), "finish");
  const groups = detailSectionGroups([
    { kind: "slab", s0: 0, s1: 2, bottom: -0.2, top: -0.05 },
    { kind: "floor", s0: 0, s1: 2, bottom: -0.05, top: 0 },
  ]);
  assert.deepEqual(groups.map(group => group.kind), ["concrete", "floor"]);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCirculationAxonometric, circulationModels, circulationProjectedRange, circulationStack, isCirculationRoom, CIRCULATION_CONTEXT_HEIGHT_M, CIRCULATION_CONTEXT_OPACITY, CIRCULATION_LINK_OPACITY } from "./circulation-axonometric";
import type { Detail3dInput } from "./level-detail-3d";
import { edgeMaterialKey } from "./edge-segments";
const square = (x: number) => [{ x, y: 0 }, { x: x + 4, y: 0 }, { x: x + 4, y: 4 }, { x, y: 4 }];
const input = (id: string): Detail3dInput => ({ levelId: id, pxPerMeter: 1, wallHeight: 4, doors: [], windows: [], lines: [], rooms: [{ id: "lift", name: "Lift", points: square(0), color: "red" }, { id: "kantor", name: "Kantor", points: square(10), color: "blue" }], columns: [square(10)] });
test("Menonjolkan lima kata ruang, tidak ruang lainnya", () => {
  for (const name of ["Tangga darurat", "LIFT utama", "SSL 01", "Koridor", "Lobby utama"]) assert.equal(isCirculationRoom(name), true);
  assert.equal(isCirculationRoom("Kantor"), false);
});
test("Ruang lain dipotong 2 m dan transparansi 50%", () => {
  const models = circulationModels(input("a"));
  assert.equal(CIRCULATION_CONTEXT_HEIGHT_M, 2);
  assert.equal(CIRCULATION_CONTEXT_OPACITY, 0.5);
  assert.ok(models.context.prisms.some(p => p.kind === "column" && p.top === 2));
  assert.ok(models.context.prisms.every(p => p.top <= 2));
  assert.ok(models.focus.prisms.some(p => p.kind === "floor"));
});
test("Lantai explode tidak overlap melebihi 5% pada sudut Detail 3D", () => {
  const models = circulationModels(input("a"));
  const ranges = Array.from({ length: 3 }, () => circulationProjectedRange([models.focus, models.context]));
  const bases = circulationStack(ranges);
  ranges.forEach((r, i) => {
    const prev = ranges[i - 1];
    if (!prev) return;
    const overlap = Math.max(0, (bases[i - 1] ?? 0) * prev.vertical + prev.max - ((bases[i] ?? 0) * r.vertical + r.min));
    assert.ok(overlap / (r.max - r.min) <= 0.05);
  });
});
test("Lantai tanpa tangga/lift dikecualikan, tipikal diurai per lantai", () => {
  const data = buildCirculationAxonometric([{ id: "a", name: "A", mdpl: 0, typicalCount: 2, input: input("a") }, { id: "b", name: "B", mdpl: 10, input: { ...input("b"), rooms: [{ name: "Lobby", color: "white", points: square(0) }] } }]);
  assert.equal(data.floors.length, 2);
  assert.deepEqual(data.floors.map(f => f.id), ["a:0", "a:1"]);
});
test("Bidang penghubung lift menghubungkan keempat sudut dan opacity 50%", () => {
  const data = buildCirculationAxonometric([{ id: "a", name: "A", mdpl: 0, input: input("a") }, { id: "b", name: "B", mdpl: 4, input: input("b") }]);
  assert.equal(CIRCULATION_LINK_OPACITY, 0.5);
  assert.equal(data.connectors.length, 4);
  assert.ok(data.connectors.every(f => f.length === 4 && f[0]?.h === 0 && f[2]?.h === data.floors[1]?.base));
});
test("Dinding sirkulasi utuh dan dinding kantor dibatasi 2 m", () => {
  const source = input("a");
  const lines: Detail3dInput["lines"] = [];
  const edgeAttrs: NonNullable<Detail3dInput["edgeAttrs"]> = {};
  source.rooms.forEach(room => room.points.forEach((a, i) => {
    const b = room.points[(i + 1) % room.points.length];
    if (!b) return;
    lines.push({ a, b, levelId: "a" });
    edgeAttrs[edgeMaterialKey("a", a, b)] = "standard150";
  }));
  const models = circulationModels({ ...source, lines, edgeAttrs });
  assert.ok(models.focus.prisms.some(p => p.kind === "wall" && Math.abs(p.top - 3.95) < 1e-9));
  assert.ok(models.context.prisms.some(p => p.kind === "wall" && p.top === 2));
  assert.ok(models.focus.prisms.filter(p => p.kind === "floor").every(p => p.outer.every(v => v.x <= 4)));
});
test("Salinan tipikal tetap sebelum level berikutnya", () => {
  const data = buildCirculationAxonometric([{ id: "a", name: "A", mdpl: 0, typicalCount: 3, typicalHeight: 3, input: input("a") }, { id: "b", name: "B", mdpl: 4, input: input("b") }]);
  assert.deepEqual(data.floors.map(f => f.id), ["a:0", "a:1", "a:2", "b:0"]);
});
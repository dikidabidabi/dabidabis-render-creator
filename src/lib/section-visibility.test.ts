import { test } from "node:test";
import assert from "node:assert/strict";
import { sectionVisibleLines } from "./section-visibility";
import { section3dFrame } from "./section-3d";
import type { Detail3dKind, Detail3dPrism } from "./level-detail-3d";
const frame = section3dFrame({ x: 0, y: 0 }, { x: 10, y: 0 }, 1);
assert.ok(frame);
const box = (kind: Detail3dKind, x0: number, x1: number, y0: number, y1: number, bottom: number, top: number): Detail3dPrism => ({ kind, outer: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], holes: [], bottom, top });
const wall = box("wall", 0, 10, 1, 1.2, 0, 3);
test("dinding menutup seluruh garis clading di belakangnya", () => {
  assert.deepEqual(sectionVisibleLines([wall, box("clading", 2, 8, 2, 2.2, 0.5, 2.5)], frame), sectionVisibleLines([wall], frame));
});
test("garis yang tidak terhalang dinding tetap tampil, bagian tertutup dihapus", () => {
  const lines = sectionVisibleLines([box("wall", 0, 5, 1, 1.2, 0, 3), box("clading", 2, 8, 2, 2.2, 0.5, 2.5)], frame);
  const horizontal = lines.filter(l => Math.abs(l.a.h - 2.5) < 1e-6 && Math.abs(l.b.h - 2.5) < 1e-6);
  assert.equal(horizontal.length, 1);
  assert.equal(horizontal[0]?.a.s, 5);
  assert.equal(horizontal[0]?.b.s, 8);
});
test("bukaan dinding dan kaca tidak menghalangi benda di belakang", () => {
  const lines = sectionVisibleLines([box("wall", 0, 3, 1, 1.2, 0, 3), box("wall", 7, 10, 1, 1.2, 0, 3), box("glass", 3, 7, 1, 1.2, 0, 3), box("clading", 4, 6, 2, 2.2, 0.5, 2.5)], frame);
  assert.ok(lines.some(l => l.a.s === 4 && l.b.s === 6 && l.a.h === 2.5 && l.b.h === 2.5));
});
test("benda di depan dinding tetap terlihat", () => {
  const lines = sectionVisibleLines([wall, box("clading", 2, 8, 0.2, 0.4, 0.5, 2.5)], frame);
  assert.ok(lines.some(l => l.a.s === 2 && l.b.s === 8 && l.a.h === 2.5 && l.b.h === 2.5));
});
test("garis proyeksi identik digabung dan tidak ditumpuk", () => {
  assert.deepEqual(sectionVisibleLines([wall, wall], frame), sectionVisibleLines([wall], frame));
});
test("membalik arah pandang mengubah dinding yang menghalangi", () => {
  const reversed = section3dFrame({ x: 10, y: 4 }, { x: 0, y: 4 }, 1);
  assert.ok(reversed);
  const rear = box("clading", 2, 8, 2, 2.2, 0.5, 2.5);
  assert.ok(sectionVisibleLines([wall, rear], reversed).some(l => l.a.s === 2 && l.b.s === 8 && l.a.h === 2.5 && l.b.h === 2.5));
});

const covers = (lines: ReturnType<typeof sectionVisibleLines>, s: number, h: number) => lines.some(({ a, b }) =>
  Math.abs((b.s - a.s) * (h - a.h) - (b.h - a.h) * (s - a.s)) < 1e-7 &&
  s >= Math.min(a.s, b.s) - 1e-7 && s <= Math.max(a.s, b.s) + 1e-7 &&
  h >= Math.min(a.h, b.h) - 1e-7 && h <= Math.max(a.h, b.h) + 1e-7);

test("pertemuan L, T dan silang kusen hanya menyisakan kontur luar dan dalam", () => {
  const frames = [
    box("frame", 0, 0.05, 1, 1.1, 0, 3),
    box("frame", 2, 2.05, 1, 1.1, 0, 3),
    box("frame", 4, 4.05, 1, 1.1, 0, 3),
    box("frame", 0, 4.05, 1, 1.1, 2.95, 3),
    box("frame", 0, 4.05, 1, 1.1, 1.5, 1.55),
  ];
  const lines = sectionVisibleLines(frames, frame);
  // Blue crosses: the jamb must not extend through either rail.
  for (const s of [0.05, 2, 2.05, 4]) for (const h of [2.975, 1.525]) assert.equal(covers(lines, s, h), false);
  // Nor may a rail extend through the thickness of a jamb.
  for (const s of [0.025, 2.025, 4.025]) for (const h of [2.95, 1.5, 1.55]) assert.equal(covers(lines, s, h), false);
  // Red lines: continuous outer perimeter and each clear opening survive.
  for (const [s, h] of [[0, 2.975], [2.025, 3], [1, 2.95], [1, 1.5], [1, 1.55], [2, 2], [2.05, 1]]) assert.equal(covers(lines, s!, h!), true);
});

test("kusen bersentuhan tanpa tumpang tindih tidak menyisakan garis sambungan", () => {
  const lines = sectionVisibleLines([
    box("frame", 0, 0.05, 1, 1.1, 0, 2.95),
    box("frame", 0, 2, 1, 1.1, 2.95, 3),
  ], frame);
  assert.equal(covers(lines, 0.025, 2.95), false);
  assert.equal(covers(lines, 1, 2.95), true);
});

test("kusen terpisah pada kedalaman berbeda tetap memiliki garis tepinya", () => {
  const lines = sectionVisibleLines([
    box("frame", 0, 0.05, 1, 1.1, 0, 3),
    box("frame", 0, 2, 2, 2.1, 1.5, 1.55),
  ], frame);
  assert.equal(covers(lines, 0.05, 1.525), true);
  assert.equal(covers(lines, 1, 1.5), true);
});
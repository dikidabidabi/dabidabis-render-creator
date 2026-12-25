import { test } from "node:test";
import assert from "node:assert/strict";
import { sectionWallPlaster } from "./section-wall-plaster";

const rect = (s0: number, h0: number, s1: number, h1: number) => [
  { s: s0, h: h0 }, { s: s1, h: h0 }, { s: s1, h: h1 }, { s: s0, h: h1 },
];
test("garis plesteran masuk 15 mm dari kedua muka dan ujung dinding", () => {
  const points = sectionWallPlaster([[rect(0, 0, 0.2, 3)]]).flat(2);
  for (const [actual, expected] of [
    [Math.min(...points.map(p => p.s)), 0.015],
    [Math.max(...points.map(p => p.s)), 0.185],
    [Math.min(...points.map(p => p.h)), 0.015],
    [Math.max(...points.map(p => p.h)), 2.985],
  ]) assert.ok(Math.abs(actual! - expected!) < 1e-8);
});
test("plesteran mengikuti lubang bukaan tanpa melintasinya", () => {
  const result = sectionWallPlaster([[rect(0, 0, 4, 3), rect(1, 1, 3, 2)]]);
  assert.equal(result.length, 1);
  const hole = result[0]?.[1];
  assert.ok(hole);
  assert.ok(Math.abs(Math.min(...hole.map(p => p.s)) - 0.985) < 1e-8);
  assert.ok(Math.abs(Math.max(...hole.map(p => p.s)) - 3.015) < 1e-8);
});
test("dinding lebih tipis dari dua lapis plesteran tidak menghasilkan kontur terbalik", () => {
  assert.deepEqual(sectionWallPlaster([[rect(0, 0, 0.02, 3)]]), []);
  assert.deepEqual(sectionWallPlaster([]), []);
});
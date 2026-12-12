import { describe, test } from "node:test";
import { strict as assert } from "node:assert";
import { DYNAMIC_WINDOW_INITIAL_CM, normalizeWindow, windowDividerFractions, windowFramePolygons, windowLengthCm, windowPlanGeometry, windowVerticalRange } from "./windows";

const dynamic = (lengthCm: number, tolerance = 20) => ({
  a: { x: 0, y: 0 }, b: { x: lengthCm / 100 * 80, y: 0 },
  kind: "dynamic" as const, leaves: 1, dividerSpacingCm: 100, endToleranceCm: tolerance,
});

describe("dynamic windows", () => {
  test("initial length is 50 cm", () => {
    assert.equal(DYNAMIC_WINDOW_INITIAL_CM, 50);
    assert.equal(normalizeWindow(dynamic(50))?.widthCm, 50);
  });
  test("dynamic drag length exceeds regular 600 cm maximum", () => {
    assert.equal(windowLengthCm(1800, "dynamic"), 1800);
    assert.equal(windowLengthCm(1800, "regular"), 600);
  });
  test("100 cm spacing repeats from the fixed end", () => {
    assert.deepEqual(windowDividerFractions(dynamic(450), 80).map(t => Math.round(t * 450)), [100, 200, 300, 400]);
  });
  test("20 cm end tolerance removes the divider exactly 20 cm before the end", () => {
    assert.deepEqual(windowDividerFractions(dynamic(320), 80).map(t => Math.round(t * 320)), [100, 200]);
    assert.deepEqual(windowDividerFractions(dynamic(321), 80).map(t => Math.round(t * 321)), [100, 200, 300]);
  });
  test("short windows have no interior divider and zero tolerance never duplicates end frame", () => {
    assert.deepEqual(windowDividerFractions(dynamic(50), 80), []);
    assert.deepEqual(windowDividerFractions(dynamic(300, 0), 80).map(t => Math.round(t * 300)), [100, 200]);
  });
  test("normalization preserves long length and settings", () => {
    const window = normalizeWindow({ ...dynamic(1250), widthCm: 1250, dividerSpacingCm: 125, endToleranceCm: 30 });
    assert.equal(window?.widthCm, 1250);
    assert.equal(window?.dividerSpacingCm, 125);
    assert.equal(window?.endToleranceCm, 30);
  });
  test("regular and dynamic windows use identical frame bounds", () => {
    assert.deepEqual(windowPlanGeometry(dynamic(50), 80), windowPlanGeometry({ a: { x: 0, y: 0 }, b: { x: 40, y: 0 } }, 80));
  });
  test("frame polygons cover both jambs across the full wall depth", () => {
    const frames = windowFramePolygons({ a: { x: 0, y: 0 }, b: { x: 80, y: 0 }, leaves: 1 }, 80,
      [{ a: { x: -10, y: 0 }, b: { x: 90, y: 0 }, thicknessMm: 150 }]);
    assert.equal(frames.length, 2);
    for (const frame of frames) {
      const depths = frame.map((p) => p.y);
      assert.ok(Math.abs(Math.max(...depths) - 6) < 1e-8);
      assert.ok(Math.abs(Math.min(...depths) + 6) < 1e-8);
    }
    assert.ok(Math.abs(Math.min(...frames[0].map((p) => p.x))) < 1e-8);
    assert.ok(Math.abs(Math.max(...frames[1].map((p) => p.x)) - 80) < 1e-8);
  });
  test("dynamic dividers add one frame polygon per mullion", () => {
    const frames = windowFramePolygons(dynamic(450), 80);
    assert.equal(frames.length, 6);
    const centers = frames.slice(2).map((frame) => (frame[0].x + frame[2].x) / 2);
    assert.deepEqual(centers.map((x) => Math.round(x)), [80, 160, 240, 320]);
  });
});
test("tipe jendela bawaan adalah Jendela Standar", () => {
  assert.equal(normalizeWindow({ id: "w", a: { x: 0, y: 0 }, b: { x: 100, y: 0 } })?.heightType, "standard");
  assert.equal(normalizeWindow({ id: "w", a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, heightType: "wall" })?.heightType, "wall");
});

test("rentang tinggi tiap tipe jendela pada dinding 3,5 m", () => {
  assert.deepEqual(windowVerticalRange("standard", 3.5, 2.4), { sill: 0.8, head: 2.4 });
  assert.deepEqual(windowVerticalRange("full", 3.5, 2.4), { sill: 0, head: 2.4 });
  assert.deepEqual(windowVerticalRange("wall", 3.5, 2.4), { sill: 0, head: 3.5 });
});

for (const [type, head] of [["floor-to-ceiling-segmented", 2.8], ["wall-segmented", 3.5]] as const) {
  test(`${type} tersimpan dan mempertahankan rentang tipe asal`, () => {
    assert.equal(normalizeWindow({ id: "w", a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, heightType: type })?.heightType, type);
    assert.deepEqual(windowVerticalRange(type, 3.5, 2.4, 2.8), { sill: 0, head });
  });
}

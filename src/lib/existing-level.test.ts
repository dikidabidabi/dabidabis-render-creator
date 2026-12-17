import { test } from "node:test";
import assert from "node:assert/strict";
import { formatExistingLevelM, normalizeExistingLevelM, parseExistingLevelM } from "./existing-level";

test("level eksisting bawaan adalah +0,0 m", () => {
  assert.equal(normalizeExistingLevelM(undefined), 0);
  assert.equal(formatExistingLevelM(undefined), "+0.0");
});

test("isian menerima tanda negatif, positif, dan koma desimal", () => {
  assert.equal(parseExistingLevelM("-0,75"), -0.75);
  assert.equal(parseExistingLevelM("+1.25"), 1.25);
  assert.equal(formatExistingLevelM(-0.75), "-0.75");
  assert.equal(formatExistingLevelM(1.25), "+1.25");
  assert.equal(formatExistingLevelM(1.2), "+1.2");
});

test("isian kosong atau bukan angka tidak mengubah elevasi menjadi NaN", () => {
  assert.equal(parseExistingLevelM(""), null);
  assert.equal(parseExistingLevelM("-"), null);
  assert.equal(normalizeExistingLevelM("bukan angka"), 0);
});

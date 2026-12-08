import { test } from "node:test";
import assert from "node:assert/strict";
import { fullAxonometricEnabled } from "./full-axonometric";

test("Aksonometri Full bawaan nonaktif", () => {
  assert.equal(fullAxonometricEnabled([{ id: "a" }, { id: "b" }]), false);
  assert.equal(fullAxonometricEnabled([]), false);
  assert.equal(fullAxonometricEnabled(undefined), false);
});

test("Satu level aktif menampilkan satu slide Aksonometri Full bersama", () => {
  assert.equal(fullAxonometricEnabled([{ id: "a" }, { id: "b", fullAxonometric: true }]), true);
});

test("Nilai selain true tidak mengaktifkan Aksonometri Full", () => {
  assert.equal(fullAxonometricEnabled([{ id: "a", fullAxonometric: false }]), false);
});

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { majorityArchitecturalStyle, SECTION3D_PALETTE } from "./section-3d";

function styleVars(style: string) {
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const block = new RegExp(`\\[data-architectural-style="${style}"\\]\\s*\\{([^}]*)\\}`).exec(css)?.[1];
  assert.ok(block);
  return new Map(Array.from(block.matchAll(/--([\w-]+):\s*([^;]+);/g), match => {
    const name = match[1];
    const value = match[2];
    assert.ok(name && value);
    return [name, value.trim()] as const;
  }));
}

test("Mono Hitam mempertahankan sifat Mono Biru kecuali dinding denah hitam", () => {
  const black = styleVars("monohitam");
  for (const [name, value] of styleVars("monobiru")) {
    assert.equal(black.get(name), name.startsWith("architectural-wall-") ? "#000000" : value);
  }
});

test("bidang perpotongan Mono Hitam hitam dengan warna lain tetap Mono Biru", () => {
  assert.deepEqual(SECTION3D_PALETTE.monohitam, { ...SECTION3D_PALETTE.monobiru, cut: "#000000" });
});

test("Potongan 3D mengenali pilihan Mono Hitam pada detail arsitektural", () => {
  assert.equal(majorityArchitecturalStyle([
    { showArchitectural: true, architecturalStyle: "monohitam" },
    { showArchitectural: true, architecturalStyle: "monohitam" },
    { showArchitectural: true, architecturalStyle: "monobiru" },
  ]), "monohitam");
});
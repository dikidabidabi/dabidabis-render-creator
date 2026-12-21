import { test } from "node:test";
import assert from "node:assert/strict";
import { NANO_BANANA_MODEL, nanoBananaImage, nanoBananaRequest, renderModelSchema } from "./render-models";

test("Nano Banana 3 diterima sebagai engine render tanpa mengganti model lain", () => {
  for (const model of [NANO_BANANA_MODEL, "google/gemini-2.5-flash-image", "google/gemini-3.1-flash-image", "google/gemini-3-pro-image"]) {
    assert.equal(renderModelSchema.parse(model), model);
  }
  assert.equal(renderModelSchema.safeParse("model-tidak-dikenal").success, false);
});

test("Nano Banana 3 menerima prompt, sketsa dan referensi Studio", () => {
  const request = nanoBananaRequest("Render arsitektur", "data:image/png;base64,sketsa", "data:image/png;base64,referensi");
  assert.equal(request.model, "google/gemini-nano-banana-3");
  assert.deepEqual(request.messages[0]?.content, [
    { type: "text", text: "Render arsitektur" },
    { type: "text", text: "Gambar 1 di bawah adalah REFERENSI GAYA. Gambar 2 adalah SKETSA yang harus dirender:" },
    { type: "image_url", image_url: { url: "data:image/png;base64,sketsa" } },
    { type: "image_url", image_url: { url: "data:image/png;base64,referensi" } },
  ]);
  assert.equal(nanoBananaRequest("Render", "sketsa").messages[0]?.content.length, 2);
});

test("hasil gambar Nano Banana 3 dikonversi ke format keluaran Studio", () => {
  assert.equal(nanoBananaImage({ data: [{ b64_json: "aGVsbG8=" }] }), "data:image/png;base64,aGVsbG8=");
  assert.equal(nanoBananaImage({ data: [{ url: "data:image/png;base64,aGVsbG8=" }] }), "data:image/png;base64,aGVsbG8=");
  assert.equal(nanoBananaImage({ data: [] }), undefined);
});
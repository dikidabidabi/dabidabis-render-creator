import { z } from "zod";
import type { GeminiChatMessage, ImageResponseByModel } from "@lovable.dev/ai-gateway";

export const NANO_BANANA_MODEL = "google/gemini-nano-banana-3";
export const RENDER_MODELS = [
  "google/gemini-2.5-flash-image",
  "google/gemini-3.1-flash-image",
  "google/gemini-3-pro-image",
  NANO_BANANA_MODEL,
] as const;
export const renderModelSchema = z.enum(RENDER_MODELS);
export type RenderModel = (typeof RENDER_MODELS)[number];

export function nanoBananaRequest(prompt: string, sketch: string, reference?: string | null) {
  const content: GeminiChatMessage["content"] = [
    { type: "text", text: prompt },
    { type: "image_url", image_url: { url: sketch } },
  ];
  if (reference) {
    content.splice(1, 0, {
      type: "text",
      text: "Gambar 1 di bawah adalah REFERENSI GAYA. Gambar 2 adalah SKETSA yang harus dirender:",
    });
    content.push({ type: "image_url", image_url: { url: reference } });
  }
  return {
    model: "google/gemini-nano-banana-3" as const,
    messages: [{ role: "user" as const, content }],
  };
}

export function nanoBananaImage(response: ImageResponseByModel[typeof NANO_BANANA_MODEL]) {
  const image = response.data.find((item) => item.b64_json || item.url);
  return image?.b64_json ? `data:image/png;base64,${image.b64_json}` : image?.url;
}
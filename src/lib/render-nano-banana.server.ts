import { generateImage } from "@lovable.dev/ai-gateway";
import { nanoBananaImage, nanoBananaRequest } from "./render-models";

export async function renderNanoBanana(prompt: string, sketch: string, reference?: string | null) {
  const response = await generateImage(nanoBananaRequest(prompt, sketch, reference));
  return nanoBananaImage(response);
}
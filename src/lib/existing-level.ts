/** Elevasi tanah eksisting, dalam meter relatif terhadap Lantai Dasar/MDPL 0. */
export const DEFAULT_EXISTING_LEVEL_M = 0;

export function normalizeExistingLevelM(value: unknown): number {
  if (value === null || value === undefined || value === "") return DEFAULT_EXISTING_LEVEL_M;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : DEFAULT_EXISTING_LEVEL_M;
}

/** Format isian: bawaan satu desimal, tetapi angka manual tidak dibulatkan berlebihan. */
export function formatExistingLevelM(value: unknown): string {
  const number = normalizeExistingLevelM(value);
  const magnitude = Math.abs(number).toFixed(3).replace(/0+$/, "").replace(/\.$/, ".0");
  return `${number < 0 ? "-" : "+"}${magnitude}`;
}

/** Menerima titik/koma desimal serta tanda + atau − saat diisi manual. */
export function parseExistingLevelM(text: string): number | null {
  const normalized = text.trim().replace(",", ".");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

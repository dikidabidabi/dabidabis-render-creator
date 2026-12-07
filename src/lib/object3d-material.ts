import type { Detail3dKind } from "./level-detail-3d";

export const OBJECT3D_MATERIALS = ["beton", "dinding", "tanah", "kayu", "besi"] as const;
export function object3dMaterialKind(material = "beton"): Detail3dKind {
  switch (material.trim().toLowerCase()) {
    case "beton": return "concrete";
    case "dinding": return "wall";
    case "kayu": return "door";
    case "besi": return "frame";
    default: return "clading";
  }
}
export function object3dMaterialToken(material = "beton") {
  const name = material.trim().toLowerCase();
  return OBJECT3D_MATERIALS.some(value => value === name) ? `--object3d-${name}` : "--object3d-custom";
}
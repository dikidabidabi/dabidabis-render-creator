// Atap memakai segitiga yang sama dengan alat Sketsa, menjadi prisma miring
// agar seluruh kotak 3D, aksonometri, dan potongan membaca geometri yang sama.
import { buildRoofMeshPositions, type Roof } from "./roofs";
import type { Detail3dPrism } from "./level-detail-3d";

export function roofPrisms(roofs: Roof[], pxPerMeter: number): Detail3dPrism[] {
  if (!(pxPerMeter > 0) || !Number.isFinite(pxPerMeter)) return [];
  return roofs.flatMap(roof => {
    const positions = buildRoofMeshPositions({ roof, origin: { x: 0, y: 0 }, mPerPx: 1 / pxPerMeter, baseY: roof.baseHeightM });
    if (!positions) return [];
    const prisms: Detail3dPrism[] = [];
    for (let i = 0; i + 8 < positions.length; i += 9) {
      const a = { x: positions[i]!, y: positions[i + 2]! }, b = { x: positions[i + 3]!, y: positions[i + 5]! }, c = { x: positions[i + 6]!, y: positions[i + 8]! };
      const ha = positions[i + 1]!, hb = positions[i + 4]!, hc = positions[i + 7]!;
      const det = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      const top = Math.max(ha, hb, hc), bottom = roof.baseHeightM;
      // Ignore underside and vertical gable triangles; prism sides reproduce them.
      if (Math.abs(det) < 1e-8 || top - bottom < 1e-6) continue;
      const dx = ((hb - ha) * (c.y - a.y) - (hc - ha) * (b.y - a.y)) / det;
      const dy = ((b.x - a.x) * (hc - ha) - (c.x - a.x) * (hb - ha)) / det;
      prisms.push({ kind: "roof", roofId: roof.id, outer: [a, b, c], holes: [], bottom, top,
        slopes: { bottom: { origin: a, offset: 0, dx: 0, dy: 0 }, top: { origin: a, offset: ha - top, dx, dy } } });
    }
    return prisms;
  });
}

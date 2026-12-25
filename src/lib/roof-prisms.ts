// Atap memakai segitiga yang sama dengan alat Sketsa, menjadi prisma miring
// agar seluruh kotak 3D, aksonometri, dan potongan membaca geometri yang sama.
import { buildRoofMeshPositions, roofGeom, type Roof } from "./roofs";
import type { Detail3dPrism } from "./level-detail-3d";

export const GABLE_WALL_THICKNESS_M = 0.15;

/** Two triangular end walls, each extruded entirely towards the roof interior. */
export function roofGableWallPrisms(roof: Roof, pxPerMeter: number): Detail3dPrism[] {
  if (roof.kind !== "pelana" || !(pxPerMeter > 0)) return [];
  const g = roofGeom(roof, pxPerMeter);
  if (!g) return [];
  const result: Detail3dPrism[] = [];
  for (const i of [0, g.spine.length - 1]) {
    const end = g.spine[i]!, adjacent = g.spine[i === 0 ? 1 : i - 1]!;
    const length = Math.hypot(adjacent.x - end.x, adjacent.y - end.y) / pxPerMeter;
    if (length < GABLE_WALL_THICKNESS_M * 2) continue;
    const inward = { x: (adjacent.x - end.x) / pxPerMeter / length, y: (adjacent.y - end.y) / pxPerMeter / length };
    const apex = { x: end.x / pxPerMeter, y: end.y / pxPerMeter };
    const bottom = roof.baseHeightM, rise = g.halfPx / pxPerMeter * Math.tan(roof.slopeDeg * Math.PI / 180), top = bottom + rise;
    for (const side of [g.left[i]!, g.right[i]!]) {
      const eave = { x: side.x / pxPerMeter, y: side.y / pxPerMeter };
      const shift = (p: typeof apex) => ({ x: p.x + inward.x * GABLE_WALL_THICKNESS_M, y: p.y + inward.y * GABLE_WALL_THICKNESS_M });
      const dx = apex.x - eave.x, dy = apex.y - eave.y, span2 = dx * dx + dy * dy;
      if (span2 < 1e-8) continue;
      result.push({ kind: "wall", roofId: roof.id, outer: [eave, apex, shift(apex), shift(eave)], holes: [], bottom, top,
        slopes: { bottom: { origin: eave, offset: 0, dx: 0, dy: 0 }, top: { origin: eave, offset: -rise, dx: rise * dx / span2, dy: rise * dy / span2 } } });
    }
  }
  return result;
}

export function roofPrisms(roofs: Roof[], pxPerMeter: number): Detail3dPrism[] {
  if (!(pxPerMeter > 0) || !Number.isFinite(pxPerMeter)) return [];
  return roofs.flatMap(roof => {
    const positions = buildRoofMeshPositions({ roof, origin: { x: 0, y: 0 }, mPerPx: 1 / pxPerMeter, baseY: roof.baseHeightM });
    if (!positions) return [];
    const geom = roofGeom(roof, pxPerMeter);
    const roofOpenEnds = roof.kind === "pelana" && geom ? [0, geom.spine.length - 1].map(i => ({
      a: { x: geom.left[i]!.x / pxPerMeter, y: geom.left[i]!.y / pxPerMeter },
      b: { x: geom.right[i]!.x / pxPerMeter, y: geom.right[i]!.y / pxPerMeter },
    })) : [];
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
      prisms.push({ kind: "roof", roofId: roof.id, roofOpenEnds, outer: [a, b, c], holes: [], bottom, top,
        slopes: { bottom: { origin: a, offset: 0, dx: 0, dy: 0 }, top: { origin: a, offset: ha - top, dx, dy } } });
    }
    return [...prisms, ...roofGableWallPrisms(roof, pxPerMeter)];
  });
}

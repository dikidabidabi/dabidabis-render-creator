import polygonClipping from "polygon-clipping";

type Point = { s: number; h: number };
type Polygons = Point[][][];
type Geometry = Array<Array<Array<[number, number]>>>;
export const SECTION_WALL_PLASTER_M = 0.015;
export const SECTION_WALL_HATCH_STROKE = 0.3;

/** Erode the merged wall silhouette, including opening boundaries, in metres.
 * Subtract edge buffers rather than offsetting vertices: narrow parts can
 * disappear safely without producing inverted contours or crossing openings.
 */
export function sectionWallPlaster(polygons: Polygons): Polygons {
  const buffers: Geometry = [];
  const d = SECTION_WALL_PLASTER_M;
  const coord = (p: Point): [number, number] => [p.s, p.h];
  for (const polygon of polygons) for (const ring of polygon) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      if (!a || !b) continue;
      const len = Math.hypot(b.s - a.s, b.h - a.h);
      if (len < 1e-9) continue;
      const ns = -(b.h - a.h) * d / len, nh = (b.s - a.s) * d / len;
      buffers.push([[
        [a.s + ns, a.h + nh], [b.s + ns, b.h + nh],
        [b.s - ns, b.h - nh], [a.s - ns, a.h - nh],
      ]]);
      // Round the buffer at re-entrant corners without long miter spikes.
      buffers.push([Array.from({ length: 24 }, (_, j): [number, number] => {
        const angle = j * Math.PI / 12;
        return [a.s + d * Math.cos(angle), a.h + d * Math.sin(angle)];
      })]);
    }
  }
  if (!buffers.length) return [];
  try {
    const source: Geometry = polygons.map(p => p.map(r => r.map(coord)));
    const result = polygonClipping.difference(source, ...buffers);
    return result.map(p => p.map(r => r.map(([s, h]) => ({ s, h }))));
  } catch {
    // The existing cut and hatch remain intact if a malformed ring fails.
    return [];
  }
}
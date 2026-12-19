import polygonClipping from "polygon-clipping";

export const SECTION_SOIL_DEPTH_M = 0.5;
export const SECTION_SOIL_MARGIN_M = 0.5;
export const SECTION_SOIL_COLOR = "#8b5e3c";
export const SECTION_SOIL_OPACITY = 0.3;

type Point = { s: number; h: number };
export type SectionSoilPolygons = Point[][][];
type Geom = Array<Array<Array<[number, number]>>>;
const r6 = (value: number) => Math.round(value * 1e6) / 1e6;
const geometry = (polygons: SectionSoilPolygons): Geom => polygons.map(polygon => polygon.map(ring => ring.map(p => [r6(p.s), r6(p.h)])));
const points = (geom: Geom): SectionSoilPolygons => geom.map(polygon => polygon.map(ring => ring.map(([s, h]) => ({ s, h }))));

/** Tanah 2D mengelilingi kontur luar bangunan, termasuk ruang basement.
 * Abaikan lubang interior agar tanah tidak masuk ruang di dalam perimeter.
 * Batas bawah selalu 50 cm di bawah potongan/balok terendah (atau tanah jika lebih rendah).
 */
export function sectionSoilPolygons(cuts: SectionSoilPolygons, rooms: SectionSoilPolygons, elevationM: number) {
  const valid = cuts.filter(polygon => polygon[0] && polygon[0].length >= 3);
  const all = valid.flatMap(polygon => polygon.flat());
  if (!all.length || !Number.isFinite(elevationM)) return { polygons: [] as SectionSoilPolygons, bottom: elevationM - SECTION_SOIL_DEPTH_M, s0: 0, s1: 0, surface: [] as Array<[number, number]> };
  const s0 = Math.min(...all.map(p => p.s)) - SECTION_SOIL_MARGIN_M;
  const s1 = Math.max(...all.map(p => p.s)) + SECTION_SOIL_MARGIN_M;
  const bottom = Math.min(elevationM, ...all.map(p => p.h)) - SECTION_SOIL_DEPTH_M;
  const rectangle: SectionSoilPolygons = [[[{ s: s0, h: bottom }, { s: s1, h: bottom }, { s: s1, h: elevationM }, { s: s0, h: elevationM }]]];
  try {
    const occupied = geometry([...valid, ...rooms.filter(polygon => polygon[0] && polygon[0].length >= 3)]);
    const union = polygonClipping.union(occupied[0] as any, ...(occupied.slice(1) as any[])) as Geom;
    // Hanya perimeter terluar, bukan lubang ruang di dalam bangunan.
    const envelope = union.map(polygon => [polygon[0]!]);
    const polygons = points(polygonClipping.difference(geometry(rectangle) as any, envelope as any) as Geom);
    const surface: Array<[number, number]> = [];
    for (const polygon of polygons) for (const ring of polygon) for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i]!, b = ring[i + 1]!;
      if (Math.abs(a.h - elevationM) < 1e-6 && Math.abs(b.h - elevationM) < 1e-6 && Math.abs(a.s - b.s) > 1e-6) surface.push([Math.min(a.s, b.s), Math.max(a.s, b.s)]);
    }
    return { polygons, bottom, s0, s1, surface };
  } catch {
    // Jangan menampilkan hatch persegi yang dapat menutupi basement jika union gagal.
    return { polygons: [] as SectionSoilPolygons, bottom, s0, s1, surface: [] as Array<[number, number]> };
  }
}

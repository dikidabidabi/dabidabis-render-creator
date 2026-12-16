import polygonClipping from "polygon-clipping";
import type { Detail3dPrism } from "./level-detail-3d";

export const SECTION_SOIL_DEPTH_M = 1;
export const SECTION_SOIL_MARGIN_M = 3;
export const SECTION_SOIL_COLOR = "#8b5e3c";
export const SECTION_SOIL_OPACITY = 0.3;

type Point = { x: number; y: number };
type Ring = Point[];
export type SectionSoilFootprint = { outer: Ring; holes?: Ring[] };
type Geom = Array<Array<Array<[number, number]>>>;

const r6 = (value: number) => Math.round(value * 1e6) / 1e6;
const ringToGeom = (ring: Ring) => ring.map((point) => [r6(point.x), r6(point.y)] as [number, number]);
function openRing(ring: Array<[number, number]>): Ring {
  const out = ring.map(([x, y]) => ({ x, y }));
  if (out.length > 1) {
    const first = out[0]!, last = out[out.length - 1]!;
    if (Math.abs(first.x - last.x) < 1e-9 && Math.abs(first.y - last.y) < 1e-9) out.pop();
  }
  return out;
}

/**
 * Tanah setebal satu meter di luar footprint bangunan. Bangunan dikurangkan
 * dari bidang tanah agar warna coklat tidak menutupi lantai/ruang di dalamnya.
 */
export function section3dSoilPrisms(
  footprints: SectionSoilFootprint[],
  elevationM: number,
  marginM = SECTION_SOIL_MARGIN_M,
  depthM = SECTION_SOIL_DEPTH_M,
): Detail3dPrism[] {
  const valid = footprints.filter((footprint) => footprint.outer.length >= 3);
  if (!valid.length || !Number.isFinite(elevationM) || !(depthM > 0)) return [];
  const points = valid.flatMap((footprint) => footprint.outer);
  const minX = Math.min(...points.map((point) => point.x)) - marginM;
  const maxX = Math.max(...points.map((point) => point.x)) + marginM;
  const minY = Math.min(...points.map((point) => point.y)) - marginM;
  const maxY = Math.max(...points.map((point) => point.y)) + marginM;
  const outer: Ring = [{ x: minX, y: minY }, { x: maxX, y: minY }, { x: maxX, y: maxY }, { x: minX, y: maxY }];
  const soil = [[ringToGeom(outer)]] as unknown as Geom;
  const building = valid.map((footprint) => [ringToGeom(footprint.outer), ...(footprint.holes ?? []).filter((hole) => hole.length >= 3).map(ringToGeom)]);
  let buildingUnion: Geom;
  try {
    buildingUnion = building.length === 1
      ? building[0] as unknown as Geom
      : polygonClipping.union(building[0] as any, ...(building.slice(1) as any[])) as unknown as Geom;
  } catch {
    return [];
  }
  let difference: Geom;
  try {
    difference = polygonClipping.difference(soil as any, buildingUnion as any) as unknown as Geom;
  } catch {
    return [];
  }
  return difference.flatMap((polygon) => {
    const [outerRing, ...holes] = polygon.map(openRing);
    if (!outerRing || outerRing.length < 3) return [];
    return [{ kind: "soil" as const, outer: outerRing, holes: holes.filter((hole) => hole.length >= 3), bottom: elevationM - depthM, top: elevationM }];
  });
}

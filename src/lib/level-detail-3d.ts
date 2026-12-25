// Geometri "Detail 3D" per level: lantai, dinding setebal material, pintu dan
// jendela, dibangun dari data sketsa yang sama dengan Slide Detail dan DXF.
// Semua hasil dalam METER pada bidang denah (x kanan, y = arah +y kanvas),
// tinggi relatif terhadap lantai level (0 = muka lantai).

import polygonClipping from "polygon-clipping";
import { foldingDoorSegments, doorStyle, type Door, type DoorStyle } from "@/lib/doors";
import { ceilingBottom, type CeilingHeight } from "@/lib/room-ceiling";
import { WINDOW_DOOR_HEAD_M, WINDOW_STANDARD_SILL_M, windowFramePolygons, windowHeightType, windowPlanGeometry, windowVerticalRange, type Window, type WindowHeightType } from "@/lib/windows";
import { computeStraightSegments, edgeMaterialForSegment, type EdgeMaterial } from "@/lib/edge-segments";
import { curveWallBand, sampleCurveLine } from "@/lib/curve-wall";
import { WALL_THICK_MM, isWallBandMaterial, materialForEdgeSegment, wallBandPolygon, windowWallCandidates } from "@/lib/wall-materials";
import { collectGrids, columnFootprintPolygon, gridColumnPoints, gridLocalToWorld, levelInRange, spansForLevel, type StructuralGrid } from "@/lib/structural-grid";
import { normalizeDoors } from "@/lib/doors";
import { normalizeWindows } from "@/lib/windows";
import { solidColorForRoomName } from "@/lib/room-color";

import { section3dStairs, type Section3dStairSurface } from "./detail3d-stairs";
import { normalizeStairs, stairPlanGeometry } from "./stairs";
import { cladingPrisms, normalizeClading, type Clading } from "./clading";
import { roofPrisms } from "./roof-prisms";
import { normalizeRoofs, type Roof } from "./roofs";
import { FLOOR_FINISH_THICKNESS_M, FLOOR_THICKNESS_MM, floorSlabElevations, normalizeFloorThicknessMm } from "./floors";

type P = { x: number; y: number };
type Ring = P[];
type MultiPolygon = Ring[][];

export type Detail3dKind = "floor" | "slab" | "wall" | "concrete" | "concept" | "glass" | "railing" | "frame" | "door" | "column" | "ceiling" | "ceilingFrame" | "stair" | "parapet" | "clading" | "cladingFrame" | "soil" | "roof";

export type Detail3dPrism = {
  kind: Detail3dKind;
  outer: Ring;
  holes: Ring[];
  bottom: number;
  top: number;
  color?: string;
  /** Dasar miring (pelat tangga): tinggi dasar di titik p = max(min, h0 + grad · ((p − origin) · dir)), meter. */
  soffit?: Detail3dSoffit;
  cladingId?: string;
  roofId?: string;
  /** Gable end planes are closed by their inward wall, not by roof-coloured caps. */
  roofOpenEnds?: Array<{ a: P; b: P }>;
  slopes?: { bottom: Detail3dSlope; top: Detail3dSlope };
};

export type Detail3dSlope = { origin: P; offset: number; dx: number; dy: number };
const slopeAt = (base: number, slope: Detail3dSlope, p: P) => base + slope.offset + slope.dx * (p.x - slope.origin.x) + slope.dy * (p.y - slope.origin.y);
export function detail3dTopAt(prism: Pick<Detail3dPrism, "top" | "slopes">, p: P): number {
  return prism.slopes ? slopeAt(prism.top, prism.slopes.top, p) : prism.top;
}
export type Detail3dSoffit = { origin: P; dir: P; h0: number; grad: number; min: number };

/** Tinggi dasar prisma di titik denah p (memperhitungkan dasar miring tangga). */
export function detail3dBottomAt(prism: Pick<Detail3dPrism, "bottom" | "top" | "soffit" | "slopes">, p: P): number {
  if (prism.slopes) return slopeAt(prism.bottom, prism.slopes.bottom, p);
  const s = prism.soffit;
  if (!s) return prism.bottom;
  const h = s.h0 + s.grad * ((p.x - s.origin.x) * s.dir.x + (p.y - s.origin.y) * s.dir.y);
  return Math.min(prism.top - 0.01, Math.max(s.min, prism.bottom, h));
}

export type Detail3dLine = { a: P; b: P; kind?: "straight" | "arc" | "bezier"; bulge?: number; c1?: P; c2?: P; levelId?: string };

export type Detail3dInput = {
  pxPerMeter: number;
  levelId: string;
  /** Seluruh garis sketsa (semua level) agar identitas segmen material sama dengan slide. */
  lines: Detail3dLine[];
  edgeAttrs?: Record<string, EdgeMaterial>;
  rooms: Array<{ id?: string; name: string; points: P[]; color: string; areaM2?: number; ceilingHeightM?: CeilingHeight }>;
  /** Tapak kolom struktur (px) pada level ini, lihat detail3dColumnRings. */
  columns?: Ring[];
  /** Tapak kolom struktur (px) pada level di atas; menjadi bidang tumpu jika tidak ada slab. */
  upperColumns?: Ring[];
  slabs?: Array<{ outer: P[]; holes?: P[][]; thicknessMm: number }>;
  doors: Array<Pick<Door, "a" | "b" | "nx" | "ny" | "leaves" | "type" | "style" | "slideDirection" | "foldingSideMode" | "foldingSide" | "foldingLeafCount" | "widthCm"> & { id?: string }>;
  windows: Window[];
  /** Tinggi dinding (m) = tinggi level. */
  wallHeight: number;
  stairs?: Array<{ surfaces: Section3dStairSurface[]; heightM: number }>;
  /** Tapak lantai level di atasnya (px): dinding di bawahnya berhenti 5 cm di bawah muka lantai. */
  upperFootprint?: Ring[][];
  upperSlabThicknessMm?: number;
  /** Pelat level di atasnya (px): dinding dan window wall berhenti di dasar pelat ini. */
  upperSlabs?: Array<{ outer: P[]; holes?: P[][]; thicknessMm: number }>;
  /** Clading item 3D tersendiri pada level ini; z relatif muka lantai level. */
  clading?: Clading[];
  roofs?: Roof[];
};

export type Detail3dModel = {
  prisms: Detail3dPrism[];
  wallHeight: number;
  doorHeight: number;
  sillHeight: number;
  headHeight: number;
  counts: { walls: number; doors: number; windows: number; rooms: number; columns: number };
  /** Titik tengah tiap jendela (m) untuk tombol edit tipe di kotak Detail 3D. */
  windows: Array<{ id: string; type: WindowHeightType; center: P; sill: number; head: number }>;
  doors: Array<{ id: string; style: DoorStyle; center: P; head: number }>;
  rooms: Array<{ id: string; name: string; ceilingHeightM?: CeilingHeight; center: P; height: number }>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
};

export const DETAIL3D_DOOR_HEIGHT_M = WINDOW_DOOR_HEAD_M;
export const DETAIL3D_WINDOW_SILL_M = WINDOW_STANDARD_SILL_M;
export const DETAIL3D_WINDOW_HEAD_M = WINDOW_DOOR_HEAD_M;
export const DETAIL3D_RAILING_HEIGHT_M = 1;
export const DETAIL3D_PARAPET_HEIGHT_M = 1.2;
export const DETAIL3D_ROOM_FINISH_M = FLOOR_FINISH_THICKNESS_M;
/** Jarak puncak dinding dan struktur pelat di bawah muka lantai finish (m). */
export const DETAIL3D_UNDER_FLOOR_GAP_M = FLOOR_FINISH_THICKNESS_M;
const CAPPED_KINDS = new Set<Detail3dKind>(["wall", "concrete", "concept", "glass", "frame"]);
const DEFAULT_TOP_LEVEL_H = 4;
const TYPICAL_FLOOR_H = 3;

/** Puncak kolom pada titik denah: muka atas slab/kolom atas, atau FFL bila tidak ada tumpuan. */
export function detail3dColumnTopAt(
  input: Pick<Detail3dInput, "upperColumns" | "upperSlabs" | "wallHeight">,
  point: P,
): number {
  const supportedBySlab = (input.upperSlabs ?? []).some((slab) =>
    slab.outer.length >= 3 && pointInRing(point, slab.outer) && !(slab.holes ?? []).some((hole) => hole.length >= 3 && pointInRing(point, hole)),
  );
  const supportedByColumn = (input.upperColumns ?? []).some((ring) => ring.length >= 3 && pointInRing(point, ring));
  return Math.max(0.1, Number(input.wallHeight) || DEFAULT_TOP_LEVEL_H) - (supportedBySlab || supportedByColumn ? DETAIL3D_ROOM_FINISH_M : 0);
}

/**
 * Tinggi level (m) sama dengan Model 3D: selisih MDPL ke level di atasnya
 * (memperhitungkan tumpukan lantai tipikal), tinggi tipikal untuk level
 * tipikal, dan 4 m untuk level teratas.
 */
export function levelWallHeight(levels: Array<{ id: string; mdpl: number; typicalCount?: number; typicalHeight?: number }>, levelId: string): number {
  const sorted = [...levels].sort((a, b) => a.mdpl - b.mdpl);
  let shift = 0;
  const adjusted = sorted.map((lv) => {
    const k = Math.max(1, Math.round(Number(lv.typicalCount) || 1));
    const rawH = Number(lv.typicalHeight);
    const h = Number.isFinite(rawH) && rawH > 0 ? rawH : TYPICAL_FLOOR_H;
    const base = (Number(lv.mdpl) || 0) + shift;
    shift += (k - 1) * h;
    return { id: lv.id, k, base, h };
  });
  const index = adjusted.findIndex((lv) => lv.id === levelId);
  if (index < 0) return DEFAULT_TOP_LEVEL_H;
  const current = adjusted[index]!;
  if (current.k > 1) return current.h;
  const next = adjusted[index + 1];
  return next ? Math.max(0.1, next.base - current.base) : DEFAULT_TOP_LEVEL_H;
}

/** Tinggi pintu & jendela yang muat di bawah dinding. */
export function openingHeights(wallHeight: number) {
  const h = Math.max(0.1, wallHeight);
  const doorHeight = Math.min(DETAIL3D_DOOR_HEIGHT_M, h * 0.85);
  const headHeight = Math.min(DETAIL3D_WINDOW_HEAD_M, doorHeight);
  const sillHeight = Math.min(DETAIL3D_WINDOW_SILL_M, headHeight * 0.45);
  return { doorHeight, headHeight, sillHeight };
}

// ---------- Bantu poligon ----------
const round = (n: number) => Math.round(n * 1e4) / 1e4;
type Geom = Array<Array<Array<[number, number]>>>;
const toGeom = (mp: MultiPolygon): Geom => mp.map((polygon) => polygon.map((ring) => ring.map((p) => [round(p.x), round(p.y)] as [number, number])));
const fromGeom = (mp: Geom): MultiPolygon => mp.map((polygon) => polygon.map((ring) => openRing(ring.map(([x, y]) => ({ x, y })))));

function openRing(ring: Ring): Ring {
  if (ring.length > 1) {
    const first = ring[0]!, last = ring[ring.length - 1]!;
    if (Math.abs(first.x - last.x) < 1e-9 && Math.abs(first.y - last.y) < 1e-9) return ring.slice(0, -1);
  }
  return ring;
}
function ringArea(ring: Ring): number {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}
function validRing(ring: Ring): boolean {
  return ring.length >= 3 && ring.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) && Math.abs(ringArea(ring)) > 1e-8;
}
function union(rings: Ring[]): MultiPolygon {
  const valid = rings.filter(validRing);
  if (!valid.length) return [];
  try {
    const geoms = valid.map((ring) => toGeom([[ring]])[0]!);
    return fromGeom(polygonClipping.union(geoms[0] as any, ...(geoms.slice(1) as any[])) as Geom);
  } catch {
    return valid.map((ring) => [ring]);
  }
}
/** Gabungan poligon berlubang (ring pertama = luar, sisanya lubang). */
function unionPolygons(polygons: Ring[][]): MultiPolygon {
  const valid = polygons
    .map(([outer, ...holes]) => (outer && validRing(outer) ? [outer, ...holes.filter(validRing)] : null))
    .filter((polygon): polygon is Ring[] => !!polygon);
  if (!valid.length) return [];
  try {
    const geoms = valid.map((polygon) => toGeom([polygon])[0]!);
    return fromGeom(polygonClipping.union(geoms[0] as any, ...(geoms.slice(1) as any[])) as Geom);
  } catch {
    return valid;
  }
}
function difference(subject: MultiPolygon, cut: MultiPolygon): MultiPolygon {
  if (!subject.length || !cut.length) return subject;
  try { return fromGeom(polygonClipping.difference(toGeom(subject) as any, toGeom(cut) as any) as Geom); } catch { return subject; }
}
function intersection(subject: MultiPolygon, clip: MultiPolygon): MultiPolygon {
  if (!subject.length || !clip.length) return [];
  try { return fromGeom(polygonClipping.intersection(toGeom(subject) as any, toGeom(clip) as any) as Geom); } catch { return []; }
}
function rectAlong(a: P, b: P, half: number, extendStart = 0, extendEnd = extendStart): Ring {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
  const nx = -uy, ny = ux;
  const s = { x: a.x - ux * extendStart, y: a.y - uy * extendStart };
  const e = { x: b.x + ux * extendEnd, y: b.y + uy * extendEnd };
  return [
    { x: s.x + nx * half, y: s.y + ny * half },
    { x: e.x + nx * half, y: e.y + ny * half },
    { x: e.x - nx * half, y: e.y - ny * half },
    { x: s.x - nx * half, y: s.y - ny * half },
  ];
}

type WallClass = "wall" | "concrete" | "concept" | "glass" | "railing" | "parapet";
function wallClassOf(material: EdgeMaterial): WallClass {
  if (material === "parapet") return "parapet";
  if (material.startsWith("concrete")) return "concrete";
  if (isWallBandMaterial(material)) return "wall";
  if (material === "concept") return "concept";
  if (material === "railing") return "railing";
  return "glass"; // curtain & window
}

export function buildLevelDetail3d(input: Detail3dInput, opts: { capUnderUpper?: boolean } = {}): Detail3dModel {
  const ppm = input.pxPerMeter > 0 ? input.pxPerMeter : 1;
  const levelId = input.levelId;
  const edgeAttrs = input.edgeAttrs ?? {};
  const allLines = input.lines ?? [];
  const levelLines = allLines.filter((line) => line.levelId === levelId);
  const wallHeight = Math.max(0.1, Number(input.wallHeight) || DEFAULT_TOP_LEVEL_H);
  const { doorHeight, headHeight, sillHeight } = openingHeights(wallHeight);
  const prims: Detail3dPrism[] = [];
  const push = (kind: Detail3dKind, shape: MultiPolygon, bottom: number, top: number, color?: string) => {
    if (!(top - bottom > 1e-4)) return;
    for (const polygon of shape) {
      const [outer, ...holes] = polygon;
      if (!outer || !validRing(outer)) continue;
      prims.push({ kind, outer, holes: holes.filter(validRing), bottom, top, ...(color ? { color } : {}) });
    }
  };

  // ---- Pita dinding per kelas material ----
  const bands: Record<WallClass, Ring[]> = { wall: [], concrete: [], concept: [], glass: [], railing: [], parapet: [] };
  let wallCount = 0;
  const segs = computeStraightSegments(allLines.map((l) => ({ a: l.a, b: l.b, kind: l.kind, levelId: l.levelId }))).filter((segment) => {
    const source = allLines[segment.sourceLineIndex];
    return !!source && (source.kind ?? "straight") === "straight" && segment.levelId === levelId;
  });
  for (const segment of segs) {
    const material = materialForEdgeSegment(segment, allLines, edgeAttrs);
    if (!material) continue;
    const half = WALL_THICK_MM[material] / 2000 * ppm;
    bands[wallClassOf(material)].push(wallBandPolygon(segment, half, half));
    wallCount++;
  }
  for (const line of levelLines) {
    if ((line.kind ?? "straight") === "straight") continue;
    const material = edgeMaterialForSegment(edgeAttrs, line);
    if (!material) continue;
    const half = WALL_THICK_MM[material] / 2000 * ppm;
    const ring = curveWallBand(sampleCurveLine(line), half, half);
    if (ring.length >= 3) { bands[wallClassOf(material)].push(ring); wallCount++; }
  }

  // ---- Batas puncak struktur di bawah level atas (relatif FFL) ----
  // Di bawah pelat atas: dasar pelat; tanpa pelat di atasnya: 50 mm di bawah FFL atas.
  const capRegions: Array<{ shape: MultiPolygon; top: number }> = [];
  if (opts.capUnderUpper !== false) {
    const slabsAbove = (input.upperSlabs ?? []).filter((slab) => slab.outer.length >= 3);
    const slabCover: Ring[][] = [];
    for (const slab of [...slabsAbove].sort((a, b) => normalizeFloorThicknessMm(b.thicknessMm) - normalizeFloorThicknessMm(a.thicknessMm))) {
      const shape = difference([[slab.outer, ...(slab.holes ?? []).filter((h) => h.length >= 3)]], unionPolygons(slabCover));
      if (shape.length) capRegions.push({ shape, top: wallHeight + floorSlabElevations(slab.thicknessMm).bottom });
      slabCover.push([slab.outer, ...(slab.holes ?? [])]);
    }
  }
  // Tanpa pelat di atasnya, dinding diteruskan sampai 50 mm di bawah FFL level atas.
  const slabCapTop = opts.capUnderUpper !== false ? wallHeight - DETAIL3D_UNDER_FLOOR_GAP_M : wallHeight;
  const capTopAt = (a: P, b: P) => {
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let top = slabCapTop;
    for (const region of capRegions) {
      if (region.shape.some(([outer, ...holes]) => !!outer && pointInRing(mid, outer) && !holes.some((hole) => pointInRing(mid, hole)))) top = Math.min(top, region.top);
    }
    return top;
  };

  // ---- Bukaan ----
  const wallCandidates = windowWallCandidates(levelLines, edgeAttrs);
  const depthAt = (a: P, b: P) => {
    const geometry = windowPlanGeometry({ a, b }, ppm, wallCandidates);
    return geometry ? geometry.halfDepth * 2 : 0.15 * ppm;
  };
  // Resolve the room on either face of an opening; the lower ceiling bounds shared openings.
  const ceilingAt = (a: P, b: P) => {
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    const adjacent = input.rooms.filter(room => [-0.25, 0, 0.25].some(offset => pointInRing({ x: mid.x + nx * offset * ppm, y: mid.y + ny * offset * ppm }, room.points)));
    const slabThickness = (input.upperSlabThicknessMm ?? FLOOR_THICKNESS_MM) / 1000 + FLOOR_FINISH_THICKNESS_M;
    const heights = adjacent.map(room => ceilingBottom(room.ceilingHeightM === undefined && /lift|shaft|tangga/i.test(room.name) ? null : room.ceilingHeightM, wallHeight, slabThickness)).filter((height): height is number => height !== null);
    return heights.length ? Math.min(...heights) : adjacent.length ? null : ceilingBottom(undefined, wallHeight, slabThickness);
  };
  const doorRange = (door: Detail3dInput["doors"][number]) => {
    const style = doorStyle(door.style);
    const head = style === "window-wall" ? capTopAt(door.a, door.b) : style === "floor-to-ceiling" ? ceilingAt(door.a, door.b) ?? wallHeight : doorHeight;
    return { head, leafHead: Math.min(doorHeight, head) };
  };
  const doorEntries = input.doors.map(door => ({ door, range: doorRange(door), cuts: union([rectAlong(door.a, door.b, depthAt(door.a, door.b) * 0.7)]) }));
  const doorCuts = unionPolygons(doorEntries.flatMap(entry => entry.cuts));
  const windowRange = (window: Window) => {
    const range = windowVerticalRange(window.heightType, wallHeight, doorHeight, ceilingAt(window.a, window.b));
    return { sill: range.sill, head: Math.min(range.head, capTopAt(window.a, window.b)) };
  };
  // Each opening has its own room-dependent head, including the wall above the ceiling.
  const windowCutsByType = input.windows.map((window) => {
    const range = windowRange(window);
    return { range, cuts: difference(union([rectAlong(window.a, window.b, depthAt(window.a, window.b) * 0.7)]), doorCuts) };
  });
  const windowCuts = unionPolygons(windowCutsByType.flatMap((entry) => entry.cuts));
  const openingCuts = unionPolygons([...doorCuts, ...windowCuts]);

  const shapes: Record<WallClass, MultiPolygon> = {
    concrete: union(bands.concrete),
    wall: [], concept: [], glass: [], railing: [], parapet: [],
  };
  shapes.wall = difference(union(bands.wall), shapes.concrete);
  const heavy = unionPolygons([...shapes.concrete, ...shapes.wall]);
  shapes.concept = difference(union(bands.concept), heavy);
  const solid = unionPolygons([...heavy, ...shapes.concept]);
  shapes.parapet = difference(union(bands.parapet), solid);
  shapes.glass = difference(union(bands.glass), unionPolygons([...solid, ...shapes.parapet]));
  shapes.railing = difference(union(bands.railing), unionPolygons([...solid, ...shapes.glass]));

  // ---- Kolom struktur: dari permukaan atas slab level ini ke tumpuan level atas ----
  const columnShape = union((input.columns ?? []).filter((ring) => ring.length >= 3));
  if (columnShape.length) {
    for (const cls of ["wall", "concrete", "concept", "glass", "railing", "parapet"] as const) shapes[cls] = difference(shapes[cls], columnShape);
    const columnSupportPolygons: Ring[][] = [];
    if (opts.capUnderUpper !== false) {
      for (const slab of input.upperSlabs ?? []) {
        if (slab.outer.length >= 3) columnSupportPolygons.push([slab.outer, ...(slab.holes ?? []).filter(validRing)]);
      }
      for (const ring of input.upperColumns ?? []) {
        if (validRing(ring)) columnSupportPolygons.push([ring]);
      }
    }
    const columnSupportShape = unionPolygons(columnSupportPolygons);
    const columnBase = -DETAIL3D_ROOM_FINISH_M;
    if (columnSupportShape.length) {
      push("column", intersection(columnShape, columnSupportShape), columnBase, wallHeight - DETAIL3D_ROOM_FINISH_M);
      push("column", difference(columnShape, columnSupportShape), columnBase, wallHeight);
    } else {
      // Tanpa kolom maupun slab di atas, puncak kolom mencapai FFL level berikutnya.
      push("column", columnShape, columnBase, wallHeight);
    }
  }

  // Dasar dinding berdiri di permukaan atas pelat (di bawah finishing lantai ruang).
  const wallBase = -DETAIL3D_ROOM_FINISH_M;
  const wallFootprints: Ring[][] = [];
  const pushWall = (kind: Detail3dKind, shape: MultiPolygon, top: number) => {
    if (!shape.length || !(top - wallBase > 1e-4)) return;
    push(kind, shape, wallBase, top);
    wallFootprints.push(...shape);
  };
  for (const cls of ["wall", "concrete", "concept", "glass"] as const) {
    const shape = shapes[cls];
    if (!shape.length) continue;
    pushWall(cls, difference(shape, openingCuts), wallHeight);
    for (const entry of doorEntries) push(cls, intersection(shape, entry.cuts), entry.range.head, wallHeight);
    for (const { range, cuts } of windowCutsByType) {
      if (!cuts.length) continue;
      const underWindow = intersection(shape, cuts);
      if (range.sill > 1e-4) pushWall(cls, underWindow, range.sill);
      push(cls, underWindow, range.head, wallHeight);
    }
  }
  pushWall("parapet", difference(shapes.parapet, doorCuts), DETAIL3D_PARAPET_HEIGHT_M);
  push("railing", difference(shapes.railing, doorCuts), 0, DETAIL3D_RAILING_HEIGHT_M);
  const wallFootprint = unionPolygons(wallFootprints);

  // ---- Pintu: kusen + daun (mengikuti notasi denah) ----
  const jamb = 0.05 * ppm;
  const leafT = 0.04 * ppm;
  const doorMarks: Detail3dModel["doors"] = [];
  for (const door of input.doors) {
    const { a, b } = door;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(len > 1e-6)) continue;
    const { head: openingHead, leafHead } = doorRange(door);
    const style = doorStyle(door.style);
    const dx = (b.x - a.x) / len, dy = (b.y - a.y) / len;
    const px = -dy, py = dx;
    const depth = depthAt(a, b);
    const at = (t: number) => ({ x: a.x + dx * t, y: a.y + dy * t });
    push("frame", [[rectAlong(a, at(Math.min(jamb, len / 2)), depth / 2)]], 0, openingHead);
    push("frame", [[rectAlong(at(Math.max(len - jamb, len / 2)), b, depth / 2)]], 0, openingHead);
    push("frame", [[rectAlong(a, b, depth / 2)]], leafHead - 0.05, leafHead);
    if (openingHead > leafHead + 0.0001) {
      push("glass", [[rectAlong(a, b, 0.006 * ppm)]], leafHead, openingHead);
      push("frame", [[rectAlong(a, b, depth / 2)]], openingHead - 0.05, openingHead);
    }
    const leafTop = leafHead - 0.05, leafBottom = 0.01;
    const widthPx = len;
    const leaves: Array<[P, P]> = [];
    if (door.type === "folding") {
      leaves.push(...foldingDoorSegments(door));
    } else if (door.type === "sliding") {
      const sideSign = door.nx * px + door.ny * py < 0 ? -1 : 1;
      const offset = depth / 2 + 0.06 * ppm;
      const ox = px * offset * sideSign, oy = py * offset * sideSign;
      if (door.leaves === 2) {
        const halfLeaf = widthPx / 2, shift = halfLeaf * 0.5;
        const m = at(len / 2);
        leaves.push([{ x: m.x - dx * (shift + halfLeaf) + ox, y: m.y - dy * (shift + halfLeaf) + oy }, { x: m.x - dx * shift + ox, y: m.y - dy * shift + oy }]);
        leaves.push([{ x: m.x + dx * shift + ox, y: m.y + dy * shift + oy }, { x: m.x + dx * (shift + halfLeaf) + ox, y: m.y + dy * (shift + halfLeaf) + oy }]);
      } else {
        const start = (door.slideDirection === "right" ? 1 : -1) * widthPx * 0.5;
        const s = { x: a.x + dx * start + ox, y: a.y + dy * start + oy };
        leaves.push([s, { x: s.x + dx * widthPx, y: s.y + dy * widthPx }]);
      }
    } else if (door.leaves === 2) {
      const half = widthPx / 2;
      leaves.push([a, { x: a.x + door.nx * half, y: a.y + door.ny * half }]);
      leaves.push([b, { x: b.x + door.nx * half, y: b.y + door.ny * half }]);
    } else {
      leaves.push([a, { x: a.x + door.nx * widthPx, y: a.y + door.ny * widthPx }]);
    }
    for (const [from, to] of leaves) push(style === "standard" ? "door" : "glass", [[rectAlong(from, to, (style === "standard" ? leafT : 0.012 * ppm) / 2)]], leafBottom, leafTop);
    doorMarks.push({ id: door.id ?? "", style, center: { x: (a.x + b.x) / 2 / ppm, y: (a.y + b.y) / 2 / ppm }, head: leafHead });
  }

  // ---- Jendela: kaca + kusen ----
  const windowMarks: Detail3dModel["windows"] = [];
  for (const window of input.windows) {
    const geometry = windowPlanGeometry(window, ppm, wallCandidates);
    if (!geometry) continue;
    const { sill, head } = windowRange(window);
    push("glass", [[rectAlong(window.a, window.b, 0.006 * ppm)]], sill, head);
    for (const frame of windowFramePolygons(window, ppm, wallCandidates)) push("frame", [[frame]], sill, head);
    push("frame", [[geometry.footprint]], sill, sill + 0.05);
    push("frame", [[geometry.footprint]], head - 0.05, head);
    if ((window.heightType === "floor-to-ceiling-segmented" || window.heightType === "wall-segmented") && doorHeight > sill + 0.05 && doorHeight < head - 0.05) {
      push("frame", [[geometry.footprint]], doorHeight - 0.05, doorHeight);
    }
    windowMarks.push({
      id: window.id,
      type: windowHeightType(window.heightType),
      center: { x: (window.a.x + window.b.x) / 2 / ppm, y: (window.a.y + window.b.y) / 2 / ppm },
      sill,
      head,
    });
  }

  // ---- Lantai ----
  // Lubang (void) pada alat Lantai juga melubangi lantai ruang di atasnya,
  // kecuali bagian lubang yang tertutup plat lain.
  const slabRings = (input.slabs ?? []).filter((slab) => slab.outer.length >= 3);
  const slabVoids = difference(
    union(slabRings.flatMap((slab) => slab.holes ?? [])),
    unionPolygons(slabRings.map((slab) => [slab.outer, ...(slab.holes ?? [])])),
  );
  let roomCount = 0;
  for (const room of input.rooms) {
    const name = room.name.trim().toLowerCase();
    if (name.startsWith("lahan") || name === "void" || room.points.length < 3) continue;
    push("floor", difference([[room.points]], unionPolygons([...slabVoids, ...wallFootprint])), -DETAIL3D_ROOM_FINISH_M, 0, room.color);
    roomCount++;
  }
  for (const slab of input.slabs ?? []) {
    if (slab.outer.length < 3) continue;
    const { bottom, top } = floorSlabElevations(slab.thicknessMm);
    push("slab", [[slab.outer, ...(slab.holes ?? []).filter((h) => h.length >= 3)]], bottom, top);
  }

  // ---- Puncak dinding berhenti di dasar pelat atas (atau di bawah finishing atas) ----
  if (opts.capUnderUpper !== false) {
    const ordered = [...capRegions].sort((a, b) => a.top - b.top);
    const capped: Detail3dPrism[] = [];
    for (const source of prims) {
      const prism = CAPPED_KINDS.has(source.kind) ? { ...source, top: Math.min(source.top, slabCapTop) } : source;
      if (!(prism.top - prism.bottom > 1e-4)) continue;
      if (!CAPPED_KINDS.has(prism.kind) || prism.top < (ordered[0]?.top ?? wallHeight) + 1e-4) { capped.push(prism); continue; }
      let remaining: MultiPolygon = [[prism.outer, ...prism.holes]];
      const add = (parts: MultiPolygon, top: number) => {
        if (!(top - prism.bottom > 1e-4)) return;
        for (const [outer, ...holes] of parts) if (outer && validRing(outer)) capped.push({ ...prism, outer, holes: holes.filter(validRing), top });
      };
      for (const region of ordered) {
        if (!remaining.length) break;
        if (region.top >= prism.top - 1e-4) continue;
        const inside = intersection(remaining, region.shape);
        if (!inside.length) continue;
        add(inside, region.top);
        remaining = difference(remaining, region.shape);
      }
      add(remaining, prism.top);
    }
    prims.length = 0;
    prims.push(...capped);
  }

  // ---- px → meter ----
  const toM = (ring: Ring) => ring.map((p) => ({ x: p.x / ppm, y: p.y / ppm }));
  const prisms = prims.map((prism) => ({ ...prism, outer: toM(prism.outer), holes: prism.holes.map(toM) }));
  for (const stair of input.stairs ?? []) {
    prisms.push(...section3dStairs(stair.surfaces, stair.heightM, ppm));
  }
  prisms.push(...cladingPrisms(input.clading ?? [], ppm, 0));
  prisms.push(...roofPrisms(input.roofs ?? [], ppm));
  let bounds: Detail3dModel["bounds"] = null;
  for (const prism of prisms) {
    for (const p of prism.outer) {
      if (!bounds) bounds = { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y };
      else {
        bounds.minX = Math.min(bounds.minX, p.x); bounds.minY = Math.min(bounds.minY, p.y);
        bounds.maxX = Math.max(bounds.maxX, p.x); bounds.maxY = Math.max(bounds.maxY, p.y);
      }
    }
  }
  return {
    prisms,
    wallHeight: Math.max(wallHeight, ...prisms.filter(p => p.roofId).map(p => p.top)),
    doorHeight,
    sillHeight,
    headHeight,
    counts: { walls: wallCount, doors: input.doors.length, windows: input.windows.length, rooms: roomCount, columns: (input.columns ?? []).filter((ring) => ring.length >= 3).length },
    windows: windowMarks,
    doors: doorMarks,
    rooms: input.rooms.filter(room => room.id && room.points.length >= 3 && !room.name.toLowerCase().startsWith("lahan") && room.name.toLowerCase() !== "void").map(room => ({ id: room.id ?? "", name: room.name, ...(room.ceilingHeightM !== undefined ? { ceilingHeightM: room.ceilingHeightM } : {}), center: roomLabelPoint(room.points.map(p => ({ x: p.x / ppm, y: p.y / ppm }))), height: ceilingBottom(room.ceilingHeightM, wallHeight) ?? wallHeight })),
    bounds,
  };
}

/** Tapak kolom struktur (px) dari grid aktif yang berlaku di level ini — sama dengan Slide Detail & DXF. */
export function detail3dColumnRings(
  grids: StructuralGrid[],
  levelId: string,
  levels: Array<{ id: string; mdpl: number }>,
  pxPerMeter: number,
): Ring[] {
  const level = levels.find((candidate) => candidate.id === levelId);
  if (!level) return [];
  const out: Ring[] = [];
  for (const grid of grids) {
    if (!levelInRange(grid, level, levels)) continue;
    const { spansX, spansY } = spansForLevel(grid, levelId);
    const size = (Number(grid.colSizeCm) || 0) / 100 * pxPerMeter;
    if (!(size > 0)) continue;
    const angle = (Number(grid.rotation) || 0) * Math.PI / 180;
    for (const cp of gridColumnPoints(grid, levelId, spansX, spansY)) {
      out.push(columnFootprintPolygon(gridLocalToWorld(grid, cp.mx, cp.my, pxPerMeter), size, angle, grid.colShape));
    }
  }
  return out;
}

type Detail3dSketchLike = {
  lines?: Detail3dLine[];
  edgeAttrs?: Record<string, EdgeMaterial>;
  layers?: Array<{ id?: string; name: string; points: P[]; color?: string; levelId?: string; hidden?: boolean; areaM2?: number; ceilingHeightM?: CeilingHeight }>;
  levels?: Array<{ id: string; mdpl: number; typicalCount?: number; typicalHeight?: number }>;
  floors?: Array<{ levelId: string; outer: P[]; holes?: P[][]; thicknessMm: number }>;
  stairs?: unknown[];
  doors?: unknown[];
  windows?: unknown[];
  structuralGrid?: StructuralGrid;
  structuralGridExtras?: StructuralGrid[];
  clading?: unknown[];
  roofs?: Roof[];
};

export function detail3dRoomColor(room: { name: string; color?: string }): string {
  return solidColorForRoomName(room.name,
    room.color?.replace(/rgba?\(([^)]+)\)/, (_, body: string) => {
      const parts = body.split(",").map((part) => part.trim());
      return `rgb(${parts[0]}, ${parts[1]}, ${parts[2]})`;
    }) || "#e85d3a");
}

/** Satu sumber input Detail 3D untuk halaman Model 3D dan slide Presentasi. */
export function detail3dInputForSketch(sketch: Detail3dSketchLike, levelId: string, pxPerMeter: number): Detail3dInput {
  const levels = (sketch.levels ?? []).map((lv) => ({ ...lv, mdpl: Number(lv.mdpl) || 0 }));
  const doors = normalizeDoors(sketch.doors ?? []);
  const windows = normalizeWindows(sketch.windows ?? []);
  const rawWindowIds = new Set((sketch.windows ?? []).flatMap((raw) => {
    const id = (raw as { id?: unknown } | null)?.id;
    return typeof id === "string" && id ? [id] : [];
  }));
  let shift = 0;
  const elevations = [...levels].sort((a, b) => a.mdpl - b.mdpl).map((lv) => {
    const height = Number(lv.typicalHeight) > 0 ? Number(lv.typicalHeight) : TYPICAL_FLOOR_H;
    const copies = Math.max(1, Math.round(Number(lv.typicalCount) || 1));
    const base = lv.mdpl + shift;
    shift += (copies - 1) * height;
    return { id: lv.id, base, height, copies };
  });
  const stairs = normalizeStairs(sketch.stairs ?? [], new Set(levels.map((lv) => lv.id)))
    .filter((stair) => stair.levelId === levelId)
    .flatMap((stair) => {
      const from = elevations.find((lv) => lv.id === stair.levelId);
      const to = elevations.find((lv) => lv.id === stair.toLevelId);
      if (!from || !to) return [];
      const heightM = from.copies > 1 ? from.height : to.base - from.base;
      return heightM > 0.1 ? [{ surfaces: stairPlanGeometry(stair, pxPerMeter).sectionSurfaces, heightM }] : [];
    });
  const currentIndex = elevations.findIndex(level => level.id === levelId);
  const currentLevel = elevations[currentIndex];
  const aboveLevelId = currentLevel && currentLevel.copies > 1 ? levelId : elevations[currentIndex + 1]?.id;
  const structuralGrids = collectGrids(sketch.structuralGrid, sketch.structuralGridExtras);
  const upperSlabs = (sketch.floors ?? []).filter(floor => floor.levelId === aboveLevelId);
  const upperSlabThicknessMm = upperSlabs.length
    ? Math.max(...upperSlabs.map(floor => normalizeFloorThicknessMm(floor.thicknessMm)))
    : FLOOR_THICKNESS_MM;
  return {
    pxPerMeter,
    levelId,
    stairs,
    lines: Array.isArray(sketch.lines) ? sketch.lines : [],
    edgeAttrs: sketch.edgeAttrs ?? {},
    rooms: (sketch.layers ?? [])
      .filter((ly) => ly.levelId === levelId && !ly.hidden)
      .map((ly) => ({ ...(ly.id ? { id: ly.id } : {}), name: ly.name, points: ly.points, color: detail3dRoomColor(ly), ...(Number.isFinite(ly.areaM2) ? { areaM2: ly.areaM2 } : {}), ...(ly.ceilingHeightM !== undefined ? { ceilingHeightM: ly.ceilingHeightM } : {}) })),
    slabs: (sketch.floors ?? []).filter((f) => f.levelId === levelId).map((f) => ({ outer: f.outer, ...(f.holes ? { holes: f.holes } : {}), thicknessMm: f.thicknessMm })),
    columns: detail3dColumnRings(structuralGrids, levelId, levels, pxPerMeter),
    upperColumns: aboveLevelId ? detail3dColumnRings(structuralGrids, aboveLevelId, levels, pxPerMeter) : [],
    // Tanpa id acak dari normalisasi agar model tidak dibangun ulang tiap muat ulang.
    doors: doors.filter((d) => d.levelId === levelId),
    // Id jendela tersimpan dipertahankan (untuk edit tipe di Detail 3D); id acak hasil normalisasi dikosongkan.
    windows: windows.filter((w) => w.levelId === levelId).map((w) => ({ ...w, id: rawWindowIds.has(w.id) ? w.id : "" })),
    wallHeight: levelWallHeight(levels, levelId),
    upperFootprint: upperFootprintFor(sketch, levelId, elevations),
    upperSlabThicknessMm,
    upperSlabs: upperSlabs.filter(floor => floor.outer.length >= 3).map(floor => ({ outer: floor.outer, ...(floor.holes ? { holes: floor.holes } : {}), thicknessMm: floor.thicknessMm })),
    roofs: normalizeRoofs(sketch.roofs, new Set(levels.map(lv => lv.id)), levelId).filter(roof => roof.levelId === levelId),
    clading: normalizeClading(sketch.clading).filter((item) => item.levelId === levelId),
  };
}

/** Tapak lantai (ruang + plat) level tepat di atas; salinan tipikal ditutup lantainya sendiri. */
function upperFootprintFor(sketch: Detail3dSketchLike, levelId: string, elevations: Array<{ id: string; copies: number }>): Ring[][] {
  const index = elevations.findIndex((lv) => lv.id === levelId);
  if (index < 0) return [];
  const ids = new Set<string>();
  if (elevations[index]!.copies > 1) ids.add(levelId);
  const next = elevations[index + 1];
  if (next) ids.add(next.id);
  const rooms = (sketch.layers ?? []).filter((ly) => !!ly.levelId && ids.has(ly.levelId) && !ly.hidden && ly.points.length >= 3 && ly.name.trim().toLowerCase() !== "void").map((ly) => [ly.points]);
  const slabs = (sketch.floors ?? []).filter((f) => ids.has(f.levelId) && f.outer.length >= 3).map((f) => [f.outer, ...(f.holes ?? []).filter((h) => h.length >= 3)]);
  return [...rooms, ...slabs];
}

/** Ruang yang diberi nomor pada slide aksonometri (urutan sama dengan legenda). */
export function detail3dLegendRooms(input: Detail3dInput) {
  return input.rooms
    .filter((room) => {
      const name = room.name.trim().toLowerCase();
      return !name.startsWith("lahan") && name !== "void" && room.points.length >= 3;
    })
    .map((room, index) => ({
      id: room.id ?? `room-${index}`,
      name: room.name,
      areaM2: Number(room.areaM2) || 0,
      /** Titik label dalam meter. */
      center: roomLabelPoint(room.points.map((p) => ({ x: p.x / input.pxPerMeter, y: p.y / input.pxPerMeter }))),
    }));
}

function pointInRing(p: P, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y + 1e-12) + a.x) inside = !inside;
  }
  return inside;
}

/** Titik label di dalam ruang: centroid luas, atau tengah potongan horizontal terlebar bila centroid jatuh di luar. */
export function roomLabelPoint(ring: Ring): P {
  const area = ringArea(ring);
  let cx = 0, cy = 0;
  if (Math.abs(area) > 1e-9) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
      const f = a.x * b.y - b.x * a.y;
      cx += (a.x + b.x) * f; cy += (a.y + b.y) * f;
    }
    cx /= 6 * area; cy /= 6 * area;
  } else {
    cx = ring.reduce((s, p) => s + p.x, 0) / Math.max(1, ring.length);
    cy = ring.reduce((s, p) => s + p.y, 0) / Math.max(1, ring.length);
  }
  const c = { x: cx, y: cy };
  if (pointInRing(c, ring)) return c;
  const ys = ring.map((p) => p.y);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  let best: { p: P; w: number } | null = null;
  for (let k = 1; k < 20; k++) {
    const y = minY + (maxY - minY) * (k / 20);
    const xs: number[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
      if ((a.y > y) !== (b.y > y)) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
    }
    xs.sort((m, n) => m - n);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const w = xs[i + 1]! - xs[i]!;
      if (!best || w > best.w) best = { p: { x: (xs[i]! + xs[i + 1]!) / 2, y }, w };
    }
  }
  return best?.p ?? c;
}

/**
 * Detail 3D full: semua level (termasuk salinan tipikal) ditumpuk pada
 * elevasi sebenarnya menjadi satu bangunan utuh. Elevasi relatif ke level terendah.
 */
export function detail3dFloorChoices(levels: Array<{ id: string; name?: string; mdpl: number; typicalCount?: number; typicalHeight?: number }>) {
  const sorted = [...levels].sort((a, b) => a.mdpl - b.mdpl);
  const base0 = Number(sorted[0]?.mdpl) || 0;
  let shift = 0;
  return sorted.flatMap(level => {
    const copies = Math.max(1, Math.round(Number(level.typicalCount) || 1));
    const height = Number(level.typicalHeight) > 0 ? Number(level.typicalHeight) : TYPICAL_FLOOR_H;
    const base = (Number(level.mdpl) || 0) + shift - base0;
    shift += (copies - 1) * height;
    return Array.from({ length: copies }, (_, copy) => ({ id: `${level.id}:${copy}`, name: copies > 1 ? `${level.name ?? level.id} · ${copy + 1}` : level.name ?? level.id, elevationM: base + copy * height }));
  });
}

/** Lantai acuan kamera Full: level berisi ruang "Lahan", lalu "Lantai Dasar", MDPL 0, atau level terbawah. */
export function fullDetail3dCameraFloorElevation(levels: Array<{ id: string; name?: string; mdpl: number; typicalCount?: number; typicalHeight?: number }>, layers: Array<{ name?: string; levelId?: string }> = []): number {
  const sorted = [...levels].sort((a, b) => a.mdpl - b.mdpl);
  const lahanLevelIds = new Set(layers.filter(layer => (layer.name ?? "").trim().toLowerCase().startsWith("lahan")).map(layer => layer.levelId));
  const level = sorted.find(lv => lahanLevelIds.has(lv.id) || (lv.name ?? "").trim().toLowerCase().includes("lahan"))
    ?? sorted.find(lv => (lv.name ?? "").trim().toLowerCase() === "lantai dasar")
    ?? sorted.find(lv => Math.abs(Number(lv.mdpl) || 0) <= 0.0001)
    ?? sorted[0];
  return detail3dFloorChoices(sorted).find(floor => floor.id === `${level?.id}:0`)?.elevationM ?? 0;
}

export function buildFullDetail3d(sketch: Detail3dSketchLike, pxPerMeter: number, opts: { hiddenFloorIds?: ReadonlySet<string>; extra?: (input: Detail3dInput, model: Detail3dModel) => Detail3dPrism[] } = {}): Detail3dModel {
  const levels = [...(sketch.levels ?? [])].map((lv) => ({ ...lv, mdpl: Number(lv.mdpl) || 0 })).sort((a, b) => a.mdpl - b.mdpl);
  const prisms: Detail3dPrism[] = [];
  const windows: Detail3dModel["windows"] = [];
  const doors: Detail3dModel["doors"] = [];
  const rooms: Detail3dModel["rooms"] = [];
  const counts = { walls: 0, doors: 0, windows: 0, rooms: 0, columns: 0 };
  let bounds: Detail3dModel["bounds"] = null;
  let shift = 0;
  let topM = 0;
  const base0 = levels[0]?.mdpl ?? 0;
  for (const lv of levels) {
    const height = Number(lv.typicalHeight) > 0 ? Number(lv.typicalHeight) : TYPICAL_FLOOR_H;
    const copies = Math.max(1, Math.round(Number(lv.typicalCount) || 1));
    const base = lv.mdpl + shift - base0;
    shift += (copies - 1) * height;
    const levelInput = detail3dInputForSketch(sketch, lv.id, pxPerMeter);
    const built = buildLevelDetail3d(levelInput);
    if (!built.prisms.length) continue;
    const model = opts.extra ? { ...built, prisms: [...built.prisms, ...opts.extra(levelInput, built)] } : built;
    for (let c = 0; c < copies; c++) {
      const dz = base + c * height;
      topM = Math.max(topM, dz + model.wallHeight);
      if (opts.hiddenFloorIds?.has(`${lv.id}:${c}`)) continue;
      for (const p of model.prisms) {
        // Clading hanya ada pada level penempatannya, tidak ikut salinan tipikal.
        if (c > 0 && (p.cladingId || p.roofId)) continue;
        prisms.push({ ...p, bottom: p.bottom + dz, top: p.top + dz, ...(p.soffit ? { soffit: { ...p.soffit, h0: p.soffit.h0 + dz, min: p.soffit.min + dz } } : {}) });
      }
      if (c === 0) for (const w of model.windows) windows.push({ ...w, sill: w.sill + dz, head: w.head + dz });
      if (c === 0) {
        for (const d of model.doors) doors.push({ ...d, head: d.head + dz });
        for (const room of model.rooms) rooms.push({ ...room, height: room.height + dz });
      }
      counts.walls += model.counts.walls; counts.doors += model.counts.doors; counts.windows += model.counts.windows;
      counts.rooms += model.counts.rooms; counts.columns += model.counts.columns;
      topM = Math.max(topM, dz + model.wallHeight);
    }
    const b = model.bounds;
    if (b) bounds = bounds
      ? { minX: Math.min(bounds.minX, b.minX), minY: Math.min(bounds.minY, b.minY), maxX: Math.max(bounds.maxX, b.maxX), maxY: Math.max(bounds.maxY, b.maxY) }
      : { ...b };
  }
  const oh = openingHeights(DEFAULT_TOP_LEVEL_H);
  return { prisms, wallHeight: topM, ...oh, counts, windows, doors, rooms, bounds };
}

import { buildLevelDetail3d, detail3dInputForSketch, type Detail3dKind, type Detail3dPrism } from "./level-detail-3d";
import { clipPrismsToSection, mergeCutFaces, section3dBeams, section3dCeilings, section3dFloors, section3dFrame, sectionCoords, sectionCutFaces, type Section3dFrame, type Section3dCutFace } from "./section-3d";
import { axisPositions, collectGrids, gridWorldToLocal, xAxisLabelAt, yAxisLabelAt, type StructuralGrid } from "./structural-grid";
import { sectionVisibleLines } from "./section-visibility";
import { boxOutline, CLADING_FRAME_M, type Clading } from "./clading";
import { normalizeExistingLevelM } from "./existing-level";
import { sectionSoilPolygons } from "./section-soil";

type Point = { x: number; y: number };
export type DetailSectionCut = { p1: Point; p2: Point; label?: string; showDetailSlide?: boolean };
export type DetailSectionSketch = Omit<Parameters<typeof detail3dInputForSketch>[0], "levels"> & {
  levels?: Array<{ id: string; name?: string; mdpl: number; typicalCount?: number; typicalHeight?: number }>;
  /** Elevasi tanah eksisting relatif terhadap datum lantai dasar (m). */
  existingLevelM?: number;
};
export const detailSectionEnabled = (cut: DetailSectionCut) => cut.showDetailSlide === true;

/** Ground-floor datum, independent of the site's absolute elevation. */
export function detailSectionFloorDatum(floors: Array<{ name: string; base: number }>) {
  const ground = floors.find(floor => /lantai\s*dasar|ground/i.test(floor.name));
  return ground?.base ?? [...floors].sort((a, b) => Math.abs(a.base) - Math.abs(b.base))[0]?.base ?? 0;
}

export const detailSectionElevation = (height: number, datum: number) => Math.round((height - datum) * 1000) / 1000;
export const formatSectionElevation = (height: number) => `${height < 0 ? "−" : "+"}${Math.abs(height).toFixed(3)}`;

/** Intersect the section with grid axes in the grid's rotated local frame. */
export function detailSectionGridHits(grids: StructuralGrid[], cut: DetailSectionCut, ppm: number) {
  const length = Math.hypot(cut.p2.x - cut.p1.x, cut.p2.y - cut.p1.y) / ppm;
  const hits: Array<{ s: number; label: string; key: string }> = [];
  grids.forEach((grid, gi) => {
    const a = gridWorldToLocal(grid, cut.p1, ppm), b = gridWorldToLocal(grid, cut.p2, ppm);
    const add = (axis: "x" | "y", positions: number[]) => positions.forEach((v, i) => {
      if ((i === 0 && (axis === "x" ? grid.hideBubbleStartX : grid.hideBubbleStartY)) || (i === positions.length - 1 && (axis === "x" ? grid.hideBubbleEndX : grid.hideBubbleEndY))) return;
      const delta = b[axis] - a[axis];
      if (Math.abs(delta) < 1e-8) return;
      const t = (v - a[axis]) / delta;
      if (t < 0 || t > 1) return;
      hits.push({ s: t * length, label: axis === "x" ? xAxisLabelAt(i, grid.labelOffsetX ?? 0) : yAxisLabelAt(i, grid.labelOffsetY ?? 0), key: `${gi}-${axis}-${i}` });
    });
    add("x", axisPositions(grid.spansX));
    if (!grid.lineOnly) add("y", axisPositions(grid.spansY));
  });
  return hits.sort((a, b) => a.s - b.s).filter((hit, i, all) => i === 0 || Math.abs(hit.s - (all[i - 1]?.s ?? 0)) > 0.001);
}

export const DETAIL_SECTION_CLADING_FRAME_DEPTH_M = 1;
export const DETAIL_SECTION_CEILING_FRAME_DEPTH_M = 2;

/** Batas kedalaman proyeksi per jenis rangka; jenis lain tanpa batas kedalaman. */
const FRAME_DEPTH_M: Partial<Record<Detail3dKind, number>> = {
  cladingFrame: DETAIL_SECTION_CLADING_FRAME_DEPTH_M,
  ceilingFrame: DETAIL_SECTION_CEILING_FRAME_DEPTH_M,
};

/** Batasi hanya proyeksi rangka; selubung, papan plafon dan jenis lain tetap digambar tanpa batas kedalaman. */
export function limitDetailSectionFrames(prisms: Detail3dPrism[], frame: Section3dFrame): Detail3dPrism[] {
  const depthFrames = new Map<number, Section3dFrame>();
  for (const depth of Object.values(FRAME_DEPTH_M)) {
    if (depth === undefined || depthFrames.has(depth)) continue;
    depthFrames.set(depth, {
      ...frame,
      a: { x: frame.a.x + frame.n.x * depth, y: frame.a.y + frame.n.y * depth },
      n: { x: -frame.n.x, y: -frame.n.y },
    });
  }
  return prisms.flatMap(prism => {
    const depth = FRAME_DEPTH_M[prism.kind];
    if (depth === undefined) return [prism];
    const depths = prism.outer.map(point => sectionCoords(frame, point).d);
    if (depths.every(d => d <= depth)) return [prism];
    if (depths.every(d => d >= depth)) return [];
    const depthFrame = depthFrames.get(depth);
    return depthFrame ? clipPrismsToSection([prism], depthFrame) : [];
  });
}

type DetailSectionResult = ReturnType<typeof computeDetailSection>;
const sectionCache = new WeakMap<object, Map<string, DetailSectionResult>>();

/** Connect the outer top/bottom corners of cut hollow rails within one clading span. */
export function detailSectionCladingLinks(faces: Section3dCutFace[], spans: Section3dCutFace[]) {
  const eps = 1e-6;
  const lines = new Map<string, { a: { s: number; h: number }; b: { s: number; h: number } }>();
  for (const span of spans) {
    const rails = faces.filter(face => face.kind === "cladingFrame" && face.top - face.bottom <= CLADING_FRAME_M + eps && face.bottom >= span.bottom - eps && face.top <= span.top + eps && face.s1 > span.s0 + eps && face.s0 < span.s1 - eps);
    const bands: Array<{ bottom: number; top: number; faces: Section3dCutFace[] }> = [];
    for (const face of rails.sort((a, b) => a.bottom - b.bottom)) {
      const last = bands[bands.length - 1];
      if (last && face.bottom <= last.top + eps) { last.top = Math.max(last.top, face.top); last.faces.push(face); }
      else bands.push({ bottom: face.bottom, top: face.top, faces: [face] });
    }
    for (const band of bands) {
      const intervals: Array<[number, number]> = [];
      for (const face of band.faces.sort((a, b) => a.s0 - b.s0)) {
        const s0 = Math.max(span.s0, face.s0), s1 = Math.min(span.s1, face.s1);
        const last = intervals[intervals.length - 1];
        if (last && s0 <= last[1] + eps) last[1] = Math.max(last[1], s1);
        else intervals.push([s0, s1]);
      }
      for (let i = 1; i < intervals.length; i++) {
        const previous = intervals[i - 1], next = intervals[i];
        if (!previous || !next || next[0] - previous[1] <= eps) continue;
        for (const h of [band.bottom, band.top]) {
          const a = { s: previous[1], h }, b = { s: next[0], h };
          lines.set(`${a.s.toFixed(6)}|${b.s.toFixed(6)}|${h.toFixed(6)}`, { a, b });
        }
      }
    }
  }
  return [...lines.values()];
}

/** Cached per sketch object and cut, so slide switches, fullscreen and exports reuse results. */
export function buildDetailSection(sketch: DetailSectionSketch, cut: DetailSectionCut, ppm: number): DetailSectionResult {
  const key = `${ppm}|${cut.p1.x},${cut.p1.y}|${cut.p2.x},${cut.p2.y}|${normalizeExistingLevelM(sketch.existingLevelM)}`;
  let perSketch = sectionCache.get(sketch);
  if (!perSketch) { perSketch = new Map(); sectionCache.set(sketch, perSketch); }
  const hit = perSketch.get(key);
  if (hit !== undefined) return hit;
  const result = computeDetailSection(sketch, cut, ppm);
  if (perSketch.size > 32) perSketch.clear();
  perSketch.set(key, result);
  return result;
}

function computeDetailSection(sketch: DetailSectionSketch, cut: DetailSectionCut, ppm: number) {
  const frame = section3dFrame(cut.p1, cut.p2, ppm);
  if (!frame) return null;
  const levels = (sketch.levels ?? []).map(lv => ({ ...lv, name: lv.name ?? lv.id }));
  const floors = section3dFloors(levels);
  const datum = detailSectionFloorDatum(floors);
  const existingLevel = datum + normalizeExistingLevelM(sketch.existingLevelM);
  const grids = collectGrids(sketch.structuralGrid, sketch.structuralGridExtras);
  const slabs = sketch.floors ?? [];
  const prisms: Detail3dPrism[] = [];
  const ceilingDimensions: Array<{ s: number; base: number; head: number }> = [];
  const rooms: Array<{ key: string; name: string; s0: number; s1: number; base: number; ffl: number }> = [];
  // Typical copies share level geometry; build each (level, storey height) once and reuse it.
  const levelCache = new Map<string, { input: ReturnType<typeof detail3dInputForSketch>; ceilings: Detail3dPrism[]; parts: Detail3dPrism[]; ceilingFaces: ReturnType<typeof sectionCutFaces> }>();
  floors.forEach((floor, index) => {
    const next = floors[index + 1];
    const cacheKey = `${floor.levelId}|${next?.levelId ?? ""}|${next ? next.base - floor.base : ""}`;
    let level = levelCache.get(cacheKey);
    if (!level) {
      const input = detail3dInputForSketch(sketch, floor.levelId, ppm);
      const ceilings = next ? section3dCeilings(input.rooms, slabs.filter(s => s.levelId === next.levelId), ppm, next.base - floor.base) : [];
      const parts = clipPrismsToSection([...buildLevelDetail3d(input, { capUnderUpper: true }).prisms, ...section3dBeams(slabs.filter(s => s.levelId === floor.levelId), grids, ppm), ...ceilings], frame);
      level = { input, ceilings, parts, ceilingFaces: sectionCutFaces(clipPrismsToSection(ceilings.filter(p => p.kind === "ceiling"), frame), frame) };
      levelCache.set(cacheKey, level);
    }
    const { input, parts } = level;
    for (const [roomIndex, room] of input.rooms.entries()) {
      if (room.points.length < 3 || /^(lahan|void)/i.test(room.name)) continue;
      const roomPrism: Detail3dPrism = { kind: "floor", outer: room.points.map(p => ({ x: p.x / ppm, y: p.y / ppm })), holes: [], bottom: 0, top: 0.01 };
      for (const [partIndex, face] of sectionCutFaces(clipPrismsToSection([roomPrism], frame), frame).entries()) {
        const s0 = Math.max(0, face.s0), s1 = Math.min(frame.length, face.s1);
        if (s1 - s0 < 0.1) continue;
        rooms.push({ key: `${floor.key}-${roomIndex}-${partIndex}`, name: room.name, s0, s1, base: floor.base, ffl: detailSectionElevation(floor.base, datum) });
      }
    }
    for (const face of level.ceilingFaces) {
      ceilingDimensions.push({ s: (face.s0 + face.s1) / 2, base: floor.base, head: floor.base + face.bottom });
    }
    for (const p of parts) {
      if (floor.copy > 0 && (p.cladingId || p.roofId)) continue;
      prisms.push({ ...p, bottom: p.bottom + floor.base, top: p.top + floor.base, ...(p.soffit ? { soffit: { ...p.soffit, h0: p.soffit.h0 + floor.base, min: p.soffit.min + floor.base } } : {}) });
    }
  });
  const clipped = limitDetailSectionFrames(prisms, frame); // already clipped at the cut plane per level
  const faces = sectionCutFaces(clipped, frame);
  // Scope links to each physical box intersection, never across independent clading items.
  const cladingSpans = floors.filter(floor => floor.copy === 0).flatMap(floor => ((sketch.clading ?? []) as Clading[]).filter(item => item.levelId === floor.levelId && item.entity !== "object3d").flatMap(item => item.boxes.flatMap(box => sectionCutFaces(clipPrismsToSection([{
    kind: "clading", outer: boxOutline(box).map(p => ({ x: p.x / ppm, y: p.y / ppm })), holes: [], bottom: floor.base + box.min.z, top: floor.base + box.max.z,
  }], frame), frame))));
  const cladingLinks = detailSectionCladingLinks(faces, cladingSpans);
  const groups = detailSectionGroups(faces);
  const beyond = clipped.map(p => {
    const ss = p.outer.map(q => sectionCoords(frame, q).s);
    return { kind: p.kind, s0: Math.min(...ss), s1: Math.max(...ss), bottom: p.bottom, top: p.top };
  });
  const visibleLines = sectionVisibleLines(clipped, frame);
  const points = [...visibleLines.flatMap(line => [line.a, line.b]), ...groups.flatMap(group => group.polygons.flatMap(poly => poly.flat()))];
  const buildingMinS = points.length ? Math.min(...points.map(p => p.s)) : 0;
  const buildingMaxS = points.length ? Math.max(...points.map(p => p.s)) : frame.length;
  const buildingMinH = points.length ? Math.min(...points.map(p => p.h)) : 0;
  const buildingMaxH = points.length ? Math.max(...points.map(p => p.h)) : 3;
  const roomFaces = rooms.map(room => ({ s0: room.s0, s1: room.s1, bottom: room.base, top: floors.find(floor => floor.base === room.base)?.height ? room.base + (floors.find(floor => floor.base === room.base)?.height ?? 3) : room.base + 3 }));
  const soil = sectionSoilPolygons(mergeCutFaces(faces), mergeCutFaces(roomFaces), existingLevel);
  const soilS0 = soil.s0, soilS1 = soil.s1, soilBottom = soil.bottom;
  // Perluas hanya kanvas untuk garis/tanah; label dan dimensi tetap memakai batas bangunan.
  const minS = soilS0, maxS = soilS1;
  const minH = Math.min(buildingMinH, soilBottom), maxH = Math.max(buildingMaxH, existingLevel);
  return { soil: soil.polygons, soilSurface: soil.surface, groups, beyond, visibleLines, cladingLinks, floors, rooms, datum, existingLevel, soilBottom, soilS0, soilS1, buildingMinS, buildingMaxS, buildingMinH, buildingMaxH, ceilingDimensions, grids: detailSectionGridHits(grids, cut, ppm).filter(hit => hit.s >= buildingMinS - 0.01 && hit.s <= buildingMaxS + 0.01), minS, maxS, minH, maxH };
}

/** Canonical cut material: adjoining parts of one material share a single silhouette. */
export function detailSectionMaterial(kind: Detail3dKind): Detail3dKind {
  if (["wall", "concept", "parapet"].includes(kind)) return "wall";
  if (["concrete", "column", "slab", "stair"].includes(kind)) return "concrete";
  return kind;
}

/** Union adjoining faces per material so their meeting edges are not stroked. */
export function detailSectionGroups(faces: Section3dCutFace[]) {
  const materials = [...new Set(faces.map(face => detailSectionMaterial(face.kind)))];
  return materials.map(kind => ({
    kind,
    polygons: mergeCutFaces(faces.filter(face => detailSectionMaterial(face.kind) === kind)),
  }));
}

export function detailSectionHatch(kind: Detail3dKind): "wall" | "concrete" | "finish" | null {
  const material = detailSectionMaterial(kind);
  if (material === "wall") return "wall";
  if (material === "concrete") return "concrete";
  if (material === "floor") return "finish";
  return null;
}
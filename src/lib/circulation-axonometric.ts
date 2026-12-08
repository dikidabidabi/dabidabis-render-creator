import polygonClipping from "polygon-clipping";
import { buildLevelDetail3d, type Detail3dInput, type Detail3dModel, type Detail3dPrism } from "./level-detail-3d";
import { buildVerticalLinks, type VerticalNode } from "./vertical-circulation";
import { wallBandPolygon } from "./wall-materials";

type P = { x: number; y: number };
export type CirculationLevel = { id: string; name: string; mdpl: number; typicalCount?: number; typicalHeight?: number; input: Detail3dInput };
export const CIRCULATION_CONTEXT_HEIGHT_M = 2;
export const CIRCULATION_CONTEXT_OPACITY = 0.5;
export const CIRCULATION_LINK_OPACITY = 0.5;
export const CIRCULATION_MAX_OVERLAP = 0.05;
export function isCirculationRoom(name: string): boolean { return /tangga|lift|ssl|koridor|lobby/i.test(name); }
export function isVerticalCirculationRoom(name: string): boolean { return /tangga|lift/i.test(name); }
type Polygon = polygonClipping.Polygon;
const ring = (points: P[]): polygonClipping.Ring => points.map(p => [p.x, p.y]);
const shape = (prism: Detail3dPrism): Polygon => [ring(prism.outer), ...prism.holes.map(ring)];
const points = (r: polygonClipping.Ring): P[] => {
  const out = r.map(([x, y]) => ({ x, y }));
  const first = out[0], last = out.at(-1);
  if (first && last && first.x === last.x && first.y === last.y) out.pop();
  return out;
};
const round = (v: number) => Math.round(v * 1e6) / 1e6;
const roundPolygon = (polygon: Polygon): Polygon => polygon.map(r => r.map(([x, y]) => [round(x), round(y)] as [number, number]));
function safeUnion(shapes: Polygon[]): polygonClipping.MultiPolygon {
  if (!shapes.length) return [];
  const rounded = shapes.map(roundPolygon);
  try {
    return polygonClipping.union(rounded[0] ?? [], ...rounded.slice(1));
  } catch {
    // Satukan satu per satu dan lewati bentuk yang tidak valid.
    let out: polygonClipping.MultiPolygon = [];
    for (const shape of rounded) {
      try { out = out.length ? polygonClipping.union(out, shape) : [shape]; } catch { /* lewati */ }
    }
    return out;
  }
}
const centroid = (pts: P[]): P => ({ x: pts.reduce((s, p) => s + p.x, 0) / Math.max(1, pts.length), y: pts.reduce((s, p) => s + p.y, 0) / Math.max(1, pts.length) });
function inRing(p: P, r: polygonClipping.Ring): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if (!a || !b) continue;
    if ((a[1] > p.y) !== (b[1] > p.y) && p.x < ((b[0] - a[0]) * (p.y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
const insideMask = (p: P, mask: polygonClipping.MultiPolygon) => mask.some(poly => !!poly[0] && inRing(p, poly[0]) && !poly.slice(1).some(h => inRing(p, h)));

export function circulationModels(input: Detail3dInput): { focus: Detail3dModel; context: Detail3dModel } {
  const model = buildLevelDetail3d(input);
  const ppm = input.pxPerMeter > 0 ? input.pxPerMeter : 1;
  const highlighted: Polygon[] = [];
  const floorShapes: Polygon[] = [];
  for (const room of input.rooms.filter(r => isCirculationRoom(r.name) && r.points.length >= 3)) {
    const outline = room.points.map(p => ({ x: p.x / ppm, y: p.y / ppm }));
    highlighted.push([ring(outline)]);
    floorShapes.push([ring(outline)]);
    // Include the full wall thickness on both faces of the room boundary.
    outline.forEach((a, index) => {
      const b = outline[(index + 1) % outline.length];
      if (b) highlighted.push([ring(wallBandPolygon({ a, b }, 0.2, 0.2))]);
    });
  }
  const mask = safeUnion(highlighted);
  const floorMask = safeUnion(floorShapes);
  const focus: Detail3dPrism[] = [], context: Detail3dPrism[] = [];
  for (const prism of model.prisms) {
    if (["ceiling", "ceilingFrame", "cladingFrame"].includes(prism.kind)) continue;
    const source = shape(prism);
    const selectedMask = prism.kind === "floor" || prism.kind === "slab" ? floorMask : mask;
    const cut = (polygons: polygonClipping.MultiPolygon, target: Detail3dPrism[], cap: boolean) => {
      for (const polygon of polygons) {
        const outer = polygon[0];
        const top = cap ? Math.min(CIRCULATION_CONTEXT_HEIGHT_M, prism.top) : prism.top;
        if (!outer || top <= prism.bottom) continue;
        target.push({ ...prism, outer: points(outer), holes: polygon.slice(1).map(points), top,
          ...(cap && prism.slopes ? { slopes: { ...prism.slopes, top: { origin: { x: 0, y: 0 }, offset: 0, dx: 0, dy: 0 } } } : {}) });
      }
    };
    if (!selectedMask.length) { cut([source], context, true); continue; }
    try {
      const rounded = roundPolygon(source);
      cut(polygonClipping.intersection(rounded, selectedMask), focus, false);
      cut(polygonClipping.difference(rounded, selectedMask), context, true);
    } catch {
      // Geometri yang tidak dapat dipotong tidak boleh menggagalkan seluruh slide:
      // klasifikasikan utuh menurut titik tengahnya.
      cut([source], insideMask(centroid(prism.outer), selectedMask) ? focus : context, !insideMask(centroid(prism.outer), selectedMask));
    }
  }
  return { focus: { ...model, prisms: focus }, context: { ...model, prisms: context, wallHeight: Math.min(model.wallHeight, 2) } };
}

// Camera-up projection for the shared Detail 3D camera (0.7, 1.1, 0.9).
export function circulationProjectedRange(models: Detail3dModel[]): { min: number; max: number; vertical: number } {
  const len = Math.hypot(0.7, 1.1, 0.9), horizontal = Math.hypot(0.7, 0.9);
  const vertical = horizontal / len, ux = -0.7 * 1.1 / (len * horizontal), uy = -0.9 * 1.1 / (len * horizontal);
  let min = Infinity, max = -Infinity;
  for (const model of models) for (const prism of model.prisms) for (const p of prism.outer) for (const h of [prism.bottom, prism.top]) {
    const v = ux * p.x + uy * p.y + vertical * h;
    min = Math.min(min, v); max = Math.max(max, v);
  }
  return { min: Number.isFinite(min) ? min : 0, max: Number.isFinite(max) ? max : 0, vertical };
}
export function circulationStack(ranges: Array<{ min: number; max: number; vertical: number }>): number[] {
  const bases: number[] = [];
  ranges.forEach((range, i) => {
    const previous = ranges[i - 1];
    const base = previous ? (bases[i - 1] ?? 0) + Math.max(0, (previous.max - range.min + 0.3) / range.vertical) : 0;
    bases.push(base); // Zero projected overlap, stricter than the requested maximum 5%.
  });
  return bases;
}

export function buildCirculationAxonometric(levels: CirculationLevel[]) {
  let typicalShift = 0;
  const floors = [...levels].sort((a, b) => a.mdpl - b.mdpl).flatMap(level => {
    const count = Math.max(1, Math.round(level.typicalCount ?? 1));
    const height = level.typicalHeight ?? level.input.wallHeight;
    const physicalBase = level.mdpl + typicalShift;
    typicalShift += (count - 1) * height;
    if (!level.input.rooms.some(r => isVerticalCirculationRoom(r.name)) && !level.input.stairs?.length) return [];
    const models = circulationModels(level.input);
    return Array.from({ length: count }, (_, copy) => ({
      ...level, id: `${level.id}:${copy}`, name: copy ? `${level.name} · ${copy + 1}` : level.name,
      mdpl: physicalBase + copy * height, ...models,
    }));
  }).sort((a, b) => a.mdpl - b.mdpl);
  const bases = circulationStack(floors.map(f => circulationProjectedRange([f.focus, f.context])));
  const nodes: VerticalNode[] = [];
  const outlines = new Map<string, P[]>();
  floors.forEach(floor => floor.input.rooms.forEach((room, i) => {
    if (!isVerticalCirculationRoom(room.name) || room.points.length < 3) return;
    const outline = room.points.map(p => ({ x: p.x / floor.input.pxPerMeter, y: p.y / floor.input.pxPerMeter }));
    const id = `${floor.id}:${i}`;
    nodes.push({ id, levelId: floor.id, name: /lift/i.test(room.name) ? "Lift" : "Tangga", x: outline.reduce((s, p) => s + p.x, 0) / outline.length, y: outline.reduce((s, p) => s + p.y, 0) / outline.length });
    outlines.set(id, outline);
  }));
  const byId = new Map(nodes.map(n => [n.id, n]));
  const floorIndex = new Map(floors.map((f, i) => [f.id, i]));
  const connectors: Array<Array<{ x: number; y: number; h: number }>> = [];
  for (const link of buildVerticalLinks(nodes, floors.map(f => f.id))) {
    const a = byId.get(link.source), b = byId.get(link.target);
    const lower = outlines.get(link.source), upper = outlines.get(link.target);
    if (!a || !b || !lower || !upper) continue;
    const h0 = bases[floorIndex.get(a.levelId) ?? -1], h1 = bases[floorIndex.get(b.levelId) ?? -1];
    if (h0 === undefined || h1 === undefined) continue;
    // Match by normalized perimeter, preserving every corner on either footprint.
    const fractions = [...new Set([...lower.map((_, i) => i / lower.length), ...upper.map((_, i) => i / upper.length)])].sort((x, y) => x - y);
    const at = (outline: P[], t: number, h: number) => {
      const n = t * outline.length, i = Math.floor(n) % outline.length;
      const p = outline[i] ?? { x: 0, y: 0 }, q = outline[(i + 1) % outline.length] ?? p;
      return { x: p.x + (q.x - p.x) * (n - Math.floor(n)), y: p.y + (q.y - p.y) * (n - Math.floor(n)), h };
    };
    fractions.forEach((t, i) => {
      const next = fractions[i + 1] ?? 1;
      connectors.push([at(lower, t, h0), at(lower, next, h0), at(upper, next, h1), at(upper, t, h1)]);
    });
  }
  return { floors: floors.map((f, i) => ({ ...f, base: bases[i] ?? 0 })), connectors };
}
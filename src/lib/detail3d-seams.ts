import type { Detail3dKind, Detail3dPrism } from "./level-detail-3d";

type Span = [number, number];
type Point = { x: number; y: number };
type EdgeUse = { prism: Detail3dPrism; a: Point; b: Point };

export type Detail3dVerticalSeams = Map<string, Span[]>;

const EPS = 1e-6;
const keyNumber = (value: number) => Math.round(value / EPS);
const pointKey = (point: Point) => `${keyNumber(point.x)},${keyNumber(point.y)}`;
const vertexKey = (kind: Detail3dKind, x: number, y: number) => `${kind}|${keyNumber(x)},${keyNumber(y)}`;
const samePoint = (a: Point, b: Point) => Math.abs(a.x - b.x) <= EPS && Math.abs(a.y - b.y) <= EPS;

function addSpan(map: Detail3dVerticalSeams, kind: Detail3dKind, point: Point, bottom: number, top: number) {
  if (!(top - bottom > EPS)) return;
  const key = vertexKey(kind, point.x, point.y);
  map.set(key, [...(map.get(key) ?? []), [bottom, top]]);
}

/**
 * Bagian garis tegak yang berada di antara dua prisma bermaterial sama.
 * Sisi denah yang sama dengan arah berlawanan berarti kedua prisma benar-benar
 * bersentuhan, bukan hanya bertemu pada satu titik sudut.
 */
export function detail3dVerticalSeams(prisms: Detail3dPrism[], renderPoint: (point: Point) => Point = point => point): Detail3dVerticalSeams {
  const edges = new Map<string, EdgeUse[]>();
  for (const prism of prisms) {
    if (!["wall", "concrete", "concept", "parapet"].includes(prism.kind)) continue;
    for (const ring of [prism.outer, ...prism.holes]) {
      for (let index = 0; index < ring.length; index++) {
        const a = ring[index];
        const b = ring[(index + 1) % ring.length];
        if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) <= EPS) continue;
        const ka = pointKey(a), kb = pointKey(b);
        const key = `${prism.kind}|${ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`}`;
        edges.set(key, [...(edges.get(key) ?? []), { prism, a, b }]);
      }
    }
  }

  const seams: Detail3dVerticalSeams = new Map();
  for (const uses of edges.values()) {
    if (uses.length < 2) continue;
    for (let i = 0; i < uses.length; i++) {
      const first = uses[i];
      if (!first) continue;
      for (let j = i + 1; j < uses.length; j++) {
        const second = uses[j];
        if (!second || first.prism === second.prism) continue;
        if (!samePoint(first.a, second.b) || !samePoint(first.b, second.a)) continue;
        const bottom = Math.max(first.prism.bottom, second.prism.bottom);
        const top = Math.min(first.prism.top, second.prism.top);
        if (!(top - bottom > EPS)) continue;
        addSpan(seams, first.prism.kind, renderPoint(first.a), bottom, top);
        addSpan(seams, first.prism.kind, renderPoint(first.b), bottom, top);
      }
    }
  }
  return seams;
}

/** Kurangi garis tegak dengan selang yang tersembunyi di dalam pertemuan prisma. */
export function detail3dVisibleVerticalSegments(
  seams: Detail3dVerticalSeams,
  kind: Detail3dKind,
  x: number,
  y: number,
  bottom: number,
  top: number,
): Span[] {
  let low = Math.min(bottom, top), high = Math.max(bottom, top);
  if (!(high - low > EPS)) return [];
  const hidden = (seams.get(vertexKey(kind, x, y)) ?? [])
    .map(([a, b]) => [Math.max(low, Math.min(a, b)), Math.min(high, Math.max(a, b))] as Span)
    .filter(([a, b]) => b - a > EPS)
    .sort((a, b) => a[0] - b[0]);
  const merged: Span[] = [];
  for (const span of hidden) {
    const last = merged[merged.length - 1];
    if (last && span[0] <= last[1] + EPS) last[1] = Math.max(last[1], span[1]);
    else merged.push(span);
  }

  const visible: Span[] = [];
  for (const [a, b] of merged) {
    if (a - low > EPS) visible.push([low, a]);
    low = Math.max(low, b);
  }
  if (high - low > EPS) visible.push([low, high]);
  return visible;
}

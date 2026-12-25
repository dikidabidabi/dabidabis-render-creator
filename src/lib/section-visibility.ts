import { detail3dBottomAt, detail3dTopAt, type Detail3dPrism } from "./level-detail-3d";
import { sectionCoords, type Section3dFrame } from "./section-3d";
import { detail3dVerticalSeams, detail3dVisibleVerticalSegments } from "./detail3d-seams";

type Vertex = { s: number; h: number; d: number };
export type SectionVisibleLine = { a: { s: number; h: number }; b: { s: number; h: number } };
type Shield = { a: Vertex; b: Vertex; top: number; t0: number; t1: number; kind: Detail3dPrism["kind"] };
const EPS = 1e-6;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Exact orthographic visibility: split edges at projected boundaries and depth crossings.
 * Transparent glazing is not an occluder; solid side surfaces hide rear edges, including
 * their own back edges. Openings remain open because the model already cuts wall prisms. */
export function sectionVisibleLines(prisms: Detail3dPrism[], frame: Section3dFrame): SectionVisibleLine[] {
  const edges: Array<{ a: Vertex; b: Vertex; kind: Detail3dPrism["kind"] }> = [];
  const shields: Shield[] = [];
  const seams = detail3dVerticalSeams(prisms);
  for (const prism of prisms) for (const ring of [prism.outer, ...prism.holes]) {
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      if (!q) return;
      const a = { ...sectionCoords(frame, p), h: detail3dBottomAt(prism, p) };
      const b = { ...sectionCoords(frame, q), h: detail3dBottomAt(prism, q) };
      const t0 = detail3dTopAt(prism, p), t1 = detail3dTopAt(prism, q);
      edges.push({ a, b, kind: prism.kind }, { a: { ...a, h: t0 }, b: { ...b, h: t1 }, kind: prism.kind });
      for (const [bottom, top] of detail3dVisibleVerticalSegments(seams, prism.kind, p.x, p.y, a.h, t0)) {
        edges.push({ a: { ...a, h: bottom }, b: { ...a, h: top }, kind: prism.kind });
      }
      if (prism.kind !== "glass" && Math.abs(a.s - b.s) > EPS) shields.push(a.s < b.s ? { a, b, top: Math.max(t0, t1), t0, t1, kind: prism.kind } : { a: b, b: a, top: Math.max(t0, t1), t0: t1, t1: t0, kind: prism.kind });
    });
  }
  // Broadphase: bucket shields along s so each edge only tests nearby occluders.
  let minS = Infinity, maxS = -Infinity;
  for (const sh of shields) { minS = Math.min(minS, sh.a.s); maxS = Math.max(maxS, sh.b.s); }
  const cellCount = Math.max(1, Math.min(4096, Math.ceil(Math.sqrt(shields.length) * 4)));
  const cellSize = Math.max((maxS - minS) / cellCount, EPS);
  const cellOf = (s: number) => Math.max(0, Math.min(cellCount - 1, Math.floor((s - minS) / cellSize)));
  const cells: number[][] = Array.from({ length: shields.length ? cellCount : 0 }, () => []);
  shields.forEach((sh, i) => { for (let c = cellOf(sh.a.s - EPS); c <= cellOf(sh.b.s + EPS); c++) cells[c]?.push(i); });
  const stamp = new Int32Array(shields.length).fill(-1);
  const visible: SectionVisibleLine[] = [];
  for (const [edgeIndex, edge] of edges.entries()) {
    if (Math.hypot(edge.a.s - edge.b.s, edge.a.h - edge.b.h) < EPS) continue;
    const breaks = [0, 1];
    const candidates: Shield[] = [];
    const e0 = Math.min(edge.a.s, edge.b.s), e1 = Math.max(edge.a.s, edge.b.s);
    if (shields.length && e1 >= minS - EPS && e0 <= maxS + EPS) for (let c = cellOf(e0 - EPS); c <= cellOf(e1 + EPS); c++) for (const i of cells[c] ?? []) {
      if (stamp[i] === edgeIndex) continue;
      stamp[i] = edgeIndex;
      const sh = shields[i];
      if (sh) candidates.push(sh);
    }
    const relevant = candidates.filter(shield => shield.b.s >= Math.min(edge.a.s, edge.b.s) - EPS && shield.a.s <= Math.max(edge.a.s, edge.b.s) + EPS && shield.top >= Math.min(edge.a.h, edge.b.h) - EPS);
    const at = (t: number): Vertex => ({ s: lerp(edge.a.s, edge.b.s, t), h: lerp(edge.a.h, edge.b.h, t), d: lerp(edge.a.d, edge.b.d, t) });
    const shieldAt = (shield: Shield, s: number) => {
      const t = (s - shield.a.s) / (shield.b.s - shield.a.s);
      return { top: lerp(shield.t0, shield.t1, t), h: lerp(shield.a.h, shield.b.h, t), d: lerp(shield.a.d, shield.b.d, t) };
    };
    const root = (v0: number, v1: number) => {
      if (Math.abs(v1 - v0) < EPS) return;
      const t = -v0 / (v1 - v0);
      if (t > EPS && t < 1 - EPS) breaks.push(t);
    };
    for (const shield of relevant) {
      root(edge.a.s - shield.a.s, edge.b.s - shield.a.s);
      root(edge.a.s - shield.b.s, edge.b.s - shield.b.s);
      const a = shieldAt(shield, edge.a.s), b = shieldAt(shield, edge.b.s);
      root(edge.a.h - a.top, edge.b.h - b.top);
      root(edge.a.h - a.h, edge.b.h - b.h);
      root(edge.a.d - a.d, edge.b.d - b.d);
    }
    const sorted = breaks.sort((a, b) => a - b).filter((t, i, all) => i === 0 || t - (all[i - 1] ?? 0) > EPS);
    for (let i = 0; i < sorted.length - 1; i++) {
      const t0 = sorted[i], t1 = sorted[i + 1];
      if (t0 === undefined || t1 === undefined) continue;
      const mid = at((t0 + t1) / 2);
      const hidden = relevant.some(shield => {
        if (mid.s < shield.a.s - EPS || mid.s > shield.b.s + EPS) return false;
        const front = shieldAt(shield, mid.s);
        return mid.h >= front.h - EPS && mid.h <= front.top + EPS && mid.d > front.d + EPS;
      });
      // At a jamb/rail junction, coplanar frame faces cover both sides of
      // an internal edge. Keep only the outer contour and opening contours.
      // Depth checks preserve separate frames behind one another.
      let frameSeam = false;
      if (!hidden && edge.kind === "frame") {
        const ds = edge.b.s - edge.a.s, dh = edge.b.h - edge.a.h;
        const length = Math.hypot(ds, dh), probe = EPS * 10;
        const covered = (side: number) => {
          const s = mid.s - side * dh / length * probe;
          const h = mid.h + side * ds / length * probe;
          return relevant.some(shield => {
            if (shield.kind !== "frame" || s < shield.a.s || s > shield.b.s) return false;
            const front = shieldAt(shield, s);
            return h >= front.h && h <= front.top && front.d <= mid.d + EPS;
          });
        };
        frameSeam = covered(-1) && covered(1);
      }
      if (!hidden && !frameSeam) visible.push({ a: at(t0), b: at(t1) });
    }
  }
  // Merge collinear overlapping segments, so shared slab/wall/frame edges draw once.
  const groups = new Map<string, { u: { s: number; h: number }; offset: number; spans: Array<[number, number]> }>();
  const round = (n: number) => Math.round(n / EPS) * EPS;
  for (const line of visible) {
    const ds = line.b.s - line.a.s, dh = line.b.h - line.a.h, length = Math.hypot(ds, dh);
    if (length < EPS) continue;
    const sign = ds < -EPS || (Math.abs(ds) < EPS && dh < 0) ? -1 : 1;
    const u = { s: ds / length * sign, h: dh / length * sign };
    const offset = -u.h * line.a.s + u.s * line.a.h;
    const key = `${round(u.s)},${round(u.h)},${round(offset)}`;
    const group = groups.get(key) ?? { u, offset, spans: [] };
    const a = u.s * line.a.s + u.h * line.a.h, b = u.s * line.b.s + u.h * line.b.h;
    group.spans.push([Math.min(a, b), Math.max(a, b)]);
    groups.set(key, group);
  }
  return [...groups.values()].flatMap(({ u, offset, spans }) => {
    const merged: Array<[number, number]> = [];
    for (const span of spans.sort((a, b) => a[0] - b[0])) {
      const last = merged[merged.length - 1];
      if (last && span[0] <= last[1] + EPS) last[1] = Math.max(last[1], span[1]);
      else merged.push([...span]);
    }
    const point = (t: number) => ({ s: u.s * t - u.h * offset, h: u.h * t + u.s * offset });
    return merged.map(([a, b]) => ({ a: point(a), b: point(b) }));
  });
}
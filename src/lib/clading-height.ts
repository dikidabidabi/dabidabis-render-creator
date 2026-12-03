import * as THREE from "three";
import { boxOutline, clipOutline } from "./clading-solid";
import type { CladingBox } from "./clading";
import type { Detail3dPrism, Detail3dSlope } from "./level-detail-3d";

/** Split at cage triangulation boundaries so every resulting cap is exactly planar. */
export function slopeCladingPrisms(prisms: Detail3dPrism[], box: CladingBox, ppm: number, elevation: number): Detail3dPrism[] {
  if (!box.heights) return prisms;
  const points = boxOutline(box).map(p => ({ x: p.x / ppm, y: p.y / ppm }));
  const triangles = THREE.ShapeUtils.triangulateShape(points.map(p => new THREE.Vector2(p.x, p.y)), []);
  const height = box.max.z - box.min.z;
  return prisms.flatMap(prism => triangles.flatMap(indices => {
    const triangle = indices.map(index => points[index]);
    const a = triangle[0], b = triangle[1], c = triangle[2];
    if (!a || !b || !c) return [];
    const ring = [a, b, c];
    let pieces: { x: number; y: number }[][];
    try { pieces = clipOutline(prism.outer, ring); } catch { return []; }
    return pieces.map(outer => {
      const values = (h: number) => indices.map(index => {
        const low = box.heights?.bottom[index] ?? box.min.z, high = box.heights?.top[index] ?? box.max.z;
        return low + (h + elevation - box.min.z) / height * (high - low) - elevation;
      });
      const low = values(prism.bottom), high = values(prism.top);
      const plane = (values: number[], base: number): Detail3dSlope => {
        const h0 = values[0] ?? base, h1 = values[1] ?? base, h2 = values[2] ?? base;
        const det = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
        return { origin: a, offset: h0 - base, dx: ((h1 - h0) * (c.y - a.y) - (h2 - h0) * (b.y - a.y)) / det, dy: ((b.x - a.x) * (h2 - h0) - (c.x - a.x) * (h1 - h0)) / det };
      };
      const bottom = Math.min(...low), top = Math.max(...high);
      return { ...prism, outer, bottom, top, slopes: { bottom: plane(low, bottom), top: plane(high, top) } };
    });
  }));
}

/** Clip a polygon by a linear height boundary (used by the horizontal detail cut). */
export function clipHeightRing(ring: { x: number; y: number }[], value: (p: { x: number; y: number }) => number) {
  const out: { x: number; y: number }[] = [];
  ring.forEach((a, index) => {
    const b = ring[(index + 1) % ring.length];
    if (!b) return;
    const A = value(a), B = value(b);
    if (A >= -1e-8) out.push(a);
    if ((A < 0) !== (B < 0)) {
      const t = A / (A - B);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  });
  return out;
}
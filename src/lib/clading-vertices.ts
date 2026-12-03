import * as THREE from "three";
import { boxOutline, outlineBox, validOutline } from "./clading-solid";
import type { Clading, CladingBox } from "./clading";

export type CladingVertexRef = { boxIndex: number; index: number; cap: "bottom" | "top" };
export function cladingVertexId(ref: CladingVertexRef) { return `${ref.boxIndex}:${ref.index}:${ref.cap}`; }
export function cladingVertices(item: Clading, ppm: number, cx: number, cy: number, elevation = 0) {
  return item.boxes.flatMap((box, boxIndex) => boxOutline(box).flatMap((point, index) => (["bottom", "top"] as const).map(cap => ({
    id: cladingVertexId({ boxIndex, index, cap }), indices: [],
    position: new THREE.Vector3(point.x / ppm - cx, (box.heights?.[cap][index] ?? (cap === "bottom" ? box.min.z : box.max.z)) + elevation, point.y / ppm - cy),
  }))));
}
/** XY edits change the plan corner shared by its vertical pair; Z changes only the selected cap corner. */
export function moveCladingVertices(item: Clading, ids: string[], delta: { x: number; y: number; z: number }, ppm: number): Clading {
  if (!Object.values(delta).every(Number.isFinite) || !(ppm > 0)) return item;
  const picked = new Set(ids);
  const boxes: CladingBox[] = item.boxes.map((box, boxIndex) => {
    const oldPoints = boxOutline(box), bottom = oldPoints.map((_, i) => box.heights?.bottom[i] ?? box.min.z), top = oldPoints.map((_, i) => box.heights?.top[i] ?? box.max.z);
    let changed = false;
    const points = oldPoints.map((p, index) => {
      const low = picked.has(cladingVertexId({ boxIndex, index, cap: "bottom" })), high = picked.has(cladingVertexId({ boxIndex, index, cap: "top" }));
      if (!low && !high) return p;
      changed = true;
      if (low) bottom[index] = (bottom[index] ?? box.min.z) + delta.z;
      if (high) top[index] = (top[index] ?? box.max.z) + delta.z;
      return { x: p.x + delta.x * ppm, y: p.y + delta.y * ppm };
    });
    if (!changed) return box;
    if (!validOutline(points) || bottom.some((height, i) => (top[i] ?? height) - height < 0.06)) return box;
    const next = outlineBox(points, Math.min(...bottom), Math.max(...top));
    // Keep legacy flat boxes cheap; only sloping caps require triangulated geometry.
    const flat = bottom.every(h => Math.abs(h - next.min.z) < 1e-8) && top.every(h => Math.abs(h - next.max.z) < 1e-8);
    return flat ? next : { ...next, heights: { bottom, top } };
  });
  // Reject the entire operation when any selected box became invalid.
  if (boxes.some((box, i) => box === item.boxes[i] && ids.some(id => id.startsWith(`${i}:`)))) return item;
  return { ...item, boxes };
}
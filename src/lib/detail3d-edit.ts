import * as THREE from "three";
import type { Detail3dPrism } from "./level-detail-3d";
import { detail3dPrismGeometry, type Detail3dMesh } from "./level-detail-3d-mesh";

/** Offsets use building axes: X/Y in plan, Z in height, in metres. */
export type VertexOffset = { x: number; y: number; z: number };
export type Detail3dEdits = Record<string, Record<string, VertexOffset>>;
export type ModelVertex = { id: string; position: THREE.Vector3; indices: number[] };
export type DetailView = "persp" | "iso" | "top" | "bottom" | "south" | "north" | "west" | "east";
export const DETAIL_VIEWS: { value: DetailView; label: string }[] = [
  { value: "south", label: "Depan" }, { value: "east", label: "Kanan" },
  { value: "west", label: "Kiri" }, { value: "north", label: "Belakang" },
  { value: "top", label: "Atas" }, { value: "bottom", label: "Bawah" },
  { value: "iso", label: "Aksonometri" },
  { value: "persp", label: "Perspektif" },
];
export function viewAxes(view: DetailView) {
  return { x: view !== "east" && view !== "west", y: view !== "south" && view !== "north", z: view !== "top" && view !== "bottom" };
}
export function geometryVertices(geometry: THREE.BufferGeometry): ModelVertex[] {
  const attribute = geometry.getAttribute("position");
  if (!attribute) return [];
  const vertices = new Map<string, ModelVertex>();
  for (let i = 0; i < attribute.count; i++) {
    const position = new THREE.Vector3(attribute.getX(i), attribute.getY(i), attribute.getZ(i));
    const id = position.toArray().map(v => Math.round(v * 100000)).join(":");
    const existing = vertices.get(id);
    if (existing) existing.indices.push(i);
    else vertices.set(id, { id, position, indices: [i] });
  }
  return [...vertices.values()];
}
export function moveDetailVertices(edits: Detail3dEdits, object: string, ids: string[], delta: VertexOffset): Detail3dEdits {
  if (!ids.length || !Object.values(delta).every(Number.isFinite)) return edits;
  const offsets = { ...edits[object] };
  for (const id of new Set(ids)) {
    const old = offsets[id] ?? { x: 0, y: 0, z: 0 };
    offsets[id] = { x: old.x + delta.x, y: old.y + delta.y, z: old.z + delta.z };
  }
  return { ...edits, [object]: offsets };
}
export function verticesInMarquee(vertices: ModelVertex[], camera: THREE.Camera, width: number, height: number, start: { x: number; y: number }, end: { x: number; y: number }): string[] {
  return vertices.filter(vertex => {
    const p = vertex.position.clone().project(camera);
    const x = (p.x + 1) * width / 2, y = (1 - p.y) * height / 2;
    return p.z >= -1 && p.z <= 1 && x >= Math.min(start.x, end.x) && x <= Math.max(start.x, end.x) && y >= Math.min(start.y, end.y) && y <= Math.max(start.y, end.y);
  }).map(vertex => vertex.id);
}
function prismKey(prism: Detail3dPrism): string {
  const text = JSON.stringify([prism.kind, prism.outer, prism.holes, prism.bottom, prism.top, prism.soffit]);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return `${prism.kind}:${(hash >>> 0).toString(36)}`;
}
export type EditableDetailMesh = Detail3dMesh & { vertices: ModelVertex[] };
export function editableDetailMeshes(prisms: Detail3dPrism[], cx: number, cy: number, edits: Detail3dEdits): EditableDetailMesh[] {
  const counts = new Map<string, number>();
  return prisms.flatMap(prism => {
    const geometry = detail3dPrismGeometry(prism, cx, cy);
    if (!geometry) return [];
    const base = prismKey(prism), occurrence = counts.get(base) ?? 0;
    counts.set(base, occurrence + 1);
    const key = `${base}:${occurrence}`;
    const vertices = geometryVertices(geometry);
    const attribute = geometry.getAttribute("position");
    for (const vertex of vertices) {
      const offset = edits[key]?.[vertex.id];
      if (!offset || !Object.values(offset).every(Number.isFinite)) continue;
      vertex.position.add(new THREE.Vector3(offset.x, offset.z, offset.y));
      for (const index of vertex.indices) attribute.setXYZ(index, vertex.position.x, vertex.position.y, vertex.position.z);
    }
    attribute.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return [{ key, kind: prism.kind, ...(prism.color ? { color: prism.color } : {}), geometry, vertices }];
  });
}
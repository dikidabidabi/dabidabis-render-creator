// Mesh Three.js bersama untuk kotak Detail 3D (Model 3D) dan slide aksonometri.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { detail3dBottomAt, detail3dTopAt, type Detail3dKind, type Detail3dPrism } from "@/lib/level-detail-3d";
import { detail3dVerticalSeams, detail3dVisibleVerticalSegments, type Detail3dVerticalSeams } from "@/lib/detail3d-seams";

/** Semua jenis dinding (bata, beton, konsep) sama-sama putih di Detail 3D. */
export const DETAIL3D_WALL_COLOR = "#ffffff";
const DETAIL3D_WALL_EDGE = "#4a453f";

export const DETAIL3D_KIND_STYLE: Record<Exclude<Detail3dKind, "floor">, { color: string; opacity?: number; edges?: string }> = {
  wall: { color: DETAIL3D_WALL_COLOR, edges: DETAIL3D_WALL_EDGE },
  parapet: { color: DETAIL3D_WALL_COLOR, edges: DETAIL3D_WALL_EDGE },
  concrete: { color: DETAIL3D_WALL_COLOR, edges: DETAIL3D_WALL_EDGE },
  concept: { color: DETAIL3D_WALL_COLOR, edges: DETAIL3D_WALL_EDGE },
  glass: { color: "#8fc6e0", opacity: 0.38, edges: "#3f7f9c" },
  railing: { color: "#6f7378", edges: "#2a2c2e" },
  frame: { color: "#4a3f36" },
  door: { color: "#a8743f", edges: "#5a3b1c" },
  slab: { color: "#a3a7ad", edges: "#4b4f55" },
  column: { color: DETAIL3D_WALL_COLOR, edges: "#262420" },
  ceiling: { color: "#f7f5f0", edges: DETAIL3D_WALL_EDGE },
  /** Rangka hollow aluminium plafon (khusus Potongan 3D). */
  ceilingFrame: { color: "#9ea4ab", edges: "#5d636a" },
  /** Tangga beton bersama Detail 3D dan Potongan 3D. */
  stair: { color: "#d9d6cf", edges: "#4b4f55" },
  clading: { color: "#c9b79e", edges: "#5b4a38" },
  cladingFrame: { color: "#9ea4ab" },
  roof: { color: "#a8743f", edges: "#5a3b1c" },
  soil: { color: "#8b5e3c", opacity: 0.3 },
};

export function detail3dStyle(kind: Detail3dKind, color?: string) {
  const style = kind === "floor" ? { color: "#d6d0c6", edges: "#55504a" as string | undefined, opacity: undefined as number | undefined } : DETAIL3D_KIND_STYLE[kind];
  return color ? { ...style, color } : style;
}

/** Plan (x, y) → scene (x - cx, h, y - cy): +y sketsa → +Z scene, sama dengan halaman Model 3D. */
export function detail3dPrismGeometry(prism: Detail3dPrism, cx: number, cy: number): THREE.BufferGeometry | null {
  const depth = prism.top - prism.bottom;
  if (!(depth > 0) || prism.outer.length < 3) return null;
  const shape = new THREE.Shape(prism.outer.map((p) => new THREE.Vector2(p.x - cx, p.y - cy)));
  for (const hole of prism.holes) {
    if (hole.length >= 3) shape.holes.push(new THREE.Path(hole.map((p) => new THREE.Vector2(p.x - cx, p.y - cy))));
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.rotateX(Math.PI / 2);
  geo.scale(1, -1, 1);
  geo.translate(0, prism.bottom, 0);
  geo.clearGroups();
  if (prism.soffit || prism.slopes) {
    // Dasar miring: turunkan/naikkan titik dasar mengikuti pelat tangga.
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const point = { x: pos.getX(i) + cx, y: pos.getZ(i) + cy };
      const lower = Math.abs(pos.getY(i) - prism.bottom) < 1e-6;
      pos.setY(i, lower ? detail3dBottomAt(prism, point) : detail3dTopAt(prism, point));
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  }
  if (prism.kind === "roof" && prism.roofOpenEnds?.length) {
    const pos = geo.getAttribute("position");
    const kept: number[] = [];
    for (let i = 0; i < pos.count; i += 3) {
      const cap = prism.roofOpenEnds.some(({ a, b }) => {
        const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
        return length > 1e-6 && [i, i + 1, i + 2].every(k => Math.abs(dx * (pos.getZ(k) + cy - a.y) - dy * (pos.getX(k) + cx - a.x)) / length < 1e-5);
      });
      if (!cap) for (let k = i; k < i + 3; k++) kept.push(pos.getX(k), pos.getY(k), pos.getZ(k));
    }
    geo.dispose();
    const open = new THREE.BufferGeometry();
    open.setAttribute("position", new THREE.Float32BufferAttribute(kept, 3));
    open.computeVertexNormals();
    return open;
  }
  return geo;
}

/** Tepi prisma tanpa garis tegak internal pada pertemuan dua dinding sebidang. */
export function detail3dCleanEdges(
  geometry: THREE.BufferGeometry,
  prisms: Detail3dPrism[],
  cx: number,
  cy: number,
  threshold = 20,
  knownSeams?: Detail3dVerticalSeams,
): THREE.BufferGeometry {
  const raw = new THREE.EdgesGeometry(geometry, threshold);
  const position = raw.getAttribute("position");
  const kind = prisms[0]?.kind;
  // Match the Float32 coordinates Three.js actually stores after centering.
  const seams = knownSeams ?? detail3dVerticalSeams(prisms, point => ({
    x: Math.fround(point.x - cx) + cx,
    y: Math.fround(point.y - cy) + cy,
  }));
  const positions: number[] = [];
  const append = (x: number, y: number, z: number) => positions.push(x, y, z);
  for (let index = 0; index + 1 < position.count; index += 2) {
    const ax = position.getX(index), ay = position.getY(index), az = position.getZ(index);
    const bx = position.getX(index + 1), by = position.getY(index + 1), bz = position.getZ(index + 1);
    const vertical = kind && Math.abs(ax - bx) < 1e-6 && Math.abs(az - bz) < 1e-6;
    if (!vertical) {
      append(ax, ay, az); append(bx, by, bz);
      continue;
    }
    for (const [bottom, top] of detail3dVisibleVerticalSegments(seams, kind, ax + cx, az + cy, ay, by)) {
      append(ax, bottom, az); append(ax, top, az);
    }
  }
  raw.dispose();
  const cleaned = new THREE.BufferGeometry();
  cleaned.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return cleaned;
}

export type Detail3dMesh = { key: string; kind: Detail3dKind; color?: string; geometry: THREE.BufferGeometry; edgesGeometry?: THREE.BufferGeometry };

const SEAM_FREE_KINDS = new Set<Detail3dKind>(["wall", "concrete", "concept", "parapet"]);

export function detail3dMergedMeshes(prisms: Detail3dPrism[], cx: number, cy: number): Detail3dMesh[] {
  const buckets = new Map<string, { kind: Detail3dKind; color?: string; geos: THREE.BufferGeometry[]; prisms: Detail3dPrism[] }>();
  for (const prism of prisms) {
    const key = prism.color ? `${prism.kind}:${prism.color}` : prism.kind;
    const geo = detail3dPrismGeometry(prism, cx, cy);
    if (!geo) continue;
    const bucket = buckets.get(key) ?? { kind: prism.kind, ...(prism.color ? { color: prism.color } : {}), geos: [], prisms: [] };
    bucket.geos.push(geo);
    bucket.prisms.push(prism);
    buckets.set(key, bucket);
  }
  const out: Detail3dMesh[] = [];
  for (const [key, bucket] of buckets) {
    const merged = bucket.geos.length === 1 ? bucket.geos[0]! : mergeGeometries(bucket.geos, false);
    if (merged && merged !== bucket.geos[0]) bucket.geos.forEach((g) => g.dispose());
    if (merged) {
      const edgesGeometry = SEAM_FREE_KINDS.has(bucket.kind) ? detail3dCleanEdges(merged, bucket.prisms, cx, cy) : undefined;
      out.push({ key, kind: bucket.kind, ...(bucket.color ? { color: bucket.color } : {}), geometry: merged, ...(edgesGeometry ? { edgesGeometry } : {}) });
    }
  }
  return out;
}

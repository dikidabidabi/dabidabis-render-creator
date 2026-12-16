import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, Grid, Edges, Html, OrthographicCamera, PerspectiveCamera, TransformControls } from "@react-three/drei";
import * as THREE from "three";
import { OsmBuildingsLayer } from "@/components/osm-buildings-layer";
import { OsmRoadsLayer } from "@/components/osm-roads-layer";
import { MapGround } from "@/components/map-ground";
import SunCalc from "suncalc";
import { Slider } from "@/components/ui/slider";
import {
  ChevronDown,
  ChevronUp,
  Box,
  Inbox,
  Maximize2,
  Minimize2,
  RotateCcw,
  Download,
  Camera,
  Palette,
  Trash2,
  Save,
  Sun,
  SunDim,
  Move3d,
  Map as MapIcon,
  Building2,
  Edit3,
  MousePointer2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { patchStoredSketch, SKETCH_STORAGE_KEY } from "@/lib/sketch-store";
import { formatExistingLevelM, normalizeExistingLevelM, parseExistingLevelM } from "@/lib/existing-level";
import { solidColorForRoomName } from "@/lib/room-color";
import { FLOOR_FINISH_THICKNESS_M, normalizeFloorThicknessMm } from "@/lib/floors";
import {
  buildExportGroup,
  disposeGroup,
  exportGroupAsObj,
  exportGroupAsGlb,
  triggerDownload,
  type MeshInput,
} from "@/lib/model3d-export";

import {
  type StructuralGrid,
  axisPositions,
  spansForLevel,
  isNodeActive,
  isColumnClipped,
  gridColumnPoints,
  levelInRange,
  collectGrids,
  isCircularColumn,
  gridLocalToWorld,
} from "@/lib/structural-grid";

export const Route = createFileRoute("/model3d")({
  head: () => ({
    meta: [
      { title: "Model 3D — Dabidabi's" },
      {
        name: "description",
        content:
          "Generator model 3D dari sketsa milimeter block. Ekstrusi polygon per-lantai berdasarkan Elevasi dengan tampilan interaktif.",
      },
      { property: "og:title", content: "Model 3D — Dabidabi's" },
      { property: "og:description", content: "Lihat dan sunting model bangunan 3D dari sketsa Dabidabi's." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Model3DPage,
});

// ---------- Types (synced with sketch.tsx) ----------
type Point = { x: number; y: number };
type Layer = {
  id: string;
  name: string;
  points: Point[];
  areaM2: number;
  color: string;
  levelId?: string;
  coefficient?: number;
  hidden?: boolean;
  ceilingHeightM?: number | null;
};
type Level = { id: string; name: string; mdpl: number; opacity: number; typicalCount?: number; typicalHeight?: number; detail3d?: boolean };
type Geo = { lat: number; lon: number; locked: boolean; mapOpacity: number; label?: string };
type Sketch = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  scale: "1:100" | "1:200" | "1:500" | "1:1000" | string;
  layers: Layer[];
  levels: Level[];
  /** Elevasi tanah eksisting relatif terhadap Lantai Dasar/MDPL 0 (m). */
  existingLevelM?: number;
  geo?: Geo;
  northRotation?: number;
  structuralGrid?: StructuralGrid;
  structuralGridExtras?: StructuralGrid[];
  floors?: {
    id: string;
    levelId: string;
    outer: Point[];
    holes?: Point[][];
    thicknessMm: number;
    createdAt: number;
  }[];
  roofs?: Roof[];
  lines?: Detail3dLine[];
  edgeAttrs?: Record<string, EdgeMaterial>;
  doors?: unknown[];
  windows?: unknown[];
  clading?: Clading[];
};
type StoreShape = { sketches: Sketch[]; openId: string | null };
type VertexSelection = {
  kind: "layer" | "floor";
  objectId: string;
  levelId: string;
  pointIndex?: number;
  holeIndex?: number;
};

import { buildRoofMeshPositions, type Roof } from "@/lib/roofs";
import { LevelDetail3dBox } from "@/components/level-detail-3d";
import { detail3dCeilings } from "@/lib/detail3d-ceiling";
import { clipPrismsToSection, section3dFrame, sectionCoords } from "@/lib/section-3d";
import { buildFullDetail3d, detail3dFloorChoices, fullDetail3dCameraFloorElevation, detail3dColumnTopAt, detail3dInputForSketch, type Detail3dLine } from "@/lib/level-detail-3d";
import type { EdgeMaterial } from "@/lib/edge-segments";
import { mergeClading, type Clading } from "@/lib/clading";
import { syncCladingInstances } from "@/lib/clading-ops";

const STORAGE_KEY = SKETCH_STORAGE_KEY;
const MINOR_PX = 8;
const MAJOR_EVERY = 10;
const METERS_PER_MAJOR: Record<string, number> = {
  "1:100": 1,
  "1:200": 2,
  "1:500": 5,
  "1:1000": 10,
  "1:1200": 12,
  "1:1500": 15,
  "1:2000": 20,
};

function metersPerPx(scale: string) {
  const m = METERS_PER_MAJOR[scale] ?? 1;
  return m / (MINOR_PX * MAJOR_EVERY);
}
function isLahan(n: string) {
  return n.trim().toLowerCase().startsWith("lahan");
}
function isVoid(n: string) {
  return n.trim().toLowerCase() === "void";
}
function isTaman(n: string) {
  return n.trim().toLowerCase().startsWith("taman");
}
function isBalkon(n: string) {
  return n.trim().toLowerCase() === "balkon";
}
function isAtapHijau(n: string) {
  return n.trim().toLowerCase() === "atap hijau";
}
function isAtap(n: string) {
  return n.trim().toLowerCase() === "atap";
}
const TAMAN_GREEN = "#22c55e";
const ABU_MUDA = "#bebebe";
const ATAP_HIJAU_COLOR = "#22c55e";
// Special extrude rules for named rooms.
function roomExtrudeOverride(name: string): { height: number; baseDelta: number; color: string } | null {
  if (isAtapHijau(name)) return { height: 0.5, baseDelta: 0, color: ATAP_HIJAU_COLOR };
  if (isBalkon(name)) return { height: 0.1, baseDelta: -0.1, color: ABU_MUDA };
  if (isAtap(name)) return { height: 0.2, baseDelta: -0.2, color: ABU_MUDA };
  return null;
}
const MDPL_ZERO_EPS = 0.0001;
function findMdplZeroLevel<T extends { mdpl: number }>(levels: T[]): T | undefined {
  return levels.find((lv) => Math.abs(Number(lv.mdpl) || 0) <= MDPL_ZERO_EPS);
}
function bindLahanToMdplZero(sketch: Sketch): Sketch {
  if (!(sketch.layers ?? []).some((ly) => isLahan(ly.name))) return sketch;
  const zero = findMdplZeroLevel(sketch.levels ?? []);
  const zeroLevel = zero ?? {
    id: `LV_${sketch.id}_MDPL0`,
    name: "Level 1",
    mdpl: 0,
    opacity: 0.5,
  };
  const levels = zero ? sketch.levels : [...(sketch.levels ?? []), zeroLevel];
  return {
    ...sketch,
    levels,
    layers: (sketch.layers ?? []).map((ly) => (isLahan(ly.name) ? { ...ly, levelId: zeroLevel.id } : ly)),
  };
}
function fmt(n: number, d = 2) {
  if (!Number.isFinite(n)) return "0";
  return n.toLocaleString("id-ID", { minimumFractionDigits: d, maximumFractionDigits: d });
}

// Compute origin (centroid of all relevant layer points) for nice centering.
function computeOrigin(sketch: Sketch): Point {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let count = 0;
  for (const ly of sketch.layers) {
    for (const p of ly.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
      count++;
    }
  }
  if (!count) return { x: 0, y: 0 };
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

// Sort levels by MDPL ascending. Expand typical groups into individual floors
// using each level's own typicalHeight (default 3 m), shifting upper levels.
// Selaras dengan presentasi.tsx & tabulasi.tsx.
const TYPICAL_FLOOR_H = 3;
function tipH(lv: { typicalHeight?: number }): number {
  const h = Number(lv.typicalHeight);
  return Number.isFinite(h) && h > 0 ? h : TYPICAL_FLOOR_H;
}
type ExpandedFloor = Level & {
  height: number;
  baseMdpl: number;
  sourceId: string;
  typicalIndex: number;
  typicalTotal: number;
};
function expandLevels(levels: Level[]): ExpandedFloor[] {
  const sorted = [...levels].sort((a, b) => a.mdpl - b.mdpl);
  let shift = 0;
  const adjusted = sorted.map((lv) => {
    const k = Math.max(1, Math.round(lv.typicalCount ?? 1));
    const h = tipH(lv);
    const base = lv.mdpl + shift;
    shift += (k - 1) * h;
    return { lv, k, base, h };
  });
  const out: ExpandedFloor[] = [];
  for (let i = 0; i < adjusted.length; i++) {
    const { lv, k, base, h } = adjusted[i];
    const next = adjusted[i + 1];
    if (k === 1) {
      const hh = next ? Math.max(0.1, next.base - base) : 4;
      out.push({ ...lv, baseMdpl: base, height: hh, sourceId: lv.id, typicalIndex: 0, typicalTotal: 1 });
    } else {
      for (let j = 0; j < k; j++) {
        out.push({
          ...lv,
          id: `${lv.id}__t${j}`,
          baseMdpl: base + j * h,
          height: h,
          sourceId: lv.id,
          typicalIndex: j,
          typicalTotal: k,
        });
      }
    }
  }
  return out;
}
function levelsWithHeights(levels: Level[]) {
  return expandLevels(levels);
}


// ---------- 3D scene helpers ----------
function ExtrudedFloor({
  points,
  origin,
  mPerPx,
  baseY,
  height,
  color,
  highlighted,
  selected,
  onSelect,
}: {
  points: Point[];
  origin: Point;
  mPerPx: number;
  baseY: number;
  height: number;
  color: string;
  highlighted: boolean;
  selected?: boolean;
  onSelect?: () => void;
}) {
  const geometry = useMemo(() => {
    if (points.length < 3 || height <= 0) return null;
    const shape = new THREE.Shape();
    points.forEach((p, i) => {
      const x = (p.x - origin.x) * mPerPx;
      // Sketsa: +x kanan, +y bawah. Pakai +y apa adanya pada shape lalu
      // rotateX(+π/2) agar +y(sketsa) menjadi +Z(scene) — tidak ter-mirror.
      const y = (p.y - origin.y) * mPerPx;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    });
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: height,
      bevelEnabled: false,
    });
    // rotateX(+π/2): shape (x,y) → world (x, 0, y); ekstrusi +z → world -y.
    // Lalu balik tanda baseY dengan scale.y = -1 supaya bangunan naik ke atas.
    geo.rotateX(Math.PI / 2);
    geo.scale(1, -1, 1);
    return geo;
  }, [points, origin.x, origin.y, mPerPx, height]);


  if (!geometry) return null;

  return (
    <group position={[0, baseY, 0]}>
      <mesh
        geometry={geometry}
        castShadow
        receiveShadow
        onClick={onSelect ? (event) => { event.stopPropagation(); onSelect(); } : undefined}
      >
        <meshStandardMaterial
          color={color}
          roughness={0.7}
          metalness={0.05}
          side={THREE.DoubleSide}
          emissive={highlighted ? color : "#000000"}
          emissiveIntensity={highlighted ? 0.18 : 0}
        />
        <Edges threshold={15} color={selected ? "#d97706" : highlighted ? "#0a0a0a" : "#1a1a1a"} />
      </mesh>
    </group>
  );
}

// Atap (pelana/limasan) — extrude otomatis dari footprint sketsa.
function RoofMesh({
  roof,
  origin,
  mPerPx,
  baseY,
  color,
  highlighted,
}: {
  roof: Roof;
  origin: Point;
  mPerPx: number;
  baseY: number;
  color: string;
  highlighted: boolean;
}) {
  const geometry = useMemo(() => {
    const pos = buildRoofMeshPositions({ roof, origin, mPerPx, baseY });
    if (!pos) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return geo;
  }, [roof, origin.x, origin.y, mPerPx, baseY]);

  if (!geometry) return null;
  return (
    <mesh geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial
        color={color}
        roughness={0.75}
        metalness={0.05}
        side={THREE.DoubleSide}
        emissive={highlighted ? color : "#000000"}
        emissiveIntensity={highlighted ? 0.18 : 0}
      />
      <Edges threshold={20} color={highlighted ? "#0a0a0a" : "#1a1a1a"} />
    </mesh>
  );
}

// Floor slab — top struktur 50 mm di bawah FFL, extrude ke bawah, mendukung holes.
function FloorSlab({
  outer,
  holes,
  origin,
  mPerPx,
  topY,
  thickness,
  color,
  highlighted,
  selected,
  onSelect,
}: {
  outer: Point[];
  holes?: Point[][];
  origin: Point;
  mPerPx: number;
  topY: number;
  thickness: number;
  color: string;
  highlighted: boolean;
  selected?: boolean;
  onSelect?: () => void;
}) {
  const geometry = useMemo(() => {
    if (outer.length < 3 || thickness <= 0) return null;
    const shape = new THREE.Shape();
    outer.forEach((p, i) => {
      const x = (p.x - origin.x) * mPerPx;
      const y = (p.y - origin.y) * mPerPx;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    });
    shape.closePath();
    for (const hole of holes ?? []) {
      if (hole.length < 3) continue;
      const path = new THREE.Path();
      hole.forEach((p, i) => {
        const x = (p.x - origin.x) * mPerPx;
        const y = (p.y - origin.y) * mPerPx;
        if (i === 0) path.moveTo(x, y);
        else path.lineTo(x, y);
      });
      path.closePath();
      shape.holes.push(path);
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
    geo.rotateX(Math.PI / 2);
    geo.scale(1, -1, 1);
    return geo;
  }, [outer, holes, origin.x, origin.y, mPerPx, thickness]);

  if (!geometry) return null;

  // baseY = topY - thickness, supaya top face berada di topY.
  return (
    <group position={[0, topY - thickness, 0]}>
      <mesh
        geometry={geometry}
        castShadow
        receiveShadow
        onClick={onSelect ? (event) => { event.stopPropagation(); onSelect(); } : undefined}
      >
        <meshStandardMaterial
          color={color}
          roughness={0.6}
          metalness={0.08}
          side={THREE.DoubleSide}
          emissive={highlighted ? color : "#000000"}
          emissiveIntensity={highlighted ? 0.18 : 0}
        />
        <Edges threshold={15} color={selected ? "#d97706" : highlighted ? "#0a0a0a" : "#1a1a1a"} />
      </mesh>
    </group>
  );
}

function VertexEditor({
  points,
  origin,
  mPerPx,
  baseY,
  selectedIndex,
  onSelect,
  onCommit,
  onDraggingChange,
}: {
  points: Point[];
  origin: Point;
  mPerPx: number;
  baseY: number;
  selectedIndex?: number;
  onSelect: (index: number) => void;
  onCommit: (index: number, world: THREE.Vector3) => void;
  onDraggingChange: (dragging: boolean) => void;
}) {
  const controlRef = useRef<any>(null);
  const markerRef = useRef<THREE.Mesh>(null);
  const startRef = useRef(new THREE.Vector3());
  const [offset, setOffset] = useState(new THREE.Vector3());
  const point = selectedIndex === undefined ? null : points[selectedIndex];
  const selectedPosition = point
    ? new THREE.Vector3(
        (point.x - origin.x) * mPerPx,
        baseY,
        (point.y - origin.y) * mPerPx,
      )
    : null;

  useEffect(() => {
    if (!point || !markerRef.current) return;
    markerRef.current.position.set(
      (point.x - origin.x) * mPerPx,
      baseY,
      (point.y - origin.y) * mPerPx,
    );
  }, [point, origin.x, origin.y, mPerPx, baseY]);

  return (
    <>
      {points.map((vertex, index) => (
        selectedIndex === index ? null : (
        <mesh
          key={index}
          position={[(vertex.x - origin.x) * mPerPx, baseY, (vertex.y - origin.y) * mPerPx]}
          onPointerDown={(event) => {
            event.stopPropagation();
            onSelect(index);
          }}
        >
          <sphereGeometry args={[0.15, 16, 16]} />
          <meshBasicMaterial color="#ffffff" depthTest={false} />
        </mesh>
        )
      ))}
      {point && selectedPosition && selectedIndex !== undefined && (
        <TransformControls
          key={`${selectedIndex}-${point.x}-${point.y}-${baseY}`}
          ref={controlRef}
          mode="translate"
          space="world"
          size={1.45}
          translationSnap={0.5}
          showX
          showY
          showZ
          onMouseDown={() => {
            if (markerRef.current) startRef.current.copy(markerRef.current.position);
            setOffset(new THREE.Vector3());
            onDraggingChange(true);
          }}
          onObjectChange={() => {
            if (markerRef.current) setOffset(markerRef.current.position.clone().sub(startRef.current));
          }}
          onMouseUp={() => {
            onDraggingChange(false);
            if (markerRef.current) onCommit(selectedIndex, markerRef.current.position.clone());
          }}
        >
          <mesh
            ref={markerRef}
            position={selectedPosition}
            renderOrder={1000}
          >
            <sphereGeometry args={[0.2, 20, 20]} />
            <meshBasicMaterial color="#f59e0b" depthTest={false} depthWrite={false} />
            <Html center position={[0, 0.45, 0]}>
              <div className="whitespace-nowrap rounded bg-background/95 px-2 py-1 text-[11px] font-semibold text-foreground shadow">
                ΔX {offset.x.toFixed(2)} m · ΔY {offset.z.toFixed(2)} m · ΔZ {offset.y.toFixed(2)} m
              </div>
            </Html>
          </mesh>
        </TransformControls>
      )}
    </>
  );
}



function GroundPlane({
  points,
  origin,
  mPerPx,
  y,
}: {
  points: Point[];
  origin: Point;
  mPerPx: number;
  y: number;
}) {
  const geometry = useMemo(() => {
    if (points.length < 3) return null;
    const shape = new THREE.Shape();
    points.forEach((p, i) => {
      const x = (p.x - origin.x) * mPerPx;
      const y = (p.y - origin.y) * mPerPx;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    });
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(Math.PI / 2);
    geo.scale(1, -1, 1);
    return geo;

  }, [points, origin.x, origin.y, mPerPx]);
  if (!geometry) return null;
  return (
    <mesh geometry={geometry} position={[0, y, 0]} receiveShadow>
      <meshStandardMaterial color="#e7e5e0" side={THREE.DoubleSide} />
    </mesh>
  );
}

// ---------- Structural Columns (Modul Struktur) ----------
function StructuralColumns({
  sketch,
  origin,
  mPerPx,
  baseMdpl,
  colorMode,
  visibleGrids,
}: {
  sketch: Sketch;
  origin: Point;
  mPerPx: number;
  baseMdpl: number;
  colorMode: "sketch" | "bw";
  visibleGrids?: Record<number, boolean>;
}) {
  const grids = useMemo(
    () => collectGrids(sketch.structuralGrid, sketch.structuralGridExtras),
    [sketch.structuralGrid, sketch.structuralGridExtras],
  );
  const sortedLevels = useMemo(
    () => [...(sketch.levels ?? [])].sort((a, b) => a.mdpl - b.mdpl),
    [sketch.levels],
  );
  const items = useMemo(() => {
    if (!grids.length) return [] as Array<{
      key: string; x: number; z: number; y: number; h: number; size: number; rotY: number; round: boolean;
    }>;
    const out: Array<{ key: string; x: number; z: number; y: number; h: number; size: number; rotY: number; round: boolean }> = [];
    const expandedFloors = expandLevels(sketch.levels ?? []);
    const levelById = new Map(sortedLevels.map((level) => [level.id, level]));
    const supportInputs = new Map<string, ReturnType<typeof detail3dInputForSketch>>();
    const pxPerMeter = mPerPx > 0 ? 1 / mPerPx : 1;

    for (let gi = 0; gi < grids.length; gi++) {
      if (visibleGrids && visibleGrids[gi] === false) continue;
      const grid = grids[gi];

      const colM = grid.colSizeCm / 100;
      const ox = (grid.origin.x - origin.x) * mPerPx;
      const oz = (grid.origin.y - origin.y) * mPerPx;
      const rotDeg = Number(grid.rotation) || 0;
      const rotRad = (rotDeg * Math.PI) / 180;
      const cosR = Math.cos(rotRad);
      const sinR = Math.sin(rotRad);
      for (const floor of expandedFloors) {
        const lv = levelById.get(floor.sourceId);
        if (!lv || !levelInRange(grid, lv, sortedLevels)) continue;
        const { spansX, spansY } = spansForLevel(grid, floor.sourceId);
        let supportInput = supportInputs.get(floor.sourceId);
        if (!supportInput) {
          supportInput = detail3dInputForSketch(sketch, floor.sourceId, pxPerMeter);
          supportInputs.set(floor.sourceId, supportInput);
        }
        const yBase = floor.baseMdpl - baseMdpl - FLOOR_FINISH_THICKNESS_M;
        for (const cp of gridColumnPoints(grid, floor.sourceId, spansX, spansY)) {
          const center = gridLocalToWorld(grid, cp.mx, cp.my, pxPerMeter);
          const top = floor.baseMdpl - baseMdpl + detail3dColumnTopAt(supportInput, center);
          const columnHeight = top - yBase;
          if (!(columnHeight > 1e-4)) continue;
          // Rotasi sumbu grid (CW positif di 2D = CW di bidang XZ ketika dilihat dari atas).
          const lx = cp.mx;
          const lz = cp.my;
          const rx = lx * cosR - lz * sinR;
          const rz = lx * sinR + lz * cosR;
          out.push({
            key: `g${gi}_${floor.id}_${cp.key}`,
            x: ox + rx,
            z: oz + rz,
            y: (yBase + top) / 2,
            h: columnHeight,
            size: colM,
            rotY: -rotRad,
            round: isCircularColumn(grid),
          });
        }
      }
    }
    return out;
  }, [grids, sortedLevels, sketch, origin.x, origin.y, mPerPx, baseMdpl, visibleGrids]);


  if (items.length === 0) return null;
  const col = "#ffffff";
  return (
    <group>
      {items.map((it) => (
        <mesh key={it.key} position={[it.x, it.y, it.z]} rotation={[0, it.rotY, 0]} castShadow receiveShadow>
          {it.round
            ? <cylinderGeometry args={[it.size / 2, it.size / 2, it.h, 32]} />
            : <boxGeometry args={[it.size, it.h, it.size]} />}
          <meshStandardMaterial color={col} roughness={0.7} metalness={0.05} />
          <Edges threshold={15} color="#444444" />
        </mesh>
      ))}
    </group>
  );
}




function Scene({
  sketch,
  highlightLevelId,
  sunHour,
  colorMode,
  noLight,
  visibleLevels,
  visibleGrids,
  showMap,
  showOsm = true,
  editMode,
  deleteMode,
  osmHidden,
  onOsmDelete,
  osmOverrides,
  onOsmHeight,
  vertexEditMode,
  vertexSelection,
  onVertexSelection,
  onVertexCommit,
  onGizmoDragging,
}: {
  sketch: Sketch;
  highlightLevelId: string | null;
  sunHour: number;
  colorMode: "sketch" | "bw";
  noLight: boolean;
  visibleLevels?: Record<string, boolean>;
  visibleGrids?: Record<number, boolean>;
  showMap?: boolean;
  showOsm?: boolean;
  editMode?: boolean;
  deleteMode?: boolean;
  osmHidden?: Record<string, boolean>;
  onOsmDelete?: (id: string) => void;
  osmOverrides?: Record<string, number>;
  onOsmHeight?: (id: string, h: number) => void;
  vertexEditMode?: boolean;
  vertexSelection?: VertexSelection | null;
  onVertexSelection?: (selection: VertexSelection | null) => void;
  onVertexCommit?: (selection: VertexSelection, world: THREE.Vector3, origin: Point, mPerPx: number, baseY: number) => void;
  onGizmoDragging?: (dragging: boolean) => void;
}) {
  const isLevelVisible = (id: string | undefined | null) =>
    !id ? true : visibleLevels?.[id] !== false;
  const mPerPx = metersPerPx(sketch.scale);
  const origin = useMemo(() => computeOrigin(sketch), [sketch]);
  const floors = useMemo(() => expandLevels(sketch.levels), [sketch.levels]);
  const baseMdpl = floors[0]?.baseMdpl ?? 0;
  const groundY = 0 - baseMdpl;

  const lahanLayers = sketch.layers.filter((l) => isLahan(l.name));
  const tamanLayers = sketch.layers.filter((l) => isTaman(l.name));
  const buildLayers = sketch.layers.filter((l) => !isLahan(l.name) && !isVoid(l.name) && !isTaman(l.name));
  const groundLevel = findMdplZeroLevel(sketch.levels) ?? [...sketch.levels].sort((a, b) => a.mdpl - b.mdpl)[0];
  const groundFloor = floors.find((f) => f.sourceId === groundLevel?.id) ?? floors[0];
  const tamanBaseY = (groundFloor?.baseMdpl ?? 0) - baseMdpl;

  // Sun position from SunCalc using geo + current date + chosen hour.
  // North rotation rotates the world so we counter-rotate sun azimuth.
  const sunPos = useMemo(() => {
    const geo = sketch.geo;
    let alt: number;
    let az: number;
    if (!geo || !geo.locked) {
      // Fallback: posisi matahari berdasar jam (kasar) bila lokasi tak terkunci.
      const t = (sunHour - 12) / 6; // -2..2 dari pagi ke sore
      alt = Math.max(0.05, Math.cos((t * Math.PI) / 2) * (Math.PI / 2.2));
      az = (t * Math.PI) / 2; // timur(-) → barat(+)
    } else {
      const d = new Date();
      d.setHours(Math.floor(sunHour), Math.round((sunHour % 1) * 60), 0, 0);
      const sc = SunCalc.getPosition(d, geo.lat, geo.lon);
      const azNorthCW = sc.azimuth + Math.PI;
      const north = ((Number(sketch.northRotation) || 0) * Math.PI) / 180;
      az = azNorthCW - north;
      alt = sc.altitude;
    }
    const altClamped = Math.max(0.02, alt);
    const dist = 120;
    const horiz = Math.cos(altClamped) * dist;
    const x = Math.sin(az) * horiz;
    const z = -Math.cos(az) * horiz;
    const y = Math.sin(altClamped) * dist;

    // Intensitas — naik tajam di siang, lebih terang dari sebelumnya.
    const sAlt = Math.sin(altClamped);
    const intensity = Math.max(0.15, Math.min(3.2, sAlt * 3.2 + 0.2));

    // Warna matahari: hangat saat altitude rendah (golden hour), netral cerah saat tinggi.
    const warm = Math.pow(1 - Math.min(1, sAlt / 0.5), 1.4); // 0 saat tinggi, 1 saat horizon
    const r = 1.0;
    const g = 1.0 - 0.35 * warm;
    const b = 1.0 - 0.75 * warm;
    const color = new THREE.Color(r, g, b).getStyle();

    // Langit & ambient menyesuaikan altitude.
    const skyAmb = Math.max(0.45, Math.min(0.95, 0.5 + sAlt * 0.5));
    const hemiI = Math.max(0.4, Math.min(0.9, 0.4 + sAlt * 0.55));
    const skyTop = warm > 0.5 ? "#ffd9a8" : "#cfe6ff";
    const skyGround = "#cfcabf";

    return { x, y, z, intensity, color, skyAmb, hemiI, skyTop, skyGround };
  }, [sketch.geo, sketch.northRotation, sunHour]);

  return (
    <>
      {noLight ? (
        <ambientLight intensity={1.0} />
      ) : (
        <>
          <ambientLight intensity={sunPos.skyAmb} color="#ffffff" />
          <directionalLight
            position={[sunPos.x, sunPos.y, sunPos.z]}
            intensity={sunPos.intensity}
            color={sunPos.color}
            castShadow
            shadow-mapSize-width={4096}
            shadow-mapSize-height={4096}
            shadow-camera-left={-80}
            shadow-camera-right={80}
            shadow-camera-top={80}
            shadow-camera-bottom={-80}
            shadow-camera-near={0.5}
            shadow-camera-far={400}
            shadow-bias={-0.0002}
            shadow-normalBias={0.02}
            shadow-radius={2}
          />
          <hemisphereLight args={[sunPos.skyTop, sunPos.skyGround, sunPos.hemiI]} />
        </>
      )}

      {lahanLayers.map((ly) => {
        const lvId = ly.levelId ?? groundLevel?.id;
        return (
          <group
            key={`lahangrp_${ly.id}`}
            name={`levelGroupLahan_${lvId ?? "none"}`}
            visible={isLevelVisible(lvId)}
          >
            <GroundPlane points={ly.points} origin={origin} mPerPx={mPerPx} y={groundY - 0.02} />
          </group>
        );
      })}

      <Grid
        args={[200, 200]}
        cellSize={1}
        cellThickness={0.5}
        cellColor={colorMode === "bw" ? "#bfbfbf" : "#cfcfcf"}
        sectionSize={10}
        sectionThickness={1}
        sectionColor={colorMode === "bw" ? "#808080" : "#9a9a9a"}
        position={[0, groundY - 0.01, 0]}
        fadeDistance={120}
        fadeStrength={1}
        infiniteGrid
      />

      {floors.map((lv) => {
        const layersOfLevel = buildLayers.filter((l) => l.levelId === lv.sourceId);
        return (
          <group
            key={`lvgrp_${lv.id}`}
            name={`levelGroup_${lv.sourceId}`}
            visible={isLevelVisible(lv.sourceId)}
          >
            {layersOfLevel.map((ly, idx) => {
              const override = roomExtrudeOverride(ly.name);
              if (override && override.height <= 0) return null;
              const sketchColor = solidColorForRoomName(ly.name,
                ly.color?.replace(/rgba?\(([^)]+)\)/, (_, body) => {
                  const parts = body.split(",").map((s: string) => s.trim());
                  return `rgb(${parts[0]}, ${parts[1]}, ${parts[2]})`;
                }) || "#e85d3a");
              const baseColor = override ? override.color : sketchColor;
              const color = colorMode === "bw" ? "#dcdcdc" : baseColor;
              const h = override ? override.height : lv.height;
              const baseY = lv.baseMdpl - baseMdpl + (override ? override.baseDelta : 0);
              return (
                <ExtrudedFloor
                  key={`${lv.id}_${ly.id}_${idx}`}
                  points={ly.points}
                  origin={origin}
                  mPerPx={mPerPx}
                  baseY={baseY}
                  height={h}
                  color={color}
                  highlighted={highlightLevelId === lv.sourceId}
                  selected={vertexSelection?.kind === "layer" && vertexSelection.objectId === ly.id}
                  onSelect={vertexEditMode ? () => onVertexSelection?.({ kind: "layer", objectId: ly.id, levelId: lv.sourceId }) : undefined}
                />
              );
            })}
          </group>
        );
      })}

      {tamanLayers.map((ly, idx) => {
        const lvId = ly.levelId ?? groundLevel?.id;
        return (
          <group
            key={`tamangrp_${ly.id}_${idx}`}
            name={`levelGroupTaman_${lvId ?? "none"}`}
            visible={isLevelVisible(lvId)}
          >
            <ExtrudedFloor
              points={ly.points}
              origin={origin}
              mPerPx={mPerPx}
              baseY={tamanBaseY}
              height={0.1}
              color={colorMode === "bw" ? "#cfcfcf" : TAMAN_GREEN}
              highlighted={false}
            />
          </group>
        );
      })}

      {(sketch.floors ?? []).flatMap((fl) => {
        const lvl = sketch.levels.find((l) => l.id === fl.levelId);
        if (!lvl) return [];
        const thick = normalizeFloorThicknessMm(fl.thicknessMm) / 1000;
        const slabColor = colorMode === "bw" ? "#c8c8c8" : "#a8a29e";
        // Replikasi sesuai expansion typical level: tiap instance level
        // hanya 1 slab di lantai level (baseMdpl), bukan di puncak level.
        const instances = floors.filter((f) => f.sourceId === lvl.id);
        return instances.map((inst) => {
          const topY = inst.baseMdpl - baseMdpl - FLOOR_FINISH_THICKNESS_M;
          return (
            <group
              key={`slabgrp_${fl.id}_${inst.typicalIndex}`}
              name={`levelGroupSlab_${lvl.id}_${inst.typicalIndex}`}
              visible={isLevelVisible(lvl.id)}
            >
              <FloorSlab
                outer={fl.outer}
                holes={fl.holes}
                origin={origin}
                mPerPx={mPerPx}
                topY={topY}
                thickness={thick}
                color={slabColor}
                highlighted={highlightLevelId === lvl.id}
                selected={vertexSelection?.kind === "floor" && vertexSelection.objectId === fl.id}
                onSelect={vertexEditMode ? () => onVertexSelection?.({ kind: "floor", objectId: fl.id, levelId: lvl.id }) : undefined}
              />
            </group>
          );
        });
      })}

      {vertexEditMode && vertexSelection && (() => {
        const level = sketch.levels.find((item) => item.id === vertexSelection.levelId);
        const baseY = (level?.mdpl ?? baseMdpl) - baseMdpl;
        const contours = vertexSelection.kind === "layer"
          ? [{ points: sketch.layers.find((item) => item.id === vertexSelection.objectId)?.points, holeIndex: undefined }]
          : (() => {
              const floor = sketch.floors?.find((item) => item.id === vertexSelection.objectId);
              return floor
                ? [{ points: floor.outer, holeIndex: undefined }, ...(floor.holes ?? []).map((points, holeIndex) => ({ points, holeIndex }))]
                : [];
            })();
        return contours.map((contour, contourIndex) => contour.points ? (
          <VertexEditor
            key={`${vertexSelection.objectId}_${contourIndex}`}
            points={contour.points}
            origin={origin}
            mPerPx={mPerPx}
            baseY={baseY}
            selectedIndex={vertexSelection.holeIndex === contour.holeIndex ? vertexSelection.pointIndex : undefined}
            onSelect={(pointIndex) => onVertexSelection?.({ ...vertexSelection, pointIndex, holeIndex: contour.holeIndex })}
            onCommit={(pointIndex, world) => onVertexCommit?.({ ...vertexSelection, pointIndex, holeIndex: contour.holeIndex }, world, origin, mPerPx, baseY)}
            onDraggingChange={(dragging) => onGizmoDragging?.(dragging)}
          />
        ) : null);
      })()}



      {(sketch.roofs ?? []).map((rf) => {
        const lvl = sketch.levels.find((l) => l.id === rf.levelId);
        const lvlMdpl = lvl ? lvl.mdpl : baseMdpl;
        const baseY = lvlMdpl - baseMdpl + (rf.baseHeightM ?? 0);
        return (
          <group
            key={`roofgrp_${rf.id}`}
            name={`levelGroupRoof_${rf.levelId}`}
            visible={isLevelVisible(rf.levelId)}
          >
            <RoofMesh
              roof={rf}
              origin={origin}
              mPerPx={mPerPx}
              baseY={baseY}
              color={colorMode === "bw" ? "#bdbdbd" : "#8d6e63"}
              highlighted={highlightLevelId === rf.levelId}
            />
          </group>
        );
      })}

      <StructuralColumns
        sketch={sketch}
        origin={origin}
        mPerPx={mPerPx}
        baseMdpl={baseMdpl}
        colorMode={colorMode}
        visibleGrids={visibleGrids}
      />

      {sketch.geo && sketch.geo.locked && Number.isFinite(sketch.geo.lat) && Number.isFinite(sketch.geo.lon) && (
        <>
          {showMap && (
            <MapGround
              geo={sketch.geo}
              origin={origin}
              mPerPx={mPerPx}
              bound={Math.max(80, 350 * 0.6)}
              groundY={groundY - 0.02}
            />
          )}
          <OsmRoadsLayer
            geo={sketch.geo}
            origin={origin}
            mPerPx={mPerPx}
            radiusM={350}
            groundY={groundY}
            rotationDeg={Number((sketch.geo as any).mapRotation) || 0}
          />
          <OsmBuildingsLayer
            geo={sketch.geo}
            origin={origin}
            mPerPx={mPerPx}
            radiusM={350}
            groundY={groundY}
            colorMode={colorMode}
            editMode={editMode}
            deleteMode={deleteMode}
            hiddenIds={osmHidden}
            onDelete={onOsmDelete}
            heightOverrides={osmOverrides}
            onHeightChange={onOsmHeight}
            rotationDeg={Number((sketch.geo as any).mapRotation) || 0}
            visible={showOsm}
          />

        </>
      )}
    </>
  );
}

// ---------- Library grid (shared) ----------
function LibraryGrid({
  shots,
  onDownload,
  onRemove,
}: {
  shots: { id: string; dataUrl: string; ts: number }[];
  onDownload: (s: { dataUrl: string; ts: number }) => void;
  onRemove: (id: string) => void;
}) {
  if (shots.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        Belum ada screenshot. Klik tombol <span className="font-medium">Screenshot</span> di atas kanvas.
      </p>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
      {shots.map((s) => (
        <div
          key={s.id}
          className="group relative overflow-hidden rounded-md border border-border/60 bg-background"
        >
          <img
            src={s.dataUrl}
            alt="screenshot"
            className="block aspect-[4/3] w-full cursor-pointer object-cover"
            onClick={() => onDownload(s)}
          />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemove(s.id);
            }}
            className="absolute right-1 top-1 rounded bg-black/60 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100 hover:bg-red-600/90"
            aria-label="Hapus screenshot"
          >
            <Trash2 className="h-3 w-3" />
          </button>
          <div className="absolute inset-x-0 bottom-0 flex items-center bg-black/55 px-1.5 py-0.5 text-[9px] text-white opacity-0 transition-opacity group-hover:opacity-100">
            <span className="font-mono">
              {new Date(s.ts).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

function R3FRefCapture({
  target,
}: {
  target: React.MutableRefObject<{ gl: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera } | null>;
}) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    target.current = { gl, scene, camera };
  }, [gl, scene, camera, target]);
  return null;
}

// Vertical perspective correction: forces the camera's forward vector to be
// horizontal (so vertical edges in the world stay vertical in the image)
// and compensates the framing via a lens-shift on the projection matrix.
function VerticalPerspectiveCorrection({
  controlsRef,
}: {
  controlsRef: React.MutableRefObject<any>;
}) {
  const { size } = useThree();
  useEffect(() => {
    return () => {
      const ctrl = controlsRef.current;
      const cam = ctrl?.object as THREE.PerspectiveCamera | undefined;
      if (cam && (cam as any).isPerspectiveCamera) {
        cam.clearViewOffset();
      }
    };
  }, [controlsRef]);
  useFrame(() => {
    const ctrl = controlsRef.current;
    if (!ctrl?.object) return;
    const cam = ctrl.object as THREE.PerspectiveCamera;
    if (!(cam as any).isPerspectiveCamera) return;
    const target = ctrl.target as THREE.Vector3;
    const dx = target.x - cam.position.x;
    const dz = target.z - cam.position.z;
    const dy = target.y - cam.position.y;
    const horiz = Math.hypot(dx, dz);
    if (horiz < 1e-3) return;
    // Force the camera to look horizontally (same height as itself)
    cam.up.set(0, 1, 0);
    cam.lookAt(target.x, cam.position.y, target.z);
    // Lens-shift the projection so the target stays framed vertically
    const fovY = (cam.fov * Math.PI) / 180;
    const ndcY = dy / horiz / Math.tan(fovY / 2);
    const shiftPx = -ndcY * (size.height / 2);
    cam.setViewOffset(size.width, size.height, 0, shiftPx, size.width, size.height);
  });
  return null;
}

// ---------- Per-sketch viewer card ----------
function SketchViewer({
  sketch,
  onChange,
}: {
  sketch: Sketch;
  onChange: (patch: Partial<Sketch>) => void;
}) {
  const [highlight, setHighlight] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [sunHour, setSunHour] = useState(12);
  const [projection, setProjection] = useState<"persp" | "axon">("persp");
  const [colorMode, setColorMode] = useState<"sketch" | "bw">("sketch");
  const [libraryOpen, setLibraryOpen] = useState(true);
  const [shots, setShots] = useState<{ id: string; dataUrl: string; ts: number }[]>([]);
  const [noLight, setNoLight] = useState(false);
  const [autoTilt, setAutoTilt] = useState(false);
  const [hasSavedView, setHasSavedView] = useState(false);
  const [visibleLevels, setVisibleLevels] = useState<Record<string, boolean>>({});
  const [visibleGrids, setVisibleGrids] = useState<Record<number, boolean>>({});
  const geoLocked = !!(
    sketch.geo &&
    sketch.geo.locked &&
    Number.isFinite(sketch.geo.lat) &&
    Number.isFinite(sketch.geo.lon)
  );
  const [showMap, setShowMap] = useState<boolean>(geoLocked);
  useEffect(() => { setShowMap(geoLocked); }, [geoLocked]);
  const [showOsm, setShowOsm] = useState(true);
  const [editMode, setEditMode] = useState(false);
  const [delMode, setDelMode] = useState(false);
  const [vertexEditMode, setVertexEditMode] = useState(false);
  const [vertexSelection, setVertexSelection] = useState<VertexSelection | null>(null);
  const [gizmoDragging, setGizmoDragging] = useState(false);
  const osmKey = `dabidabis_osmH_${sketch.id}`;
  const osmDelKey = `dabidabis_osmDel_${sketch.id}`;
  const [osmHidden, setOsmHidden] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try {
      const raw = localStorage.getItem(osmDelKey);
      setOsmHidden(raw ? JSON.parse(raw) : {});
    } catch { setOsmHidden({}); }
  }, [osmDelKey]);
  const handleOsmDelete = useCallback((id: string) => {
    setOsmHidden((prev) => {
      const next = { ...prev, [id]: true };
      try { localStorage.setItem(osmDelKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, [osmDelKey]);
  const resetOsmDeleted = useCallback(() => {
    setOsmHidden({});
    try { localStorage.removeItem(osmDelKey); } catch { /* ignore */ }
  }, [osmDelKey]);
  const [osmOverrides, setOsmOverrides] = useState<Record<string, number>>({});
  useEffect(() => {
    try {
      const raw = localStorage.getItem(osmKey);
      setOsmOverrides(raw ? JSON.parse(raw) : {});
    } catch { setOsmOverrides({}); }
  }, [osmKey]);
  const handleOsmHeight = useCallback((id: string, h: number) => {
    setOsmOverrides((prev) => {
      const next = { ...prev, [id]: h };
      try { localStorage.setItem(osmKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, [osmKey]);
  // Ensure new levels default to visible (true) without clobbering user toggles.
  useEffect(() => {
    setVisibleLevels((prev) => {
      let changed = false;
      const next: Record<string, boolean> = { ...prev };
      for (const lv of sketch.levels) {
        if (next[lv.id] === undefined) {
          next[lv.id] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [sketch.levels]);
  const gridList = useMemo(
    () => collectGrids(sketch.structuralGrid, sketch.structuralGridExtras),
    [sketch.structuralGrid, sketch.structuralGridExtras],
  );
  useEffect(() => {
    setVisibleGrids((prev) => {
      let changed = false;
      const next: Record<number, boolean> = { ...prev };
      for (let i = 0; i < gridList.length; i++) {
        if (next[i] === undefined) {
          next[i] = true;
          changed = true;
        }
      }
      // Clean up indices beyond current grid count
      for (const k of Object.keys(next)) {
        const idx = Number(k);
        if (idx >= gridList.length) {
          delete next[idx];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [gridList.length]);
  const canvasRef = useRef<HTMLDivElement>(null);
  const orbitRef = useRef<any>(null);
  const r3fRef = useRef<{ gl: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera } | null>(null);

  const commitVertex = useCallback((
    selection: VertexSelection,
    world: THREE.Vector3,
    origin: Point,
    mPerPx: number,
    baseY: number,
  ) => {
    if (selection.pointIndex === undefined) return;
    const nextPoint = {
      x: origin.x + world.x / mPerPx,
      y: origin.y + world.z / mPerPx,
    };
    const verticalDelta = world.y - baseY;
    if (selection.kind === "layer") {
      const layers = sketch.layers.map((layer) => layer.id === selection.objectId
        ? { ...layer, points: layer.points.map((point, index) => index === selection.pointIndex ? nextPoint : point) }
        : layer);
      const levels = Math.abs(verticalDelta) < 0.001 ? sketch.levels : sketch.levels.map((level) =>
        level.id === selection.levelId ? { ...level, mdpl: level.mdpl + verticalDelta } : level);
      onChange({ layers, levels });
      return;
    }
    const floors = (sketch.floors ?? []).map((floor) => {
      if (floor.id !== selection.objectId) return floor;
      if (selection.holeIndex === undefined) {
        return { ...floor, outer: floor.outer.map((point, index) => index === selection.pointIndex ? nextPoint : point) };
      }
      return {
        ...floor,
        holes: (floor.holes ?? []).map((hole, holeIndex) => holeIndex === selection.holeIndex
          ? hole.map((point, index) => index === selection.pointIndex ? nextPoint : point)
          : hole),
      };
    });
    const levels = Math.abs(verticalDelta) < 0.001 ? sketch.levels : sketch.levels.map((level) =>
      level.id === selection.levelId ? { ...level, mdpl: level.mdpl + verticalDelta } : level);
    onChange({ floors, levels });
  }, [sketch.layers, sketch.levels, sketch.floors, onChange]);

  const viewKey = `dabidabis_model3d_view_${sketch.id}`;
  useEffect(() => {
    try {
      setHasSavedView(!!localStorage.getItem(viewKey));
    } catch {
      setHasSavedView(false);
    }
  }, [viewKey]);

  const savePerspectiveView = useCallback(() => {
    const ctrl = orbitRef.current;
    if (!ctrl?.object) return;
    const cam = ctrl.object as THREE.Camera;
    const t = ctrl.target as THREE.Vector3;
    const payload = {
      pos: [cam.position.x, cam.position.y, cam.position.z],
      target: [t.x, t.y, t.z],
    };
    try {
      localStorage.setItem(viewKey, JSON.stringify(payload));
      setHasSavedView(true);
    } catch {
      // ignore
    }
  }, [viewKey]);

  const restorePerspectiveView = useCallback(() => {
    const ctrl = orbitRef.current;
    if (!ctrl?.object) return;
    try {
      const raw = localStorage.getItem(viewKey);
      if (!raw) return;
      const { pos, target } = JSON.parse(raw) as { pos: number[]; target: number[] };
      ctrl.object.position.set(pos[0], pos[1], pos[2]);
      ctrl.target.set(target[0], target[1], target[2]);
      ctrl.update();
    } catch {
      // ignore
    }
  }, [viewKey]);

  const shotsKey = `dabidabis_model3d_shots_${sketch.id}`;
  useEffect(() => {
    try {
      const raw = localStorage.getItem(shotsKey);
      if (raw) setShots(JSON.parse(raw));
      else setShots([]);
    } catch {
      setShots([]);
    }
  }, [shotsKey]);
  const saveShots = useCallback(
    (next: { id: string; dataUrl: string; ts: number }[]) => {
      setShots(next);
      // localStorage punya quota ~5MB. Bila penuh, kecilkan list secara progresif
      // agar screenshot terbaru (mis. aksonometri) tetap tersimpan dan terbaca
      // oleh slide "Komposisi Ruang".
      let attempt = next.slice();
      for (let i = 0; i < 10; i++) {
        try {
          localStorage.setItem(shotsKey, JSON.stringify(attempt));
          return;
        } catch {
          if (attempt.length <= 1) {
            try { localStorage.removeItem(shotsKey); } catch { /* ignore */ }
            try { localStorage.setItem(shotsKey, JSON.stringify(attempt)); return; } catch { /* fall through */ }
            return;
          }
          // Buang item paling lama (di akhir array) lalu coba lagi.
          attempt = attempt.slice(0, attempt.length - 1);
          setShots(attempt);
        }
      }
    },
    [shotsKey],
  );
  const takeScreenshot = useCallback(() => {
    const el = canvasRef.current?.querySelector("canvas") as HTMLCanvasElement | null;
    if (!el) return;
    try {
      // JPEG jauh lebih kecil dari PNG → muat lebih banyak shot dalam quota
      // localStorage. Background canvas sudah opaque sehingga JPEG aman.
      const dataUrl = el.toDataURL("image/jpeg", 0.9);
      if (!dataUrl || dataUrl.length < 1000) {
        console.warn("Screenshot kosong — canvas belum siap.");
        return;
      }
      const item = { id: `s_${Date.now()}`, dataUrl, ts: Date.now() };
      saveShots([item, ...shots].slice(0, 12));
    } catch (e) {
      console.error(e);
    }
  }, [shots, saveShots]);
  const removeShot = (id: string) => saveShots(shots.filter((s) => s.id !== id));
  const downloadShot = (s: { dataUrl: string; ts: number }) => {
    const a = document.createElement("a");
    a.href = s.dataUrl;
    a.download = `${(sketch.title || "model").replace(/[^a-zA-Z0-9_-]+/g, "_")}_${s.ts}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  const takeHiResScreenshot = useCallback((targetW: number, label: string) => {
    const r = r3fRef.current;
    if (!r) {
      console.warn("Canvas 3D belum siap.");
      return;
    }
    const { gl, scene, camera } = r;
    const prevSize = new THREE.Vector2();
    gl.getSize(prevSize);
    const prevPR = gl.getPixelRatio();
    const aspect = prevSize.x > 0 && prevSize.y > 0 ? prevSize.x / prevSize.y : 16 / 9;
    const targetH = Math.max(1, Math.round(targetW / aspect));
    const persp = (camera as THREE.PerspectiveCamera).isPerspectiveCamera;
    const prevAspect = persp ? (camera as THREE.PerspectiveCamera).aspect : 1;
    try {
      gl.setPixelRatio(1);
      gl.setSize(targetW, targetH, false);
      if (persp) {
        (camera as THREE.PerspectiveCamera).aspect = targetW / targetH;
        (camera as THREE.PerspectiveCamera).updateProjectionMatrix();
      }
      gl.render(scene, camera);
      const dataUrl = gl.domElement.toDataURL("image/jpeg", 0.95);
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `${(sketch.title || "model").replace(/[^a-zA-Z0-9_-]+/g, "_")}_${label}_${Date.now()}.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (e) {
      console.error(e);
    } finally {
      gl.setPixelRatio(prevPR);
      gl.setSize(prevSize.x, prevSize.y, false);
      if (persp) {
        (camera as THREE.PerspectiveCamera).aspect = prevAspect;
        (camera as THREE.PerspectiveCamera).updateProjectionMatrix();
      }
    }
  }, [sketch.title]);
  const take2KScreenshot = useCallback(() => takeHiResScreenshot(2560, "2K"), [takeHiResScreenshot]);
  const take4KScreenshot = useCallback(() => takeHiResScreenshot(3840, "4K"), [takeHiResScreenshot]);

  const expanded = useMemo(() => expandLevels(sketch.levels), [sketch.levels]);
  const baseMdpl = expanded[0]?.baseMdpl ?? 0;
  const topMdpl = expanded.length
    ? expanded[expanded.length - 1].baseMdpl + expanded[expanded.length - 1].height
    : 0;
  const totalHeight = topMdpl - baseMdpl;

  // Source levels (one row per user-defined level), sorted by MDPL
  const sourceLevels = useMemo(
    () => [...sketch.levels].sort((a, b) => a.mdpl - b.mdpl),
    [sketch.levels],
  );

  const mPerPx = metersPerPx(sketch.scale);

  // Volume per source level, accounting for typicalCount.
  const volumeData = useMemo(() => {
    const buildLayers = sketch.layers.filter((l) => !isLahan(l.name) && !isVoid(l.name));
    return sourceLevels.map((lv) => {
      const k = Math.max(1, Math.round(lv.typicalCount ?? 1));
      const layers = buildLayers.filter((l) => l.levelId === lv.id);
      const area = layers.reduce((s, l) => s + (l.areaM2 || 0), 0) * k;
      // total height occupied by this source group in 3D
      const floors = expanded.filter((f) => f.sourceId === lv.id);
      const groupHeight = floors.reduce((s, f) => s + f.height, 0);
      return { id: lv.id, name: lv.name, mdpl: lv.mdpl, height: groupHeight, area, volume: area * (groupHeight / Math.max(1, k)), k };
    });
  }, [sketch.layers, sourceLevels, expanded]);

  const totalArea = volumeData.reduce((s, v) => s + v.area, 0);
  const totalVolume = volumeData.reduce((s, v) => s + v.volume, 0);

  const updateLevel = (id: string, patch: Partial<Level>) => {
    onChange({
      levels: sketch.levels.map((lv) => (lv.id === id ? { ...lv, ...patch } : lv)),
    });
  };

  const resetCamera = () => {
    if (orbitRef.current?.reset) orbitRef.current.reset();
  };

  const origin = useMemo(() => computeOrigin(sketch), [sketch]);
  const baseMdpl0 = expanded[0]?.baseMdpl ?? 0;

  const buildExportInputs = useCallback((): MeshInput[] => {
    const buildLayers = sketch.layers.filter(
      (l) => !isLahan(l.name) && !isVoid(l.name),
    );
    const inputs: MeshInput[] = [];
    for (const lv of expanded) {
      const layersOfLevel = buildLayers.filter((l) => l.levelId === lv.sourceId);
      for (const ly of layersOfLevel) {
        const override = roomExtrudeOverride(ly.name);
        if (override && override.height <= 0) continue;
        const rgb = override
          ? override.color
          : solidColorForRoomName(ly.name,
              ly.color?.replace(/rgba?\(([^)]+)\)/, (_, body) => {
                const parts = body.split(",").map((s: string) => s.trim());
                return `rgb(${parts[0]}, ${parts[1]}, ${parts[2]})`;
              }) || "#e85d3a");
        inputs.push({
          name: `${lv.name}_${ly.name}`,
          points: ly.points,
          origin,
          mPerPx,
          baseY: lv.baseMdpl - baseMdpl0 + (override ? override.baseDelta : 0),
          height: override ? override.height : lv.height,
          color: rgb,
        });
      }
    }
    return inputs;
  }, [sketch.layers, expanded, origin, mPerPx, baseMdpl0]);

  const safeTitle = (sketch.title || "model").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 40) || "model";

  const handleExport = useCallback(async (fmt: "obj" | "glb") => {
    const inputs = buildExportInputs();
    const group = buildExportGroup(inputs, safeTitle);
    if (group.children.length === 0) {
      disposeGroup(group);
      alert("Tidak ada geometri yang bisa diekspor.");
      return;
    }
    try {
      if (fmt === "obj") {
        const obj = exportGroupAsObj(group);
        triggerDownload(obj, `${safeTitle}.obj`, "text/plain");
      } else {
        const buf = await exportGroupAsGlb(group);
        triggerDownload(buf, `${safeTitle}.glb`, "model/gltf-binary");
      }
    } catch (e) {
      console.error("Export failed", e);
      alert("Ekspor gagal. Silakan coba lagi.");
    } finally {
      disposeGroup(group);
    }
  }, [buildExportInputs, safeTitle]);


  const viewerBody = (
    <div
      className={cn(
        "grid gap-4",
        fullscreen
          ? "h-full min-h-0 grid-cols-1 grid-rows-[1fr]"
          : "grid-cols-1 lg:grid-cols-[320px_1fr]",
      )}
    >
      {/* Panel manajemen level */}
      {!fullscreen && (
        <div className="rounded-lg border border-border bg-card/40 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold tracking-tight">Manajemen Level (Elevasi)</h3>
            {sourceLevels.length > 0 && (
              <div className="flex gap-1">
                <button
                  type="button"
                  className="rounded border border-border/60 px-2 py-0.5 text-[10px] hover:bg-muted"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    for (const lv of sourceLevels) next[lv.id] = true;
                    setVisibleLevels(next);
                  }}
                >
                  Check all
                </button>
                <button
                  type="button"
                  className="rounded border border-border/60 px-2 py-0.5 text-[10px] hover:bg-muted"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    for (const lv of sourceLevels) next[lv.id] = false;
                    setVisibleLevels(next);
                  }}
                >
                  Uncheck all
                </button>
              </div>
            )}
          </div>
          <div className="space-y-3">
            {sourceLevels.length === 0 && (
              <p className="text-xs text-muted-foreground">Belum ada level.</p>
            )}
            {sourceLevels.map((lv, i) => {
              const k = Math.max(1, Math.round(lv.typicalCount ?? 1));
              const vd = volumeData[i];
              return (
                <div
                  key={lv.id}
                  className={cn(
                    "rounded-md border border-border/60 bg-background/40 p-2",
                    highlight === lv.id && "ring-1 ring-primary",
                  )}
                  onMouseEnter={() => setHighlight(lv.id)}
                  onMouseLeave={() => setHighlight(null)}
                >
                  <label className="mb-2 flex cursor-pointer items-center gap-2 text-[11px] font-medium text-foreground">
                    <Checkbox
                      checked={visibleLevels[lv.id] !== false}
                      onCheckedChange={(c) =>
                        setVisibleLevels((prev) => ({ ...prev, [lv.id]: c !== false }))
                      }
                    />
                    <span>Tampilkan di 3D</span>
                  </label>
                  <div className="grid grid-cols-[1fr_90px] gap-2">
                    <div>
                      <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        Nama Lantai
                      </Label>
                      <Input
                        value={lv.name}
                        onChange={(e) => updateLevel(lv.id, { name: e.target.value })}
                        className="h-8 text-sm"
                      />
                    </div>
                    <div>
                      <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        Elev (m)
                      </Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={lv.mdpl}
                        onChange={(e) =>
                          updateLevel(lv.id, { mdpl: parseFloat(e.target.value) || 0 })
                        }
                        className="h-8 text-sm"
                      />
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>
                      Tinggi:{" "}
                      <span className="font-medium text-foreground">{fmt(vd?.height || 0)} m</span>
                      {k > 1 && (
                        <span className="ml-1 text-primary">· tipikal {k}×</span>
                      )}
                    </span>
                    <span>
                      Luas:{" "}
                      <span className="font-medium text-foreground">
                        {fmt(vd?.area || 0)} m²
                      </span>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>


          <div className="mt-4 space-y-1 rounded-md bg-muted/40 p-3 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Tinggi total</span>
              <span className="font-semibold">{fmt(totalHeight)} m</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total luas lantai</span>
              <span className="font-semibold">{fmt(totalArea)} m²</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total volume</span>
              <span className="font-semibold">{fmt(totalVolume)} m³</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Skala sumber</span>
              <span className="font-mono">{sketch.scale}</span>
            </div>
          </div>

          {gridList.length > 0 && (
            <div className="mt-4 rounded-md border border-border/60 bg-background/40 p-3">
              <div className="mb-2 flex items-center justify-between">
                <h4 className="text-xs font-semibold tracking-tight">Visibilitas Grid Kolom</h4>
                <div className="flex gap-1">
                  <button
                    type="button"
                    className="rounded border border-border/60 px-2 py-0.5 text-[10px] hover:bg-muted"
                    onClick={() => {
                      const next: Record<number, boolean> = {};
                      for (let i = 0; i < gridList.length; i++) next[i] = true;
                      setVisibleGrids(next);
                    }}
                  >
                    Check all
                  </button>
                  <button
                    type="button"
                    className="rounded border border-border/60 px-2 py-0.5 text-[10px] hover:bg-muted"
                    onClick={() => {
                      const next: Record<number, boolean> = {};
                      for (let i = 0; i < gridList.length; i++) next[i] = false;
                      setVisibleGrids(next);
                    }}
                  >
                    Uncheck all
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                {gridList.map((g, gi) => (
                  <label
                    key={gi}
                    className="flex cursor-pointer items-center gap-2 text-[11px] text-foreground"
                  >
                    <Checkbox
                      checked={visibleGrids[gi] !== false}
                      onCheckedChange={(c) =>
                        setVisibleGrids((prev) => ({ ...prev, [gi]: c !== false }))
                      }
                    />
                    <span>
                      Grid Kolom {gi + 1}
                      {g.lineOnly ? (
                        <span className="ml-1 text-muted-foreground">(garis)</span>
                      ) : (
                        <span className="ml-1 text-muted-foreground">
                          ({g.spansX.length + 1}×{g.spansY.length + 1} · {g.colSizeCm}cm)
                        </span>
                      )}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      )}


      {/* Canvas 3D + library */}
      <div className={cn("flex flex-col gap-3", fullscreen && "h-full min-h-0")}>
        <div
          ref={canvasRef}
          className={cn(
            "relative rounded-lg border border-border bg-gradient-to-b from-slate-100 to-slate-300 overflow-hidden",
            fullscreen ? "flex-1 min-h-0" : "h-[520px]",
          )}
        >
          <Canvas
            key={projection}
            shadows={!noLight}
            gl={{ preserveDrawingBuffer: true, antialias: true }}
            dpr={[1, 2]}
          >
            {projection === "persp" ? (
              <PerspectiveCamera
                makeDefault
                position={[25, 22, 25]}
                fov={45}
                near={0.1}
                far={1000}
              />
            ) : (
              <OrthographicCamera
                makeDefault
                position={[40, 40, 40]}
                zoom={18}
                near={-500}
                far={1000}
              />
            )}
            <color attach="background" args={[colorMode === "bw" ? "#f3f3f3" : "#eef1f4"]} />
            <Scene
              sketch={sketch}
              highlightLevelId={highlight}
              sunHour={sunHour}
              colorMode={colorMode}
              noLight={noLight}
              visibleLevels={visibleLevels}
              visibleGrids={visibleGrids}
              showMap={showMap}
              showOsm={showOsm}
              editMode={editMode}
              deleteMode={delMode}
              osmHidden={osmHidden}
              onOsmDelete={handleOsmDelete}
              osmOverrides={osmOverrides}
              onOsmHeight={handleOsmHeight}
              vertexEditMode={vertexEditMode}
              vertexSelection={vertexSelection}
              onVertexSelection={setVertexSelection}
              onVertexCommit={commitVertex}
              onGizmoDragging={setGizmoDragging}
            />
            <OrbitControls
              ref={orbitRef}
              enableDamping
              dampingFactor={0.08}
              enabled={!editMode && !delMode && !vertexEditMode && !gizmoDragging}
              makeDefault
            />
            {projection === "persp" && autoTilt && <VerticalPerspectiveCorrection controlsRef={orbitRef} />}
            <R3FRefCapture target={r3fRef} />
          </Canvas>

          <div className="absolute right-2 top-2 flex flex-wrap justify-end gap-1">
            <Button
              variant={vertexEditMode ? "default" : "secondary"}
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              onClick={() => {
                setVertexEditMode((active) => !active);
                setVertexSelection(null);
                setEditMode(false);
                setDelMode(false);
              }}
              title="Pilih ruang atau pelat, lalu pilih vertex dan geser dengan gizmo"
            >
              <MousePointer2 className="h-3 w-3" /> {vertexEditMode ? "Edit Vertex: On" : "Edit Vertex"}
            </Button>
            <div className="flex overflow-hidden rounded-md border border-border/60 bg-secondary/90 text-xs">
              <button
                type="button"
                onClick={() => setProjection("persp")}
                className={cn(
                  "px-2 py-1 transition-colors",
                  projection === "persp" ? "bg-primary text-primary-foreground" : "hover:bg-background/60",
                )}
              >
                Perspektif
              </button>
              <button
                type="button"
                onClick={() => setProjection("axon")}
                className={cn(
                  "px-2 py-1 transition-colors",
                  projection === "axon" ? "bg-primary text-primary-foreground" : "hover:bg-background/60",
                )}
              >
                Aksonometri
              </button>
            </div>
            <div className="flex overflow-hidden rounded-md border border-border/60 bg-secondary/90 text-xs">
              <button
                type="button"
                onClick={() => setColorMode("sketch")}
                className={cn(
                  "flex items-center gap-1 px-2 py-1 transition-colors",
                  colorMode === "sketch" ? "bg-primary text-primary-foreground" : "hover:bg-background/60",
                )}
              >
                <Palette className="h-3 w-3" /> Warna
              </button>
              <button
                type="button"
                onClick={() => setColorMode("bw")}
                className={cn(
                  "px-2 py-1 transition-colors",
                  colorMode === "bw" ? "bg-primary text-primary-foreground" : "hover:bg-background/60",
                )}
              >
                Hitam-Putih
              </button>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              onClick={takeScreenshot}
            >
              <Camera className="h-3 w-3" /> Screenshot
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              onClick={take2KScreenshot}
              title="Unduh tangkapan 2K (tidak disimpan ke library)"
            >
              <Download className="h-3 w-3" /> 2K
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              onClick={take4KScreenshot}
              title="Unduh tangkapan 4K (tidak disimpan ke library)"
            >
              <Download className="h-3 w-3" /> 4K
            </Button>
            {geoLocked && (
              <Button
                variant={showMap ? "default" : "secondary"}
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                onClick={() => setShowMap((v) => !v)}
                title="Tampilkan peta OSM sesuai koordinat sketsa"
              >
                <MapIcon className="h-3 w-3" /> {showMap ? "Peta: On" : "Peta"}
              </Button>
            )}
            {geoLocked && (
              <Button
                variant={showOsm ? "default" : "secondary"}
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                onClick={() => setShowOsm((v) => !v)}
                title="Tampilkan/sembunyikan bangunan eksisting"
              >
                <Building2 className="h-3 w-3" />{" "}
                {showOsm ? "Eksisting: On" : "Eksisting: Off"}
              </Button>
            )}
            {geoLocked && showOsm && (
              <Button
                variant={editMode ? "default" : "secondary"}
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                onClick={() => { setEditMode((v) => !v); setDelMode(false); }}
                title="Press & pull ketinggian bangunan eksisting dari peta"
              >
                <Edit3 className="h-3 w-3" /> {editMode ? "Edit: On" : "Edit"}
              </Button>
            )}
            {geoLocked && showOsm && (
              <Button
                variant={delMode ? "destructive" : "secondary"}
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                onClick={() => { setDelMode((v) => !v); setEditMode(false); }}
                title="Klik bangunan eksisting untuk menghapusnya"
              >
                <Trash2 className="h-3 w-3" /> {delMode ? "Hapus: On" : "Hapus"}
              </Button>
            )}
            {geoLocked && showOsm && Object.keys(osmHidden).length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                onClick={resetOsmDeleted}
                title="Pulihkan bangunan eksisting yang dihapus"
              >
                <RotateCcw className="h-3 w-3" /> Pulihkan
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              onClick={resetCamera}
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </Button>
            {projection === "persp" && (
              <>
                <Button
                  variant={autoTilt ? "default" : "secondary"}
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs"
                  onClick={() => setAutoTilt((v) => !v)}
                  title="Koreksi perspektif vertikal (garis vertikal tetap lurus)"
                >
                  <Move3d className="h-3 w-3" /> {autoTilt ? "Koreksi V: On" : "Koreksi V"}
                </Button>
                <Button
                  variant={noLight ? "default" : "secondary"}
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs"
                  onClick={() => setNoLight((v) => !v)}
                  title="Matikan cahaya & bayangan"
                >
                  {noLight ? <SunDim className="h-3 w-3" /> : <Sun className="h-3 w-3" />}
                  {noLight ? "No Light" : "Cahaya"}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs"
                  onClick={savePerspectiveView}
                  title="Simpan sudut pandang perspektif"
                >
                  <Save className="h-3 w-3" /> Save View
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs disabled:opacity-50"
                  onClick={restorePerspectiveView}
                  disabled={!hasSavedView}
                  title="Pulihkan sudut pandang tersimpan"
                >
                  <RotateCcw className="h-3 w-3" /> Restore
                </Button>
              </>
            )}
            <Button
              variant="secondary"
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              onClick={() => setFullscreen((v) => !v)}
            >
              {fullscreen ? (
                <>
                  <Minimize2 className="h-3 w-3" /> Keluar
                </>
              ) : (
                <>
                  <Maximize2 className="h-3 w-3" /> Full Screen
                </>
              )}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="sm" className="h-7 gap-1 px-2 text-xs">
                  <Download className="h-3 w-3" /> Unduh
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[180px]">
                <DropdownMenuItem onClick={() => handleExport("obj")}>
                  Wavefront (.obj)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport("glb")}>
                  glTF Binary (.glb)
                </DropdownMenuItem>

              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-white/80 px-2 py-1 text-[10px] text-slate-700 shadow-sm">
            Drag = rotasi · Shift+Drag = pan · Scroll = zoom · 1 unit = 1 m ·{" "}
            {fmt(mPerPx, 4)} m/px
          </div>
          {sketch.geo?.locked && (
            <div className="absolute left-2 bottom-10 w-56 rounded-md bg-white/85 p-2 shadow-sm backdrop-blur">
              <div className="mb-1 flex items-center justify-between text-[10px] font-medium text-slate-700">
                <span>Jam Matahari</span>
                <span className="font-mono">
                  {String(Math.floor(sunHour)).padStart(2, "0")}.
                  {String(Math.round((sunHour % 1) * 60)).padStart(2, "0")}
                </span>
              </div>
              <Slider
                min={6}
                max={18}
                step={0.25}
                value={[sunHour]}
                onValueChange={(v) => setSunHour(v[0] ?? 12)}
              />
            </div>
          )}



          {/* Library screenshot — floating in fullscreen */}
          {fullscreen && (
            <div className="pointer-events-auto absolute inset-x-2 bottom-2 z-10 max-h-[40vh] overflow-hidden rounded-lg border border-border bg-card/90 shadow-lg backdrop-blur">
              <button
                type="button"
                onClick={() => setLibraryOpen((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-card"
              >
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Library Screenshot · {shots.length}
                </span>
                {libraryOpen ? (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <ChevronUp className="h-4 w-4 text-muted-foreground" />
                )}
              </button>
              {libraryOpen && (
                <div className="max-h-[34vh] overflow-y-auto px-3 pb-3">
                  <LibraryGrid
                    shots={shots}
                    onDownload={downloadShot}
                    onRemove={removeShot}
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Library screenshot — inline (normal mode) */}
        {!fullscreen && (
          <div className="rounded-lg border border-border bg-card/40 p-3">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Library Screenshot
              </h4>
              <span className="text-[10px] text-muted-foreground">
                {shots.length} gambar
              </span>
            </div>
            <LibraryGrid
              shots={shots}
              onDownload={downloadShot}
              onRemove={removeShot}
            />
          </div>
        )}
      </div>
    </div>
  );

  if (fullscreen) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-background p-2">
        {viewerBody}
      </div>
    );
  }
  return viewerBody;
}

// ---------- Page ----------
// Kotak Detail 3D untuk setiap level yang dicentang "Detail 3D" di Sketsa.
function LevelDetail3dList({ sketch, onChange }: { sketch: Sketch; onChange: (patch: Partial<Sketch>) => void }) {
  const checked = useMemo(
    () => [...(sketch.levels ?? [])].filter((lv) => lv.detail3d).sort((a, b) => a.mdpl - b.mdpl),
    [sketch.levels],
  );
  const inputs = useMemo(() => {
    if (!checked.length) return [];
    const pxPerMeter = 1 / metersPerPx(sketch.scale);
    return checked.map((lv) => ({ id: lv.id, name: lv.name, input: detail3dInputForSketch(sketch, lv.id, pxPerMeter) }));
  }, [checked, sketch]);
  if (!inputs.length) return null;
  return (
    <div className="mt-4 space-y-3">
      <div className="text-xs uppercase tracking-wider text-muted-foreground">Detail 3D per level</div>
      <div className="grid gap-3 lg:grid-cols-2">
        {inputs.map((item) => (
          <LevelDetail3dBox
            key={item.id}
            levelName={item.name}
            input={item.input}
            cameraStorageKey={`dabidabis_manual_cameras_${sketch.id}_${item.id}`}
            cladingSnapStep={MINOR_PX * metersPerPx(sketch.scale)}
            onCladingChange={(items) => {
              const others = (sketch.clading ?? []).filter((c) => c.levelId !== item.id);
              onChange({ clading: syncCladingInstances(sketch.clading ?? [], [...others, ...mergeClading(items, 1 / metersPerPx(sketch.scale))]) });
            }}
            onWindowTypeChange={(windowId, heightType) => onChange({
              windows: (sketch.windows ?? []).map((window) =>
                window && typeof window === "object" && (window as { id?: unknown }).id === windowId ? { ...(window as object), heightType } : window),
            })}
            onDoorStyleChange={(doorId, style) => onChange({ doors: (sketch.doors ?? []).map(door => door && typeof door === "object" && (door as { id?: unknown }).id === doorId ? { ...(door as object), style } : door) })}
            onRoomCeilingChange={(roomId, ceilingHeightM) => onChange({ layers: sketch.layers.map(room => room.id === roomId ? { ...room, ceilingHeightM } : room) })}
          />
        ))}
      </div>
    </div>
  );
}

// Kotak "Detail 3D full": semua lantai digabung menjadi satu bangunan utuh.
function FullDetail3d({ sketch, onChange }: { sketch: Sketch; onChange: (patch: Partial<Sketch>) => void }) {
  const pxPerMeter = 1 / metersPerPx(sketch.scale);
  const [showCeiling, setShowCeiling] = useState(false);
  const [hiddenFloorIds, setHiddenFloorIds] = useState<Set<string>>(() => new Set());
  const existingLevel = normalizeExistingLevelM(sketch.existingLevelM);
  const [existingLevelDraft, setExistingLevelDraft] = useState(() => formatExistingLevelM(existingLevel));
  useEffect(() => { setExistingLevelDraft(formatExistingLevelM(existingLevel)); }, [existingLevel]);
  const commitExistingLevel = () => {
    const parsed = parseExistingLevelM(existingLevelDraft);
    if (parsed === null) {
      setExistingLevelDraft(formatExistingLevelM(existingLevel));
      return;
    }
    setExistingLevelDraft(formatExistingLevelM(parsed));
    if (parsed !== existingLevel) onChange({ existingLevelM: parsed });
  };
  const floorChoices = detail3dFloorChoices(sketch.levels ?? []);
  const fullModel = useMemo(() => buildFullDetail3d(sketch, pxPerMeter, { hiddenFloorIds, ...(showCeiling ? { extra: (input: Parameters<typeof detail3dCeilings>[0]) => detail3dCeilings(input) } : {}) }), [sketch, pxPerMeter, showCeiling, hiddenFloorIds]);
  type Cut = { p1: { x: number; y: number }; p2: { x: number; y: number }; label?: string };
  const cuts = ((sketch as unknown as { sectionCuts?: Cut[] }).sectionCuts ?? []).filter((c) => c && c.p1 && c.p2);
  const cutLabel = (c: Cut, i: number) => { const l = c.label?.trim() || String.fromCharCode(65 + (i % 26)); return `Potongan ${l}-${l}`; };
  const [cutIndex, setCutIndex] = useState(-1);
  const activeCut = cutIndex >= 0 ? cuts[cutIndex] : undefined;
  const model = useMemo(() => {
    if (!activeCut) return fullModel;
    const frame = section3dFrame(activeCut.p1, activeCut.p2, pxPerMeter);
    if (!frame) return fullModel;
    return {
      ...fullModel,
      prisms: clipPrismsToSection(fullModel.prisms, frame),
      windows: fullModel.windows.filter((w) => sectionCoords(frame, w.center).d >= 0),
      doors: fullModel.doors.filter(door => sectionCoords(frame, door.center).d >= 0),
      rooms: fullModel.rooms.filter(room => sectionCoords(frame, room.center).d >= 0),
    };
  }, [fullModel, activeCut, pxPerMeter]);
  if (!(sketch.levels ?? []).length) return null;
  return (
    <div className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs uppercase tracking-wider text-muted-foreground">Detail 3D full</div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Level eksisting
            <span className="flex items-center gap-1">
              <Input
                type="text"
                inputMode="decimal"
                className="h-8 w-20 px-2 text-xs"
                value={existingLevelDraft}
                onChange={(event) => setExistingLevelDraft(event.target.value)}
                onBlur={commitExistingLevel}
                onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commitExistingLevel(); } }}
                aria-label="Level eksisting"
                title="Elevasi tanah eksisting relatif terhadap Lantai Dasar/MDPL 0"
              />
              <span className="text-[11px]">m</span>
            </span>
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Potongan
          <select
            className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
            value={activeCut ? cutIndex : -1}
            onChange={(e) => setCutIndex(Number(e.target.value))}
            aria-label="Potongan"
          >
            <option value={-1}>Tanpa potongan</option>
            {cuts.map((c, i) => <option key={i} value={i}>{cutLabel(c, i)}</option>)}
          </select>
          </label>
        </div>
      </div>
      <LevelDetail3dBox
        levelName="Semua lantai"
        title={activeCut ? `Detail 3D full — ${cutLabel(activeCut, cutIndex)}` : "Detail 3D full — Semua lantai"}
        model={model}
        floorChoices={floorChoices}
        hiddenFloorIds={hiddenFloorIds}
        onFloorVisibilityChange={(id, visible) => setHiddenFloorIds(previous => { const next = new Set(previous); if (visible) next.delete(id); else next.add(id); return next; })}
        cameraStorageKey={`dabidabis_manual_cameras_${sketch.id}_full`}
        manualCameraFloorElevationM={fullDetail3dCameraFloorElevation(sketch.levels ?? [], sketch.layers ?? [])}
        showCeiling={showCeiling}
        onShowCeilingChange={setShowCeiling}
        onWindowTypeChange={(windowId, heightType) => onChange({
          windows: (sketch.windows ?? []).map((window) =>
            window && typeof window === "object" && (window as { id?: unknown }).id === windowId ? { ...(window as object), heightType } : window),
        })}
        onDoorStyleChange={(doorId, style) => onChange({ doors: (sketch.doors ?? []).map(door => door && typeof door === "object" && (door as { id?: unknown }).id === doorId ? { ...(door as object), style } : door) })}
        onRoomCeilingChange={(roomId, ceilingHeightM) => onChange({ layers: sketch.layers.map(room => room.id === roomId ? { ...room, ceilingHeightM } : room) })}
      />
    </div>
  );
}

function Model3DPage() {
  const [sketches, setSketches] = useState<Sketch[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        setSketches([]);
        return;
      }
      const s = JSON.parse(raw) as StoreShape;
      if (s && Array.isArray(s.sketches)) {
        setSketches((s.sketches as Sketch[]).map(bindLahanToMdplZero));
        setOpenId((prev) => {
          if (prev && s.sketches.some((x) => x.id === prev)) return prev;
          return s.openId ?? s.sketches[0]?.id ?? null;
        });
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    load();
    setLoaded(true);
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) load();
    };
    const onVis = () => {
      if (document.visibilityState === "visible") load();
    };
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", load);
    const iv = window.setInterval(load, 2000);
    return () => {
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", load);
      window.clearInterval(iv);
    };
  }, [load]);

  const updateSketch = useCallback((id: string, patch: Partial<Sketch>) => {
    setSketches((prev) => prev.map((sketch) =>
      sketch.id === id ? bindLahanToMdplZero({ ...sketch, ...patch, updatedAt: Date.now() }) : sketch));
    void patchStoredSketch(id, (current) => bindLahanToMdplZero({
      ...(current as Sketch),
      ...patch,
    }) as unknown as typeof current);
  }, []);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-md bg-gradient-primary shadow-primary">
          <Box className="h-4 w-4 text-primary-foreground" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Model 3D</h1>
          <p className="text-sm text-muted-foreground">
            Ekstrusi otomatis dari sketsa milimeter block. Tiap lantai diposisikan sesuai Elevasi.
          </p>
        </div>
      </div>

      {loaded && sketches.length === 0 && (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-16 text-center">
          <Inbox className="mb-3 h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            Belum ada sketsa. Buat sketsa terlebih dahulu di halaman Sketsa.
          </p>
        </div>
      )}

      <div className="space-y-3">
        {sketches.map((s) => {
          const isOpen = openId === s.id;
          return (
            <div
              key={s.id}
              className="rounded-lg border border-border bg-card/30 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setOpenId(isOpen ? null : s.id)}
                className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-card/60"
              >
                <div className="flex items-center gap-3">
                  <Box className="h-4 w-4 text-muted-foreground" />
                  <div>
                    <div className="text-sm font-medium">{s.title}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {s.levels.length} level · {s.layers.length} layer · skala {s.scale}
                    </div>
                  </div>
                </div>
                {isOpen ? (
                  <ChevronUp className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                )}
              </button>
              {isOpen && (
                <div className="border-t border-border bg-background/30 p-4">
                  <SketchViewer
                    sketch={s}
                    onChange={(patch) => updateSketch(s.id, patch)}
                  />
                  <LevelDetail3dList sketch={s} onChange={(patch) => updateSketch(s.id, patch)} />
                  <FullDetail3d sketch={s} onChange={(patch) => updateSketch(s.id, patch)} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

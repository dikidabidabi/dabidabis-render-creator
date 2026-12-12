// Kotak "Detail 3D" untuk satu level: lantai, dinding sesuai tebal material,
// pintu, dan jendela. Tinggi dinding mengikuti tinggi level.
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { Edges, Html, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { AppWindow, DoorOpen, Box, Camera, Check, Download, Image as ImageIcon, Maximize2, Minimize2, Pencil, RotateCcw, Trash2, Video, MousePointer2, Focus, Scan, Move3d } from "lucide-react";
import { DoorStylePicker } from "@/components/door-style-picker";
import { DOOR_STYLES, type DoorStyle } from "@/lib/doors";
import { CeilingHeightPicker } from "@/components/ceiling-height-picker";
import type { CeilingHeight } from "@/lib/room-ceiling";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { WINDOW_HEIGHT_TYPES, windowHeightLabel, type WindowHeightType } from "@/lib/windows";
import { cn } from "@/lib/utils";
import { buildLevelDetail3d, type Detail3dInput, type Detail3dModel } from "@/lib/level-detail-3d";
import { detail3dCeilings } from "@/lib/detail3d-ceiling";
import { Checkbox } from "@/components/ui/checkbox";
import { detail3dMergedMeshes, detail3dStyle, type Detail3dMesh } from "@/lib/level-detail-3d-mesh";
import { disposeGroup, exportGroupAsGlb, exportGroupAsObj, triggerDownload } from "@/lib/model3d-export";
import { CladingEditPanel, CladingEditor, initialCladingEdit, type CladingEditState } from "@/components/clading-editor";
import { cladingPrisms, type Clading } from "@/lib/clading";
import { Detail3dObjectScene } from "@/components/detail3d-object-editor";
import { DETAIL_VIEWS, editableDetailMeshes, verticesInMarquee, type DetailView, type VertexOffset } from "@/lib/detail3d-edit";
import { cladingVertices, moveCladingVertices } from "@/lib/clading-vertices";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

type R3fHandle = { gl: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera; controls: unknown };
function R3fBridge({ handleRef }: { handleRef: React.MutableRefObject<R3fHandle | null> }) {
  const { gl, scene, camera, controls } = useThree();
  handleRef.current = { gl, scene, camera, controls };
  return null;
}
type Shot = { id: string; dataUrl: string; ts: number };

const EXPORT_CATEGORIES: { name: string; kinds: Detail3dMesh["kind"][] }[] = [
  { name: "Lantai", kinds: ["floor", "slab"] },
  { name: "Dinding", kinds: ["wall", "concrete", "concept"] },
  { name: "Parapet", kinds: ["parapet"] },
  { name: "Kolom", kinds: ["column"] },
  { name: "Tangga", kinds: ["stair"] },
  { name: "Pintu", kinds: ["door"] },
  { name: "Kaca", kinds: ["glass"] },
  { name: "Kusen", kinds: ["frame"] },
  { name: "Railing", kinds: ["railing"] },
  { name: "Plafon", kinds: ["ceiling"] },
  { name: "Rangka_Plafon", kinds: ["ceilingFrame"] },
  { name: "Clading", kinds: ["clading"] },
  { name: "Rangka_Clading", kinds: ["cladingFrame"] },
];

/** Susun Detail 3D menjadi satu objek per elemen (Lantai, Dinding, Pintu, Kaca, Kusen, ...) agar material mudah diganti di 3ds Max. */
function detail3dExportGroup(meshes: Detail3dMesh[], name: string): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  for (const cat of EXPORT_CATEGORIES) {
    const parts = meshes.filter((m) => cat.kinds.includes(m.kind));
    if (!parts.length) continue;
    const geos = parts.map((m) => {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const key of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(key)) g.deleteAttribute(key);
      return g;
    });
    const mats = parts.map((m, i) => {
      const style = detail3dStyle(m.kind, m.color);
      const mat = new THREE.MeshStandardMaterial({ color: style.color, transparent: style.opacity !== undefined, opacity: style.opacity ?? 1, roughness: m.kind === "glass" ? 0.1 : 0.75, side: THREE.DoubleSide });
      mat.name = parts.length > 1 ? `${cat.name}_${i + 1}` : cat.name;
      return mat;
    });
    const merged = geos.length === 1 ? geos[0]! : mergeGeometries(geos, true);
    if (merged !== geos[0]) geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mats.length === 1 ? mats[0]! : mats);
    mesh.name = cat.name;
    group.add(mesh);
  }
  return group;
}

const DETAIL3D_CLEAN_FLOOR = "#e9e6e0";

export type LevelDetail3dBoxProps = {
  levelName: string;
  input?: Detail3dInput;
  /** Model jadi (mis. Detail 3D full); menggantikan input. */
  model?: Detail3dModel;
  title?: string;
  /** Mengganti tipe jendela tersimpan; tanpa ini tombol Edit disembunyikan. */
  onWindowTypeChange?: (windowId: string, type: WindowHeightType) => void;
  onDoorStyleChange?: (doorId: string, style: DoorStyle) => void;
  onRoomCeilingChange?: (roomId: string, height: CeilingHeight) => void;
  /** Ceklis plafon terkendali (mis. Detail 3D full membangun ulang modelnya). */
  showCeiling?: boolean;
  onShowCeilingChange?: (value: boolean) => void;
  /** Clading level ini dapat disunting langsung di kotak 3D. */
  onCladingChange?: (items: Clading[]) => void;
  cladingSnapStep?: number;
};

export function LevelDetail3dBox({ levelName, input, model: prebuilt, title, onWindowTypeChange, onDoorStyleChange, onRoomCeilingChange, showCeiling: ceilingProp, onShowCeilingChange, onCladingChange, cladingSnapStep }: LevelDetail3dBoxProps) {
  const [visualMode, setVisualMode] = useState<"wireframe" | "solid">("wireframe");
  const [objectMode, setObjectMode] = useState(false);
  const [selectedObject, setSelectedObject] = useState("");
  const [isolated, setIsolated] = useState(false);
  const [vertexMode, setVertexMode] = useState(false);
  const [vertexIds, setVertexIds] = useState<string[]>([]);
  const [marquee, setMarquee] = useState(false);
  const [view, setView] = useState<DetailView>("persp");
  const [offset, setOffset] = useState({ x: "0", y: "0", z: "0" });
  const moveVertices = (delta: VertexOffset) => {
    const id = selectedObject.startsWith("clading:") ? selectedObject.slice(8) : "";
    const item = cladingItems.find(c => c.id === id);
    if (!item || !vertexIds.length || !onCladingChange) return;
    const next = moveCladingVertices(item, vertexIds, delta, cladingPpm);
    if (next !== item) onCladingChange(cladingItems.map(c => c.id === id ? next : c));
  };
  const marqueeRect = useRef<HTMLDivElement | null>(null);
  const marqueeDrag = useRef<{ pointer: number; x: number; y: number; additive: boolean } | null>(null);
  const [cladingEdit, setCladingEdit] = useState<CladingEditState>(initialCladingEdit);
  const [cladingPreview, setCladingPreview] = useState<Clading[] | null>(null);
  const cladingItems = input?.clading ?? [];
  const cladingPpm = input?.pxPerMeter ?? 80;
  const snapStep = cladingSnapStep ?? 8 / cladingPpm;
  const canEditClading = !!onCladingChange && cladingItems.length > 0;
  const [ceilingLocal, setCeilingLocal] = useState(false);
  const showCeiling = ceilingProp ?? ceilingLocal;
  const setShowCeiling = (v: boolean) => (onShowCeilingChange ? onShowCeilingChange(v) : setCeilingLocal(v));
  const [floorColor, setFloorColor] = useState(false);
  // Halaman Model 3D memuat ulang sketsa berkala; bangun ulang hanya bila isinya berubah.
  const stableRef = useRef<{ key: string; input: Detail3dInput } | null>(null);
  const stableModelRef = useRef<{ key: string; model: Detail3dModel } | null>(null);
  const inputKey = prebuilt ? "" : JSON.stringify(input);
  if (!prebuilt && input && (!stableRef.current || stableRef.current.key !== inputKey)) stableRef.current = { key: inputKey, input };
  const stableInput = stableRef.current?.input;
  const built = useMemo(() => {
    if (!stableInput) return null;
    const m = buildLevelDetail3d(stableInput);
    return showCeiling ? { ...m, prisms: [...m.prisms, ...detail3dCeilings(stableInput)] } : m;
  }, [stableInput, showCeiling]);
  const modelKey = prebuilt ? JSON.stringify(prebuilt.prisms.length) + JSON.stringify(prebuilt.bounds) + JSON.stringify(prebuilt.windows) + JSON.stringify(prebuilt.doors) + JSON.stringify(prebuilt.rooms) + prebuilt.prisms.reduce((a, p) => a + p.top + p.bottom + p.outer.length + (p.outer[0]?.x ?? 0) + (p.outer[0]?.y ?? 0), 0) : "";
  if (prebuilt && (!stableModelRef.current || stableModelRef.current.key !== modelKey)) stableModelRef.current = { key: modelKey, model: prebuilt };
  const rawModel = (prebuilt ? stableModelRef.current?.model : built) ?? buildLevelDetail3d(input ?? { pxPerMeter: 80, levelId: "", lines: [], rooms: [], doors: [], windows: [], wallHeight: 4 });
  const previewModel = useMemo(() => cladingPreview ? { ...rawModel, prisms: [...rawModel.prisms.filter(p => !p.cladingId), ...cladingPrisms(cladingPreview, cladingPpm, 0)] } : rawModel, [cladingPreview, cladingPpm, rawModel]);
  // Warna lantai mati: lantai bersih tanpa warna ruang.
  const model = useMemo(
    () => {
      // Rangka plafon & clading hanya tampil di slide Potongan 3D / Detail potongan.
      const prisms = previewModel.prisms.filter((p) => p.kind !== "ceilingFrame" && p.kind !== "cladingFrame");
      return { ...previewModel, prisms: floorColor ? prisms : prisms.map((p) => (p.kind === "floor" ? { ...p, color: DETAIL3D_CLEAN_FLOOR } : p)) };
    },
    [previewModel, floorColor],
  );
  const [fullscreen, setFullscreen] = useState(false);
  const [viewKey, setViewKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const editableWindows = onWindowTypeChange ? model.windows.filter((window) => window.id) : [];
  const editableDoors = onDoorStyleChange ? model.doors.filter(door => door.id) : [];
  const b = rawModel.bounds;
  const cx = b ? (b.minX + b.maxX) / 2 : 0;
  const cy = b ? (b.minY + b.maxY) / 2 : 0;
  const span = b ? Math.max(4, b.maxX - b.minX, b.maxY - b.minY) : 10;
  const objectMeshes = useMemo(() => {
    if (!objectMode) return [];
    // Isolasi clading: objek lain dianggap tidak ada agar edit tetap ringan.
    const isoClading = isolated && /^clading:[^:]+$/.test(selectedObject) ? selectedObject.slice(8) : "";
    const plain = isoClading ? [] : editableDetailMeshes(model.prisms.filter(p => !p.cladingId), cx, cy, {});
    const groups = new Map<string, typeof model.prisms>();
    for (const p of model.prisms) if (p.cladingId && (!isoClading || p.cladingId === isoClading)) groups.set(p.cladingId, [...(groups.get(p.cladingId) ?? []), p]);
    const clads = [...groups].flatMap(([id, prisms]) => {
      const item = cladingItems.find(c => c.id === id);
      const merged = detail3dMergedMeshes(prisms, cx, cy);
      return merged.map((m, i) => ({ ...m, key: i === 0 ? `clading:${id}` : `clading:${id}:${m.kind}`, vertices: i === 0 && item ? cladingVertices(item, cladingPpm, cx, cy) : [] }));
    });
    return [...plain, ...clads];
  }, [objectMode, model.prisms, cx, cy, cladingItems, cladingPpm, isolated, selectedObject]);
  const meshes = useMemo(() => objectMode ? objectMeshes : detail3dMergedMeshes(model.prisms, cx, cy), [model.prisms, cx, cy, objectMode, objectMeshes]);
  const canEditVertices = !!onCladingChange && selectedObject.startsWith("clading:") && !selectedObject.slice(8).includes(":");
  const activeObject = objectMeshes.find(mesh => mesh.key === selectedObject);
  const selectObject = (id: string) => { setSelectedObject(id); setVertexIds([]); setMarquee(false); };
  useEffect(() => {
    if (selectedObject && !objectMeshes.some(mesh => mesh.key === selectedObject)) {
      setSelectedObject(""); setIsolated(false); setVertexIds([]); setVertexMode(false); setMarquee(false);
    }
  }, [objectMeshes, selectedObject]);
  useEffect(() => () => meshes.forEach((m) => { m.geometry.dispose(); m.edgesGeometry?.dispose(); }), [meshes]);
  const fileBase = (title ?? `Detail 3D ${levelName}`).replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "detail3d";
  const [exporting, setExporting] = useState(false);
  const exportModel = async (format: "obj" | "glb") => {
    const group = detail3dExportGroup(meshes, fileBase);
    setExporting(true);
    try {
      if (format === "obj") triggerDownload(exportGroupAsObj(group), `${fileBase}.obj`, "text/plain");
      else triggerDownload(await exportGroupAsGlb(group), `${fileBase}.glb`, "model/gltf-binary");
    } finally {
      disposeGroup(group);
      setExporting(false);
    }
  };
  const camDist = span * 1.15 + model.wallHeight;
  const r3f = useRef<R3fHandle | null>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const targetY = model.wallHeight * 0.35;
  const setCamera = (preset: DetailView) => {
    const projectionChanged = (preset === "persp") !== (view === "persp");
    setView(preset);
    if (projectionChanged) { setViewKey(k => k + 1); return; }
    const h = r3f.current;
    if (!h) return;
    const d = camDist * 1.3;
    const pos: Record<DetailView, [number, number, number]> = {
      persp: [camDist * 0.7, camDist * 1.1, camDist * 0.9],
      iso: [camDist * 0.7, camDist * 1.1, camDist * 0.9],
      top: [0, d * 1.2, 0.001],
      bottom: [0, -d * 1.2, 0.001],
      south: [0, targetY, d],
      north: [0, targetY, -d],
      west: [-d, targetY, 0],
      east: [d, targetY, 0],
    };
    h.camera.up.set(0, preset === "top" || preset === "bottom" ? 0 : 1, preset === "top" ? -1 : preset === "bottom" ? 1 : 0);
    h.camera.position.set(...pos[preset]);
    h.camera.lookAt(0, targetY, 0);
    const c = h.controls as { target?: THREE.Vector3; update?: () => void } | null;
    c?.target?.set(0, targetY, 0);
    c?.update?.();
  };
  const capture = (targetW?: number): string | null => {
    const h = r3f.current;
    if (!h) return null;
    const { gl, scene, camera } = h;
    const prev = new THREE.Vector2();
    gl.getSize(prev);
    const prevPR = gl.getPixelRatio();
    try {
      if (targetW) {
        const aspect = prev.x > 0 && prev.y > 0 ? prev.x / prev.y : 16 / 9;
        const targetH = Math.max(1, Math.round(targetW / aspect));
        gl.setPixelRatio(1);
        gl.setSize(targetW, targetH, false);
      }
      gl.render(scene, camera);
      return gl.domElement.toDataURL("image/jpeg", 0.92);
    } catch (e) {
      console.error(e);
      return null;
    } finally {
      if (targetW) {
        gl.setPixelRatio(prevPR);
        gl.setSize(prev.x, prev.y, false);
        gl.render(scene, camera);
      }
    }
  };
  const downloadUrl = (url: string, name: string) => {
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  const takeShot = () => {
    const url = capture();
    if (url) setShots((s) => [{ id: `s_${Date.now()}`, dataUrl: url, ts: Date.now() }, ...s].slice(0, 12));
  };
  const take2K = () => {
    const url = capture(2560);
    if (url) downloadUrl(url, `${fileBase}_2K_${Date.now()}.jpg`);
  };
  const hasWalls = model.counts.walls > 0;
  const fmt = (n: number) => n.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden rounded-lg border border-border bg-card/40",
        fullscreen && "fixed inset-3 z-50 bg-background shadow-2xl",
      )}
      aria-label={`Detail 3D ${levelName}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Box className="h-3.5 w-3.5 shrink-0 text-primary" />
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{title ?? `Detail 3D — ${levelName}`}</div>
            <div className="truncate text-[11px] text-muted-foreground">
              {prebuilt ? "Tinggi bangunan" : "Tinggi dinding"} {fmt(model.wallHeight)} m · {model.counts.walls} dinding · {model.counts.columns} kolom · {model.counts.doors} pintu · {model.counts.windows} jendela
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <label className="flex items-center gap-1 px-1 text-[11px] text-muted-foreground">
            <Checkbox checked={showCeiling} onCheckedChange={(v) => setShowCeiling(v === true)} aria-label="Plafon" />Plafon
          </label>
          <label className="flex items-center gap-1 px-1 text-[11px] text-muted-foreground">
            <Checkbox checked={floorColor} onCheckedChange={(v) => setFloorColor(v === true)} aria-label="Warna lantai" />Warna lantai
          </label>
          <ToggleGroup type="single" value={visualMode} onValueChange={(value) => { if (value === "wireframe" || value === "solid") setVisualMode(value); }} variant="outline" size="sm" className="gap-0" aria-label="Visual model Detail 3D">
            <ToggleGroupItem value="wireframe" className="h-7 px-2 text-[11px]">Wireframe</ToggleGroupItem>
            <ToggleGroupItem value="solid" className="h-7 px-2 text-[11px]">Solid</ToggleGroupItem>
          </ToggleGroup>
          {(onWindowTypeChange || onDoorStyleChange || onRoomCeilingChange) && (
            <Button
              type="button"
              size="sm"
              variant={editing ? "default" : "ghost"}
              className="h-7 px-2 text-xs"
              onClick={() => setEditing((value) => !value)}
              aria-pressed={editing}
              title="Edit pintu, jendela dan plafon"
            >
              <Pencil className="mr-1 h-3.5 w-3.5" />Edit
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={meshes.length === 0} aria-label="Kamera" title="Kamera (arah pandang)">
                <Video className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel className="text-xs">Kamera</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {DETAIL_VIEWS.map((c) => (
                <DropdownMenuItem key={c.value} onSelect={() => setCamera(c.value)}>{c.label}</DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={meshes.length === 0} onClick={takeShot} aria-label="Screenshot" title="Screenshot">
            <Camera className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-1.5 text-xs" disabled={meshes.length === 0} onClick={take2K} aria-label="Unduh gambar 2K" title="Unduh gambar 2K (2560 px)">
            <ImageIcon className="mr-1 h-3.5 w-3.5" />2K
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={meshes.length === 0 || exporting} aria-label="Unduh model 3D" title="Unduh model 3D (.obj / .glb)">
                <Download className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel className="text-xs">Unduh model 3D</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void exportModel("obj")}>Wavefront (.obj)</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void exportModel("glb")}>glTF Binary (.glb)</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={() => { setView("persp"); setViewKey((k) => k + 1); }} aria-label="Atur ulang tampilan" title="Atur ulang tampilan">
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={() => setFullscreen((f) => !f)} aria-label={fullscreen ? "Perkecil" : "Layar penuh"} title={fullscreen ? "Perkecil" : "Layar penuh"}>
            {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2">
        <Button size="icon" variant={objectMode ? "secondary" : "ghost"} className="h-8 w-8" aria-label="Pilih objek" title="Pilih objek" aria-pressed={objectMode} disabled={!meshes.length}
          onClick={() => { setObjectMode(!objectMode); setSelectedObject(""); setIsolated(false); setVertexMode(false); setVertexIds([]); setMarquee(false); setCladingEdit(initialCladingEdit); }}><MousePointer2 className="h-4 w-4" /></Button>
        {objectMode && <>
          <Select value={selectedObject} onValueChange={selectObject}><SelectTrigger className="h-8 w-44" aria-label="Objek Detail 3D"><SelectValue placeholder="Pilih objek" /></SelectTrigger><SelectContent>
            {objectMeshes.filter(mesh => !/^clading:.+:/.test(mesh.key)).map((mesh, index) => <SelectItem key={mesh.key} value={mesh.key}>{mesh.key.startsWith("clading:") ? cladingItems.find(c => `clading:${c.id}` === mesh.key)?.name ?? "3D Object" : `${EXPORT_CATEGORIES.find(category => category.kinds.includes(mesh.kind))?.name.replaceAll("_", " ") ?? mesh.kind} ${index + 1}`}</SelectItem>)}
          </SelectContent></Select>
          <Button size="icon" variant={isolated ? "secondary" : "ghost"} className="h-8 w-8" aria-label={isolated ? "Tampilkan semua objek" : "Isolasi objek"} title={isolated ? "Tampilkan semua objek" : "Isolasi objek"} disabled={!activeObject} aria-pressed={isolated} onClick={() => setIsolated(!isolated)}><Focus className="h-4 w-4" /></Button>
          <Button size="icon" variant={vertexMode ? "secondary" : "ghost"} className="h-8 w-8" aria-label="Edit vertex" title="Edit vertex" disabled={!canEditVertices} aria-pressed={vertexMode} onClick={() => { setVertexMode(!vertexMode); setVertexIds([]); setMarquee(false); }}><Move3d className="h-4 w-4" /></Button>
          {vertexMode && <>
            <Button size="icon" variant={marquee ? "secondary" : "ghost"} className="h-8 w-8" aria-label="Marquee vertex" title="Marquee vertex" aria-pressed={marquee} onClick={() => setMarquee(!marquee)}><Scan className="h-4 w-4" /></Button>
            <span className="text-xs text-muted-foreground" aria-label="Jumlah vertex terpilih">{vertexIds.length} titik</span>
            {(["x", "y", "z"] as const).map(axis => <label key={axis} className="flex items-center gap-1 text-xs"><span>Δ{axis.toUpperCase()}</span><Input type="number" className="h-8 w-20" value={offset[axis]} aria-label={`Geser vertex ${axis.toUpperCase()} (mm)`} onChange={event => setOffset({ ...offset, [axis]: event.target.value })} /></label>)}
            <span className="text-xs text-muted-foreground">mm</span>
            <Button size="icon" variant="outline" className="h-8 w-8" aria-label="Terapkan geser vertex" title="Terapkan geser vertex" disabled={!vertexIds.length || !Object.values(offset).every(value => value.trim() !== "" && Number.isFinite(Number(value)))} onClick={() => { moveVertices({ x: Number(offset.x) / 1000, y: Number(offset.y) / 1000, z: Number(offset.z) / 1000 }); setOffset({ x: "0", y: "0", z: "0" }); }}><Check className="h-4 w-4" /></Button>
          </>}
        </>}
        <span className="ml-auto text-xs text-muted-foreground">{DETAIL_VIEWS.find(preset => preset.value === view)?.label}</span>
      </div>
      {editing && onRoomCeilingChange && <div className="grid max-h-44 grid-cols-1 gap-2 overflow-y-auto border-b border-border px-3 py-2 sm:grid-cols-2">
        {model.rooms.map(room => <div key={room.id} className="flex min-w-0 items-center gap-2"><span className="min-w-0 flex-1 truncate text-xs" title={room.name}>{room.name}</span><div className="w-36 shrink-0"><CeilingHeightPicker value={room.ceilingHeightM} label={`Tinggi plafon ${room.name}`} onChange={height => onRoomCeilingChange(room.id, height)} /></div></div>)}
      </div>}
      {editing && onDoorStyleChange && editableDoors.length > 0 && <div className="grid max-h-40 grid-cols-1 gap-2 overflow-y-auto border-b border-border px-3 py-2 sm:grid-cols-2">{editableDoors.map((door, index) => <div key={door.id} className="flex min-w-0 items-center gap-2"><span className="shrink-0 text-xs">Pintu {index + 1}</span><div className="min-w-0 flex-1"><DoorStylePicker value={door.style} label={`Tipe pintu ${index + 1}`} onChange={style => onDoorStyleChange(door.id, style)} /></div></div>)}</div>}
      {(!objectMode || (isolated && !vertexMode && canEditVertices)) && canEditClading && onCladingChange && <CladingEditPanel items={objectMode ? cladingItems.filter(c => `clading:${c.id}` === selectedObject) : cladingItems} state={objectMode ? { ...cladingEdit, id: selectedObject.slice(8) } : cladingEdit} setState={setCladingEdit} onChange={items => onCladingChange(objectMode ? cladingItems.map(c => items.find(item => item.id === c.id) ?? c) : items)} ppm={cladingPpm} snapStep={snapStep} />}
      <div className={cn("relative bg-muted/30", fullscreen ? "min-h-0 flex-1" : "h-[420px]")}>
        {model.prisms.length === 0 ? (
          <div className="flex h-full items-center justify-center px-6 text-center text-xs text-muted-foreground">
            Level ini belum punya ruang atau dinding bermaterial. Beri material dinding lewat Pick Material di halaman Sketsa.
          </div>
        ) : (
          <Canvas key={`${viewKey}:${view === "persp" ? "p" : "o"}`} orthographic={view !== "persp"} shadows={visualMode === "solid" && !(objectMode && isolated)} dpr={[1, 2]} gl={{ preserveDrawingBuffer: true }} camera={view === "persp" ? { position: [camDist * 0.7, camDist * 1.1, camDist * 0.9], fov: 40, near: 0.05, far: camDist * 20 } : { position: [camDist * 0.7, camDist * 1.1, camDist * 0.9], zoom: 420 / (Math.max(span, model.wallHeight) * 1.65), near: 0.05, far: camDist * 20 }}>
            <color attach="background" args={["#f4f1ec"]} />
            {visualMode === "solid" && <>
              <ambientLight intensity={0.55} />
              <hemisphereLight args={["#ffffff", "#c9c2b8", 0.7]} />
              <directionalLight position={[span * 0.8, span * 1.8, span * 1.1]} intensity={1.25} castShadow shadow-mapSize={[2048, 2048]} />
              <directionalLight position={[-span, span, -span * 0.6]} intensity={0.45} />
            </>}
            {objectMode ? <Detail3dObjectScene meshes={objectMeshes} selected={selectedObject} onSelect={selectObject} isolated={isolated} vertexMode={vertexMode} vertexIds={vertexIds} onVertices={setVertexIds} onMove={moveVertices} view={view} span={span} snapStep={snapStep} marquee={marquee} wireframe={visualMode === "wireframe"} /> : <group>
              {meshes.map((m) => {
                const style = detail3dStyle(m.kind, m.color);
                const transparent = style.opacity !== undefined;
                const edgeColor = style.edges ?? style.color;
                if (visualMode === "wireframe") return (
                  <mesh key={`${m.key}:${m.geometry.uuid}`} geometry={m.geometry}>
                    <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
                    {m.edgesGeometry ? <lineSegments geometry={m.edgesGeometry}>
                      <lineBasicMaterial color={edgeColor} toneMapped={false} />
                    </lineSegments> : <Edges threshold={20} color={edgeColor} />}
                  </mesh>
                );
                return (
                  <mesh key={`${m.key}:${m.geometry.uuid}`} geometry={m.geometry} castShadow={!transparent} receiveShadow>
                    <meshStandardMaterial
                      color={style.color}
                      roughness={m.kind === "glass" ? 0.1 : 0.75}
                      metalness={m.kind === "glass" ? 0.1 : 0.02}
                      transparent={transparent}
                      opacity={style.opacity ?? 1}
                      depthWrite={!transparent}
                      side={THREE.DoubleSide}
                    />
                    {style.edges && (m.edgesGeometry ? <lineSegments geometry={m.edgesGeometry}>
                      <lineBasicMaterial color={style.edges} toneMapped={false} />
                    </lineSegments> : <Edges threshold={20} color={style.edges} />)}
                  </mesh>
                );
              })}
            </group>}
            {visualMode === "solid" && <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.16, 0]} receiveShadow>
              <planeGeometry args={[span * 4, span * 4]} />
              <shadowMaterial opacity={0.18} />
            </mesh>}
            {editing && editableWindows.map((window) => (
              <Html
                key={window.id}
                position={[window.center.x - cx, (window.sill + window.head) / 2, window.center.y - cy]}
                center
                zIndexRange={[40, 0]}
              >
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-background bg-primary text-primary-foreground shadow-md transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={`Ubah tipe jendela (${windowHeightLabel(window.type)})`}
                      title={windowHeightLabel(window.type)}
                    >
                      <AppWindow className="h-3.5 w-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="center" className="w-60">
                    <DropdownMenuLabel className="text-xs">Tipe jendela</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {WINDOW_HEIGHT_TYPES.map((option) => (
                      <DropdownMenuItem key={option.value} onSelect={() => onWindowTypeChange?.(window.id, option.value)} className="items-start gap-2">
                        <Check className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", option.value === window.type ? "opacity-100" : "opacity-0")} />
                        <span className="flex flex-col">
                          <span className="text-xs font-medium">{option.label}</span>
                          <span className="text-[10px] text-muted-foreground">{option.hint}</span>
                        </span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </Html>
            ))}
            {editing && editableDoors.map((door, index) => <Html key={door.id} position={[door.center.x - cx, door.head / 2, door.center.y - cy]} center zIndexRange={[40, 0]}>
              <DropdownMenu><DropdownMenuTrigger asChild><Button size="icon" className="h-7 w-7 rounded-full border-2 border-background shadow-md" aria-label={`Ubah tipe pintu ${index + 1}`} title={`Pintu ${index + 1}`}><DoorOpen className="h-3.5 w-3.5" /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="center"><DropdownMenuLabel>Tipe pintu {index + 1}</DropdownMenuLabel><DropdownMenuSeparator />{DOOR_STYLES.map(option => <DropdownMenuItem key={option.value} onSelect={() => onDoorStyleChange?.(door.id, option.value)}><Check className={cn("h-3.5 w-3.5", door.style !== option.value && "opacity-0")} />{option.label}</DropdownMenuItem>)}</DropdownMenuContent>
              </DropdownMenu>
            </Html>)}
            {(!objectMode || (isolated && !vertexMode && canEditVertices)) && canEditClading && onCladingChange && <CladingEditor items={objectMode ? cladingItems.filter(c => `clading:${c.id}` === selectedObject) : cladingItems} state={objectMode ? { ...cladingEdit, id: selectedObject.slice(8) } : cladingEdit} setState={setCladingEdit} onChange={items => onCladingChange(objectMode ? cladingItems.map(c => items.find(item => item.id === c.id) ?? c) : items)} onPreview={items => setCladingPreview(items ? cladingItems.map(c => items.find(item => item.id === c.id) ?? c) : null)} ppm={cladingPpm} snapStep={snapStep} elevation={0} cx={cx} cy={cy} />}
            <OrbitControls makeDefault target={[0, model.wallHeight * 0.35, 0]} enableDamping enableRotate={!marquee && (view === "iso" || view === "persp")} />
            <R3fBridge handleRef={r3f} />
          </Canvas>
        )}
        {vertexMode && marquee && activeObject && <div className="absolute inset-0 z-20 touch-none cursor-crosshair" aria-label="Area marquee vertex"
          onPointerDown={event => {
            if (event.button !== 0) return;
            event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
            const rect = event.currentTarget.getBoundingClientRect();
            marqueeDrag.current = { pointer: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top, additive: event.shiftKey || event.ctrlKey || event.metaKey };
          }}
          onPointerMove={event => {
            const drag = marqueeDrag.current, box = marqueeRect.current;
            if (!drag || drag.pointer !== event.pointerId || !box) return;
            const rect = event.currentTarget.getBoundingClientRect(), x = event.clientX - rect.left, y = event.clientY - rect.top;
            Object.assign(box.style, { display: "block", left: `${Math.min(drag.x, x)}px`, top: `${Math.min(drag.y, y)}px`, width: `${Math.abs(x - drag.x)}px`, height: `${Math.abs(y - drag.y)}px` });
          }}
          onPointerUp={event => {
            const drag = marqueeDrag.current, handle = r3f.current;
            if (!drag || drag.pointer !== event.pointerId || !handle) return;
            const rect = event.currentTarget.getBoundingClientRect();
            const chosen = verticesInMarquee(activeObject.vertices, handle.camera, rect.width, rect.height, drag, { x: event.clientX - rect.left, y: event.clientY - rect.top });
            setVertexIds(drag.additive ? [...new Set([...vertexIds, ...chosen])] : chosen);
            marqueeDrag.current = null;
            if (marqueeRect.current) marqueeRect.current.style.display = "none";
            event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onPointerCancel={() => { marqueeDrag.current = null; if (marqueeRect.current) marqueeRect.current.style.display = "none"; }}>
          <div ref={marqueeRect} className="clading-marquee" />
        </div>}
        {!hasWalls && model.prisms.length > 0 && (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-md bg-background/85 px-3 py-1.5 text-center text-[11px] text-muted-foreground">
            Belum ada dinding bermaterial di level ini — beri material lewat Pick Material di halaman Sketsa.
          </div>
        )}
      </div>
      {shots.length > 0 && (
        <div className="border-t border-border px-3 py-2">
          <div className="mb-1.5 text-[11px] text-muted-foreground">Screenshot · {shots.length}</div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {shots.map((s) => (
              <div key={s.id} className="group relative shrink-0">
                <button type="button" onClick={() => downloadUrl(s.dataUrl, `${fileBase}_${s.ts}.jpg`)} title="Unduh screenshot" className="block overflow-hidden rounded border border-border">
                  <img src={s.dataUrl} alt="Screenshot Detail 3D" className="h-16 w-auto" />
                </button>
                <button type="button" onClick={() => setShots((all) => all.filter((x) => x.id !== s.id))} aria-label="Hapus screenshot" className="absolute right-0.5 top-0.5 rounded bg-background/90 p-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

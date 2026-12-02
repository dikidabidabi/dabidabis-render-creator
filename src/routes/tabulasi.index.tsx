import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, FileText, Loader2, Layers, BarChart3, Table as TableIcon, PieChart, Inbox, Wallet, Download, Boxes, Car, Plus, Trash2, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { TabulasiNavigation } from "@/components/tabulasi-navigation";
import { loadMaterialLibrary, loadRksPasals, normalizeGeneralMaterialSelections, ROOM_MATERIAL_KINDS, type FacadeDirection, type GeneralMaterialSelections, type LibraryMaterial, type MaterialKind, type RoomMaterialKind, type RoomMaterials } from "@/lib/material-library";
import { patchStoredSketch } from "@/lib/sketch-store";
import { CeilingHeightPicker } from "@/components/ceiling-height-picker";
import { fillRoomCeiling, normalizeCeilingHeight, type CeilingHeight } from "@/lib/room-ceiling";
import { buildRksMhtml } from "@/lib/rks-document";
import { collectSpecMaterialRefs } from "@/lib/spec-outline";
import { toast } from "sonner";
import { fillFunctionZoneAssignments, newFunctionZone, normalizeFunctionZones, type FunctionZone } from "@/lib/function-zones";
import {
  type StructuralGrid,
  computeAllStructuralStats,
  collectGrids,
  levelInRange,
  spansForLevel,
  columnFootprintPolygon,
  gridColumnPoints,
} from "@/lib/structural-grid";
import {
  type ParkingArea,
  type ParkingObstacle,
  generateStalls,
  computeDiffableTotal,
  distributeDiffableAcrossLevels,
} from "@/lib/parking";

export const Route = createFileRoute("/tabulasi/")({
  head: () => ({
    meta: [
      { title: "Tabulasi — Dabidabi's" },
      { name: "description", content: "Tabulasi otomatis tiap sketsa: rekap KDB/KLB, rincian ruang per level, dan infografis prosentase fungsi." },
      { property: "og:title", content: "Tabulasi — Dabidabi's" },
      { property: "og:description", content: "Lihat rincian ruang, zona fungsi, dan perhitungan proyek Dabidabi's." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TabulasiPage,
});

// Mirror types from sketch.tsx (read-only)
type Point = { x: number; y: number };
type Layer = {
  id: string;
  name: string;
  points: Point[];
  areaM2: number;
  color: string;
  levelId?: string;
  coefficient?: number;
  isReferenceRoom?: boolean;
  functionZoneId?: string;
  roomMaterials?: RoomMaterials;
  ceilingHeightM?: CeilingHeight;
};
type Level = { id: string; name: string; mdpl: number; opacity: number; typicalCount?: number; typicalHeight?: number };
type Line = { a: Point; b: Point; kind?: "straight" | "arc" | "bezier"; bulge?: number; c1?: Point; c2?: Point; levelId?: string };
type Sketch = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  scale: string;
  layers: Layer[];
  levels: Level[];
  lines?: Line[];
  kdbPct?: number;
  klbCoef?: number;
  kdhPct?: number;
  ktbPct?: number;
  structuralGrid?: StructuralGrid;
  structuralGridExtras?: StructuralGrid[];
  parkingAreas?: ParkingArea[];
  mmGridRotation?: number;
  functionZones?: FunctionZone[];
  showSpecOutlineSlide?: boolean;
  generalMaterials?: GeneralMaterialSelections;
  fungsi?: string;
  geo?: { lat: number; lon: number; label?: string };
};
type StoreShape = { sketches: Sketch[]; openId: string | null };

const STORAGE_KEY = "dabidabis_sketch_v2";
const COST_KEY = "dabidabis_cost_v1";

function isLahan(name: string) {
  return name.trim().toLowerCase().startsWith("lahan");
}

function isVoid(name: string) {
  return name.trim().toLowerCase() === "void";
}

function isTaman(name: string) {
  return name.trim().toLowerCase().startsWith("taman");
}

function findMdplZeroLevel<T extends { mdpl: number }>(levels: T[]): T | undefined {
  return levels.find((l) => Math.abs(l.mdpl) < 1e-6);
}


function loadCostMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(COST_KEY);
    if (!raw) return {};
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

function saveCostMap(map: Record<string, number>) {
  try {
    localStorage.setItem(COST_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function fmtRp(n: number) {
  if (!Number.isFinite(n)) return "Rp 0";
  return "Rp " + Math.round(n).toLocaleString("id-ID");
}

function fmt(n: number, d = 2) {
  if (!Number.isFinite(n)) return "0";
  return n.toLocaleString("id-ID", { minimumFractionDigits: d, maximumFractionDigits: d });
}

function TabulasiPage() {
  const [sketches, setSketches] = useState<Sketch[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [materials, setMaterials] = useState<LibraryMaterial[]>([]);

  const load = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        setSketches([]);
        return;
      }
      const s = JSON.parse(raw) as StoreShape;
      if (s && Array.isArray(s.sketches)) {
        // Drop reference rooms (hasil ekspor masterplan) — tidak dihitung di tabulasi.
        const filtered = s.sketches.map((sk) => ({
          ...sk,
          layers: (sk.layers ?? []).filter((l) => !l.isReferenceRoom),
        }));
        setSketches(filtered as Sketch[]);
        setOpenId((prev) => {
          if (prev && s.sketches.some((x) => x.id === prev)) return prev;
          return s.openId ?? s.sketches[0]?.id ?? null;
        });
      }
    } catch {
      // ignore
    }
  };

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const reload = () => setMaterials(loadMaterialLibrary());
    reload();
    window.addEventListener("storage", reload);
    return () => window.removeEventListener("storage", reload);
  }, []);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Tabulasi</h1>
        <p className="text-sm text-muted-foreground">
          Rekap otomatis seluruh sketsa. Terhubung langsung dengan halaman Sketsa — setiap perubahan tersinkron.
        </p>
      </div>

      <TabulasiNavigation active="tabulasi" />

      {loaded && sketches.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface/40 p-10 text-center">
          <Inbox className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            Belum ada sketsa. Buat sketsa baru di halaman Sketsa untuk melihat tabulasinya di sini.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sketches.map((sk) => (
            <TabulasiBox
              key={sk.id}
              sketch={sk}
              open={openId === sk.id}
              onToggle={() => setOpenId((p) => (p === sk.id ? null : sk.id))}
              materials={materials}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function TabulasiBox({
  sketch,
  open,
  onToggle,
  materials,
}: {
  sketch: Sketch;
  open: boolean;
  onToggle: () => void;
  materials: LibraryMaterial[];
}) {
  const data = useMemo(() => computeStats(sketch), [sketch]);

  const handleDownloadExcel = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      downloadSketchExcel(sketch, data, materials);
    },
    [sketch, data, materials],
  );

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface/60 shadow-sm">
      <div className="flex w-full items-center justify-between gap-3 px-4 py-3">
        <button
          type="button"
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-3 text-left transition-colors hover:opacity-80"
        >
          <Layers className="h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{sketch.title}</div>
            <div className="truncate text-xs text-muted-foreground">
              Skala {sketch.scale} · {data.totalLahanM2 > 0 ? `Lahan ${fmt(data.totalLahanM2)} m²` : "Lahan belum ditentukan"} · {sketch.levels.length} lapis
            </div>
          </div>
        </button>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleDownloadExcel}
            className="h-8 gap-1.5 text-xs"
            title="Unduh semua tabel sebagai Excel"
          >
            <Download className="h-3.5 w-3.5" />
            Excel
          </Button>
          <button
            type="button"
            onClick={onToggle}
            aria-label={open ? "Tutup" : "Buka"}
            className="rounded p-1 text-muted-foreground hover:bg-surface"
          >
            {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="border-t border-border p-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Rekapitulasi" icon={<BarChart3 className="h-4 w-4" />}>
              <RekapSection data={data} />
            </Section>
            <Section title="Infografis" icon={<PieChart className="h-4 w-4" />}>
              <InfographicSection data={data} sketch={sketch} />
            </Section>
            <Section title="Komposisi Ruang" icon={<Boxes className="h-4 w-4" />}>
              <KomposisiSection sketch={sketch} />
            </Section>
            <Section title="Estimasi Biaya" icon={<Wallet className="h-4 w-4" />}>
              <CostEstimateSection sketch={sketch} />
            </Section>
          </div>
          <div className="mt-6 border-t border-border pt-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><TableIcon className="h-4 w-4" />Rincian per Level</h2>
            <LevelDetailSection sketch={sketch} materials={materials} />
          </div>
        </div>
      )}
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-background/40 p-3">
      <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {icon}
        {title}
      </div>
      {children}
    </div>
  );
}

// ---------- Computations ----------

type Stats = {
  totalLahanM2: number;
  totalRuangM2: number;
  totalEfektifM2: number; // coefficient 1, excluding lahan
  totalSaranaM2: number; // coefficient 0, excluding lahan
  totalSetengahM2: number; // coefficient 0.5
  kdbPct?: number;
  klbCoef?: number;
  kdhPct?: number;
  ktbPct?: number;
  kdbLimitM2: number; // KDB target = kdbPct% * lahan
  klbLimitM2: number; // KLB target = klbCoef * lahan
  kdhLimitM2: number; // KDH target = kdhPct% * lahan (min)
  ktbLimitM2: number; // KTB target = ktbPct% * lahan (max)
  kdbRencanaM2: number; // ground floor rooms (level dengan mdpl terendah)
  klbRencanaM2: number; // total ruang * koefisien
  kdhRencanaM2: number; // total "Taman" di level dasar
  ktbRencanaM2: number; // total ruang di LT B1
  jumlahLapis: number;
  ketinggianM: number;
  totalKolom: number;
  volumeBetonM3: number;
  parkingMobilTotal: number;
  parkingMotorTotal: number;
  parkingMobilAreaM2: number;
  parkingMotorAreaM2: number;
  parkingMobilEfficiencyPct: number;
  parkingMotorEfficiencyPct: number;
  parkingMobilByLevel: Array<{ levelId: string; levelName: string; count: number }>;
  parkingMotorByLevel: Array<{ levelId: string; levelName: string; count: number }>;
  parkingDiffableTotal: number;
  parkingDiffableByLevel: Array<{ levelId: string; levelName: string; count: number }>;
};

function computeStats(sk: Sketch): Stats {
  const layers = sk.layers ?? [];
  const levels = sk.levels ?? [];
  const tipMul: Record<string, number> = {};
  for (const lv of levels) tipMul[lv.id] = Math.max(1, lv.typicalCount ?? 1);
  const mul = (l: Layer) => (l.levelId ? tipMul[l.levelId] ?? 1 : 1);

  const sortedLv = [...levels].sort((a, b) => a.mdpl - b.mdpl);
  const groundLevel = findMdplZeroLevel(sortedLv) ?? sortedLv[0];
  const groundIdx = groundLevel ? sortedLv.findIndex((l) => l.id === groundLevel.id) : -1;
  const b1Level = groundIdx > 0 ? sortedLv[groundIdx - 1] : undefined;

  // Lahan = hanya layer "Lahan" di level dasar (mdpl 0)
  const lahan = layers.filter(
    (l) => isLahan(l.name) && groundLevel && l.levelId === groundLevel.id,
  );
  // Ruang utk KDB/KLB: bukan lahan, bukan void, bukan taman
  const ruang = layers.filter((l) => !isLahan(l.name) && !isVoid(l.name) && !isTaman(l.name));
  // Taman di level dasar (utk KDH)
  const tamanGround = layers.filter(
    (l) => isTaman(l.name) && groundLevel && l.levelId === groundLevel.id,
  );

  const totalLahanM2 = lahan.reduce((s, l) => s + (l.areaM2 || 0), 0);
  const totalRuangM2 = ruang.reduce((s, l) => s + (l.areaM2 || 0) * mul(l), 0);
  const totalEfektifM2 = ruang.filter((l) => (l.coefficient ?? 1) === 1).reduce((s, l) => s + l.areaM2 * mul(l), 0);
  const totalSaranaM2 = ruang.filter((l) => (l.coefficient ?? 1) === 0).reduce((s, l) => s + l.areaM2 * mul(l), 0);
  const totalSetengahM2 = ruang.filter((l) => (l.coefficient ?? 1) === 0.5).reduce((s, l) => s + l.areaM2 * mul(l), 0);

  const kdbLimitM2 = (sk.kdbPct ?? 0) > 0 && totalLahanM2 > 0 ? (sk.kdbPct! / 100) * totalLahanM2 : 0;
  const klbLimitM2 = (sk.klbCoef ?? 0) > 0 && totalLahanM2 > 0 ? sk.klbCoef! * totalLahanM2 : 0;
  const kdhLimitM2 = (sk.kdhPct ?? 0) > 0 && totalLahanM2 > 0 ? (sk.kdhPct! / 100) * totalLahanM2 : 0;
  const ktbLimitM2 = (sk.ktbPct ?? 0) > 0 && totalLahanM2 > 0 ? (sk.ktbPct! / 100) * totalLahanM2 : 0;

  // KDB Rencana: footprint level dasar (tidak digandakan tipikal)
  const kdbRencanaM2 = groundLevel
    ? ruang.filter((l) => l.levelId === groundLevel.id).reduce((s, l) => s + l.areaM2, 0)
    : 0;
  // KLB Rencana: total ruang * koefisien * tipikal (tanpa taman)
  const klbRencanaM2 = ruang.reduce((s, l) => s + l.areaM2 * (l.coefficient ?? 1) * mul(l), 0);
  // KDH Rencana: total taman di level dasar
  const kdhRencanaM2 = tamanGround.reduce((s, l) => s + l.areaM2, 0);
  // KTB Rencana: total ruang di LT B1 (tanpa lahan/void/taman)
  const ktbRencanaM2 = b1Level
    ? layers
        .filter((l) => l.levelId === b1Level.id && !isLahan(l.name) && !isVoid(l.name) && !isTaman(l.name))
        .reduce((s, l) => s + l.areaM2, 0)
    : 0;

  const jumlahLapis = levels.reduce((s, lv) => s + Math.max(1, lv.typicalCount ?? 1), 0);
  const typicalExtra = levels.reduce((s, lv) => s + (Math.max(1, lv.typicalCount ?? 1) - 1) * (Number.isFinite(Number(lv.typicalHeight)) && Number(lv.typicalHeight) > 0 ? Number(lv.typicalHeight) : 3), 0);
  const ketinggianM =
    (levels.length > 1
      ? Math.max(...levels.map((l) => l.mdpl)) - Math.min(...levels.map((l) => l.mdpl))
      : 0) + typicalExtra;



  const { totalColumns, concreteVolumeM3 } = computeAllStructuralStats(sk.structuralGrid, sk.structuralGridExtras, levels);

  // ===== Parkir =====
  const MINOR_PX = 8, MAJOR_EVERY = 10;
  const SCALE_M: Record<string, number> = { "1:100": 1, "1:200": 2, "1:500": 5, "1:1000": 10, "1:1200": 12, "1:1500": 15, "1:2000": 20 };
  const pxPerMeter = (MINOR_PX * MAJOR_EVERY) / (SCALE_M[sk.scale] ?? 1);
  const allLines: Line[] = sk.lines ?? [];
  const grids = collectGrids(sk.structuralGrid, sk.structuralGridExtras);
  const obstaclesForLevel = (lvId: string | undefined): ParkingObstacle[] => {
    const obs: ParkingObstacle[] = [];
    const wallBufferPx = 0.075 * pxPerMeter;
    for (const ln of allLines) {
      if (lvId && ln.levelId !== lvId) continue;
      if ((ln.kind ?? "straight") !== "straight") continue;
      obs.push({ kind: "wall", a: ln.a, b: ln.b, bufferPx: wallBufferPx });
    }
    const lv = levels.find((l) => l.id === lvId);
    if (!lv) return obs;
    for (const g of grids) {
      if (!levelInRange(g, lv, levels)) continue;
      const { spansX, spansY } = spansForLevel(g, lv.id);
      const halfCol = ((g.colSizeCm / 100) * pxPerMeter) / 2;
      const ang = ((g.rotation ?? 0) * Math.PI) / 180;
      const cos = Math.cos(ang), sin = Math.sin(ang);
      for (const cp of gridColumnPoints(g, lv.id, spansX, spansY)) {
        {
          const lx = cp.mx * pxPerMeter;
          const ly = cp.my * pxPerMeter;
          const wx = g.origin.x + lx * cos - ly * sin;
          const wy = g.origin.y + lx * sin + ly * cos;
          const corners = columnFootprintPolygon({ x: wx, y: wy }, halfCol * 2, ang, g.colShape);
          obs.push({ kind: "polygon", poly: corners });
        }
      }
    }
    return obs;
  };
  const parkingAreas: ParkingArea[] = sk.parkingAreas ?? [];
  const mmRotDeg = Number.isFinite(Number(sk.mmGridRotation)) ? Number(sk.mmGridRotation) : 0;
  const mmRotRad = (mmRotDeg * Math.PI) / 180;
  // Per-area metadata
  const areaInfo = new Map<string, { areaM2: number; isMotor: boolean }>();
  for (const area of parkingAreas) {
    const pts = area.pointsLocal ?? [];
    let acc = 0;
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      acc += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
    }
    const areaPx = Math.abs(acc) / 2;
    areaInfo.set(area.id, {
      areaM2: areaPx / (pxPerMeter * pxPerMeter),
      isMotor: area.kind === "motor",
    });
  }
  const obsByLevel = new Map<string, ParkingObstacle[]>();
  const getObs = (lid: string | undefined) => {
    const key = lid ?? "";
    if (!obsByLevel.has(key)) obsByLevel.set(key, obstaclesForLevel(lid));
    return obsByLevel.get(key)!;
  };
  // ===== Diffable two-pass =====
  // Group mobil areas by level
  const mobilAreasByLvl = new Map<string, ParkingArea[]>();
  for (const a of parkingAreas) {
    if ((a.kind ?? "mobil") !== "mobil") continue;
    const lid = a.levelId ?? "";
    if (!lid) continue;
    const arr = mobilAreasByLvl.get(lid) ?? [];
    arr.push(a);
    mobilAreasByLvl.set(lid, arr);
  }
  // Pass-1: baseline with only manual diffable
  const stallsPass1 = new Map<string, ReturnType<typeof generateStalls>>();
  for (const [lid, areas] of mobilAreasByLvl) {
    for (const a of areas) {
      const manual = new Set(a.diffable ?? []);
      stallsPass1.set(a.id, generateStalls(a, pxPerMeter, mmRotRad, getObs(lid), manual));
    }
  }
  const baseByLevel = new Map<string, number>();
  let baseTotal = 0;
  for (const [lid, areas] of mobilAreasByLvl) {
    let n = 0;
    for (const a of areas) for (const s of stallsPass1.get(a.id) ?? []) if (s.valid) n++;
    baseByLevel.set(lid, n);
    baseTotal += n;
  }
  const diffTargetTotal = computeDiffableTotal(baseTotal);
  const lvlsAsc = [...mobilAreasByLvl.keys()]
    .map((id) => levels.find((l) => l.id === id))
    .filter((x): x is Level => !!x && (baseByLevel.get(x.id) ?? 0) > 0)
    .sort((a, b) => a.mdpl - b.mdpl)
    .map((l) => l.id);
  const targetByLevel = distributeDiffableAcrossLevels(lvlsAsc, diffTargetTotal);
  // Effective diffable keys per area (manual first, then sequential)
  const effDiffKeys = new Map<string, Set<string>>();
  for (const [lid, areas] of mobilAreasByLvl) {
    let need = Math.min(targetByLevel.get(lid) ?? 0, baseByLevel.get(lid) ?? 0);
    const picked = new Map<string, Set<string>>();
    for (const a of areas) picked.set(a.id, new Set());
    if (need > 0) {
      const validKeysByArea = new Map<string, Set<string>>();
      const orderSlots: Array<{ areaId: string; key: string }> = [];
      for (const a of areas) {
        const set = new Set<string>();
        for (const s of stallsPass1.get(a.id) ?? []) {
          if (!s.valid) continue;
          const k = `${s.row},${s.col}`;
          set.add(k);
          orderSlots.push({ areaId: a.id, key: k });
        }
        validKeysByArea.set(a.id, set);
      }
      const seen = new Set<string>();
      for (const a of areas) {
        const validSet = validKeysByArea.get(a.id) ?? new Set<string>();
        for (const k of a.diffable ?? []) {
          if (!validSet.has(k)) continue;
          const tag = `${a.id}|${k}`;
          if (seen.has(tag)) continue;
          seen.add(tag);
          if (need <= 0) break;
          picked.get(a.id)!.add(k);
          need--;
        }
        if (need <= 0) break;
      }
      for (const s of orderSlots) {
        if (need <= 0) break;
        const tag = `${s.areaId}|${s.key}`;
        if (seen.has(tag)) continue;
        seen.add(tag);
        picked.get(s.areaId)!.add(s.key);
        need--;
      }
    }
    for (const [aid, set] of picked) effDiffKeys.set(aid, set);
  }
  // Pass-2: regenerate stalls with effective diffable keys
  let parkingMobilTotal = 0; // regular only
  let parkingMotorTotal = 0;
  let parkingDiffableTotal = 0;
  let parkingMobilAreaM2 = 0;
  let parkingMotorAreaM2 = 0;
  let parkingMobilOccupiedM2 = 0;
  let parkingMotorOccupiedM2 = 0;
  const parkingMobilByLevel = new Map<string, number>(); // regular only
  const parkingMotorByLevel = new Map<string, number>();
  const parkingDiffableByLevel = new Map<string, number>();
  for (const area of parkingAreas) {
    const meta = areaInfo.get(area.id);
    if (!meta) continue;
    const diffKeys = effDiffKeys.get(area.id);
    const stalls = generateStalls(area, pxPerMeter, mmRotRad, getObs(area.levelId), diffKeys);
    const validStalls = stalls.filter((s) => s.valid);
    if (meta.isMotor) {
      const n = validStalls.length;
      const stallAreaM2 = 0.75 * 2.0;
      parkingMotorTotal += n;
      parkingMotorOccupiedM2 += n * stallAreaM2;
      parkingMotorAreaM2 += meta.areaM2;
      if (area.levelId) parkingMotorByLevel.set(area.levelId, (parkingMotorByLevel.get(area.levelId) ?? 0) + n);
    } else {
      let regCount = 0;
      let diffCount = 0;
      for (const s of validStalls) {
        if (diffKeys && diffKeys.has(`${s.row},${s.col}`)) diffCount++;
        else regCount++;
      }
      parkingMobilTotal += regCount;
      parkingDiffableTotal += diffCount;
      parkingMobilOccupiedM2 += regCount * (2.4 * 5.0) + diffCount * (3.7 * 5.0);
      parkingMobilAreaM2 += meta.areaM2;
      if (area.levelId) {
        parkingMobilByLevel.set(area.levelId, (parkingMobilByLevel.get(area.levelId) ?? 0) + regCount);
        if (diffCount > 0) parkingDiffableByLevel.set(area.levelId, (parkingDiffableByLevel.get(area.levelId) ?? 0) + diffCount);
      }
    }
  }
  const parkingMobilEfficiencyPct = parkingMobilAreaM2 > 0
    ? (parkingMobilOccupiedM2 * 100) / parkingMobilAreaM2
    : 0;
  const parkingMotorEfficiencyPct = parkingMotorAreaM2 > 0
    ? (parkingMotorOccupiedM2 * 100) / parkingMotorAreaM2
    : 0;

  return {
    totalLahanM2,
    totalRuangM2,
    totalEfektifM2,
    totalSaranaM2,
    totalSetengahM2,
    kdbPct: sk.kdbPct,
    klbCoef: sk.klbCoef,
    kdhPct: sk.kdhPct,
    ktbPct: sk.ktbPct,
    kdbLimitM2,
    klbLimitM2,
    kdhLimitM2,
    ktbLimitM2,
    kdbRencanaM2,
    klbRencanaM2,
    kdhRencanaM2,
    ktbRencanaM2,
    jumlahLapis,
    ketinggianM,
    totalKolom: totalColumns,
    volumeBetonM3: concreteVolumeM3,
    parkingMobilTotal,
    parkingMotorTotal,
    parkingMobilAreaM2,
    parkingMotorAreaM2,
    parkingMobilEfficiencyPct,
    parkingMotorEfficiencyPct,
    parkingMobilByLevel: Array.from(parkingMobilByLevel.entries()).map(([levelId, count]) => ({
      levelId,
      levelName: levels.find((l) => l.id === levelId)?.name ?? levelId,
      count,
    })),
    parkingMotorByLevel: Array.from(parkingMotorByLevel.entries()).map(([levelId, count]) => ({
      levelId,
      levelName: levels.find((l) => l.id === levelId)?.name ?? levelId,
      count,
    })),
    parkingDiffableTotal,
    parkingDiffableByLevel: Array.from(parkingDiffableByLevel.entries()).map(([levelId, count]) => ({
      levelId,
      levelName: levels.find((l) => l.id === levelId)?.name ?? levelId,
      count,
    })),
  };
}


// ---------- Sections ----------

function RekapSection({ data }: { data: Stats }) {
  const kdbDev = data.kdbLimitM2 - data.kdbRencanaM2; // positive = under limit (hijau)
  const klbDev = data.klbLimitM2 - data.klbRencanaM2;
  // KDH: target adalah minimum — rencana ≥ limit = hijau (invert)
  const kdhDev = data.kdhRencanaM2 - data.kdhLimitM2;
  // KTB: target adalah maksimum — rencana ≤ limit = hijau (sama seperti KDB)
  const ktbDev = data.ktbLimitM2 - data.ktbRencanaM2;
  return (
    <div className="space-y-2 text-sm">
      <Row label="Luas Lahan" value={`${fmt(data.totalLahanM2)} m²`} />
      <Row label="Jumlah Lapis" value={`${data.jumlahLapis}`} />
      <Row label="Ketinggian" value={`${fmt(data.ketinggianM, 1)} m`} />
      <div className="my-2 h-px bg-border" />
      <Row
        label={`KDB${data.kdbPct ? ` (${data.kdbPct}%)` : ""}`}
        value={`${fmt(data.kdbLimitM2)} m²`}
        muted={!data.kdbPct}
      />
      <Row label="KDB Rencana" value={`${fmt(data.kdbRencanaM2)} m²`} />
      {data.kdbPct ? <DeviationRow dev={kdbDev} /> : null}
      <div className="my-2 h-px bg-border" />
      <Row
        label={`KLB${data.klbCoef ? ` (×${data.klbCoef})` : ""}`}
        value={`${fmt(data.klbLimitM2)} m²`}
        muted={!data.klbCoef}
      />
      <Row label="KLB Rencana" value={`${fmt(data.klbRencanaM2)} m²`} />
      {data.klbCoef ? <DeviationRow dev={klbDev} /> : null}
      <div className="my-2 h-px bg-border" />
      <Row
        label={`KDH${data.kdhPct ? ` (min ${data.kdhPct}%)` : ""}`}
        value={`${fmt(data.kdhLimitM2)} m²`}
        muted={!data.kdhPct}
      />
      <Row label="KDH Rencana" value={`${fmt(data.kdhRencanaM2)} m²`} />
      {data.kdhPct ? <DeviationRow dev={kdhDev} invert /> : null}
      <div className="my-2 h-px bg-border" />
      <Row
        label={`KTB${data.ktbPct ? ` (maks ${data.ktbPct}%)` : ""}`}
        value={`${fmt(data.ktbLimitM2)} m²`}
        muted={!data.ktbPct}
      />
      <Row label="KTB Rencana" value={`${fmt(data.ktbRencanaM2)} m²`} />
      {data.ktbPct ? <DeviationRow dev={ktbDev} /> : null}
      <div className="my-2 h-px bg-border" />
      <Row label="Total Luas Ruang" value={`${fmt(data.totalRuangM2)} m²`} />
      <Row label="Luas Efektif" value={`${fmt(data.totalEfektifM2)} m²`} />
      <Row label="Luas Sarana" value={`${fmt(data.totalSaranaM2)} m²`} />
      {data.totalKolom > 0 && (
        <>
          <div className="my-2 h-px bg-border" />
          <Row label="Modul Struktur — Kolom" value={`${data.totalKolom} titik`} />
          <Row label="Volume Beton Kolom" value={`${fmt(data.volumeBetonM3, 2)} m³`} />
        </>
      )}
      {data.parkingMobilAreaM2 > 0 && (
        <>
          <div className="my-2 h-px bg-border" />
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Car className="h-3.5 w-3.5" /> Parkir Mobil
          </div>
          <Row label="Kapasitas Parkir Mobil (reguler)" value={`${data.parkingMobilTotal} mobil`} />
          <Row label="Luas Area Parkir Mobil" value={`${fmt(data.parkingMobilAreaM2)} m²`} />
          <Row label="Rasio Efisiensi Parkir Mobil" value={`${fmt(data.parkingMobilEfficiencyPct, 1)} %`} />
          {data.parkingMobilByLevel.length > 1 && data.parkingMobilByLevel.map((pl) => (
            <Row key={pl.levelId} label={`· ${pl.levelName}`} value={`${pl.count} mobil`} />
          ))}
          {data.parkingDiffableTotal > 0 && (
            <>
              <Row label="Kapasitas Lot Diffable" value={`${data.parkingDiffableTotal} lot`} />
              {data.parkingDiffableByLevel.length > 1 && data.parkingDiffableByLevel.map((pl) => (
                <Row key={`d-${pl.levelId}`} label={`· ${pl.levelName}`} value={`${pl.count} diffable`} />
              ))}
            </>
          )}
        </>
      )}
      {data.parkingMotorAreaM2 > 0 && (
        <>
          <div className="my-2 h-px bg-border" />
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Car className="h-3.5 w-3.5" /> Parkir Motor
          </div>
          <Row label="Kapasitas Parkir Motor" value={`${data.parkingMotorTotal} motor`} />
          <Row label="Luas Area Parkir Motor" value={`${fmt(data.parkingMotorAreaM2)} m²`} />
          <Row label="Rasio Efisiensi Parkir Motor" value={`${fmt(data.parkingMotorEfficiencyPct, 1)} %`} />
          {data.parkingMotorByLevel.length > 1 && data.parkingMotorByLevel.map((pl) => (
            <Row key={pl.levelId} label={`· ${pl.levelName}`} value={`${pl.count} motor`} />
          ))}
        </>
      )}
    </div>
  );
}



function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className={cn("text-muted-foreground", muted && "opacity-60")}>{label}</span>
      <span className={cn("font-mono tabular-nums", muted && "opacity-60")}>{value}</span>
    </div>
  );
}

function DeviationRow({ dev, invert }: { dev: number; invert?: boolean }) {
  // Default: dev = limit - rencana. negative => rencana > limit (kelebihan, merah, +)
  // Invert (KDH): dev = rencana - limit. negative => rencana < limit (kurang, merah, −)
  const good = invert ? dev >= 0 : dev >= 0;
  const exceed = dev < 0;
  const abs = Math.abs(dev);
  const sign = invert
    ? exceed
      ? "−"
      : "+"
    : exceed
      ? "+"
      : "−";
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted-foreground">Deviasi</span>
      <span className={cn("font-mono tabular-nums", good ? "text-emerald-500" : "text-red-500")}>
        {sign}
        {fmt(abs)} m²
      </span>
    </div>
  );
}


function MaterialPicker({
  kind,
  value,
  materials,
  onChange,
  onFillStart,
  addMode = false,
}: {
  kind: MaterialKind;
  value?: string;
  materials: LibraryMaterial[];
  onChange: (value: string) => void;
  onFillStart?: (event: React.PointerEvent<HTMLSpanElement>) => void;
  addMode?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const options = materials.filter((item) => item.kind === kind && item.name.trim());
  const selected = materials.find((item) => item.id === value);
  return (
    <div className="group/material-picker relative">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" role="combobox" aria-expanded={open} aria-label={addMode ? `Tambahkan material ${kind}` : `Material ${kind}`} className={cn("h-8 w-full min-w-0 justify-between px-2 text-left text-xs font-normal", !value && !addMode && "text-muted-foreground/50")}>
            {addMode && <Plus className="h-3.5 w-3.5 shrink-0" />}
            <span className="truncate">{addMode ? "Tambahkan material" : selected?.name || (value ? "Material dihapus" : "Pilih material")}</span>{!addMode && <ChevronDown className="shrink-0 opacity-60" />}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[240px] p-0">
          <Command>
            <CommandInput placeholder={`Cari material ${kind}…`} />
            <CommandList>
              <CommandEmpty>Material tidak ditemukan.</CommandEmpty>
              <CommandGroup>
                <CommandItem value="Tanpa material" onSelect={() => { onChange(""); setOpen(false); }}>Tanpa material</CommandItem>
                {options.map((item) => (
                  <CommandItem key={item.id} value={`${item.name} ${item.id}`} onSelect={() => { onChange(item.id); setOpen(false); }}>
                    {item.image && <img src={item.image} alt="" className="h-7 w-7 shrink-0 rounded-sm object-cover" />}
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    {value === item.id && <Check className="ml-auto" />}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {value && onFillStart && (
        <span
          role="button"
          aria-label={`Salin material ${kind} ke baris lain`}
          title="Tarik untuk menyalin ke baris lain"
          className="absolute -bottom-0.5 -right-0.5 z-10 h-2.5 w-2.5 cursor-ns-resize border border-background bg-primary touch-none opacity-70 transition-opacity group-hover/material-picker:opacity-100"
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onFillStart(event);
          }}
        />
      )}
    </div>
  );
}

function LevelDetailSection({ sketch, materials }: { sketch: Sketch; materials: LibraryMaterial[] }) {
  const [zones, setZones] = useState<FunctionZone[]>(() => normalizeFunctionZones(sketch.functionZones));
  const [assignments, setAssignments] = useState<Record<string, string>>(() => Object.fromEntries((sketch.layers ?? []).map((layer) => [layer.id, layer.functionZoneId ?? ""])));
  const [roomMaterials, setRoomMaterials] = useState<Record<string, RoomMaterials>>(() => Object.fromEntries((sketch.layers ?? []).map((layer) => [layer.id, layer.roomMaterials ?? {}])));
  const [ceilings, setCeilings] = useState<Record<string, CeilingHeight>>(() => Object.fromEntries((sketch.layers ?? []).map(layer => [layer.id, normalizeCeilingHeight(layer.ceilingHeightM)])));
  type FillDrag = { levelId: string; kind: RoomMaterialKind | "ceiling-height" | "function-zone"; sourceIndex: number; targetIndex: number; materialId: string };
  const [fillDrag, setFillDrag] = useState<FillDrag | null>(null);
  const materialSave = useRef<Promise<unknown>>(Promise.resolve());
  const [sendToOutline, setSendToOutline] = useState(sketch.showSpecOutlineSlide === true);
  const [generalMaterials, setGeneralMaterials] = useState(() => normalizeGeneralMaterialSelections(sketch.generalMaterials));
  const fillCleanup = useRef<(() => void) | null>(null);
  const [rksBusy, setRksBusy] = useState(false);
  const levels = [...(sketch.levels ?? [])].sort((a, b) => a.mdpl - b.mdpl);
  const ruang = (sketch.layers ?? []).filter((l) => !isLahan(l.name) && !isVoid(l.name) && !isTaman(l.name));
  useEffect(() => {
    setZones(normalizeFunctionZones(sketch.functionZones));
    setAssignments(Object.fromEntries((sketch.layers ?? []).map((layer) => [layer.id, layer.functionZoneId ?? ""])));
    setRoomMaterials(Object.fromEntries((sketch.layers ?? []).map((layer) => [layer.id, layer.roomMaterials ?? {}])));
    setCeilings(Object.fromEntries((sketch.layers ?? []).map(layer => [layer.id, normalizeCeilingHeight(layer.ceilingHeightM)])));
    setSendToOutline(sketch.showSpecOutlineSlide === true);
    setGeneralMaterials(normalizeGeneralMaterialSelections(sketch.generalMaterials));
  }, [sketch.id, sketch.updatedAt]);
  const toggleOutline = (checked: boolean) => {
    setSendToOutline(checked);
    materialSave.current = materialSave.current.catch(() => {}).then(() => patchStoredSketch(sketch.id, (stored) => ({ ...stored, showSpecOutlineSlide: checked })));
  };
  const persist = useCallback(async (nextZones: FunctionZone[], nextAssignments: Record<string, string>) => {
    await patchStoredSketch(sketch.id, (stored) => ({
      ...stored,
      functionZones: nextZones,
      layers: Array.isArray(stored.layers)
        ? stored.layers.map((layer: any) => {
            const functionZoneId = nextAssignments[String(layer.id)] || undefined;
            const next = { ...layer };
            if (functionZoneId) next.functionZoneId = functionZoneId;
            else delete next.functionZoneId;
            return next;
          })
        : stored.layers,
    }));
  }, [sketch.id]);
  const updateZone = (zoneId: string, name: string) => {
    setZones((current) => current.map((zone) => zone.id === zoneId ? { ...zone, name } : zone));
  };
  const removeZone = (zoneId: string) => {
    const nextZones = zones.filter((zone) => zone.id !== zoneId);
    const nextAssignments = Object.fromEntries(Object.entries(assignments).map(([roomId, value]) => [roomId, value === zoneId ? "" : value]));
    setZones(nextZones);
    setAssignments(nextAssignments);
    void persist(nextZones, nextAssignments);
  };
  const assignZone = (roomId: string, zoneId: string) => {
    const nextAssignments = { ...assignments, [roomId]: zoneId === "__none__" ? "" : zoneId };
    setAssignments(nextAssignments);
    void persist(zones, nextAssignments);
  };
  const assignMaterial = (roomId: string, kind: RoomMaterialKind, materialId: string) => {
    setRoomMaterials((current) => ({ ...current, [roomId]: { ...current[roomId], [kind]: materialId } }));
    materialSave.current = materialSave.current.catch(() => {}).then(() => patchStoredSketch(sketch.id, (stored) => ({
      ...stored,
      layers: Array.isArray(stored.layers) ? stored.layers.map((layer: any) => layer.id === roomId
        ? { ...layer, roomMaterials: { ...layer.roomMaterials, [kind]: materialId } }
        : layer) : stored.layers,
    })));
  };
  const assignCeiling = (roomId: string, value: CeilingHeight) => {
    setCeilings(current => ({ ...current, [roomId]: value }));
    materialSave.current = materialSave.current.catch(() => {}).then(() => patchStoredSketch(sketch.id, stored => ({ ...stored, layers: Array.isArray(stored.layers) ? stored.layers.map((layer: any) => layer.id === roomId ? { ...layer, ceilingHeightM: value } : layer) : stored.layers })));
  };
  const applyFill = (drag: FillDrag) => {
    const levelItems = ruang.filter((layer) => layer.levelId === drag.levelId);
    const first = Math.min(drag.sourceIndex, drag.targetIndex);
    const last = Math.max(drag.sourceIndex, drag.targetIndex);
    const roomIds = levelItems.slice(first, last + 1).map((layer) => layer.id);
    setFillDrag(null);
    if (roomIds.length < 2) return;
    if (drag.kind === "function-zone") {
      const nextAssignments = fillFunctionZoneAssignments(assignments, levelItems.map(layer => layer.id), drag.sourceIndex, drag.targetIndex, drag.materialId);
      setAssignments(nextAssignments);
      materialSave.current = materialSave.current.catch(() => {}).then(() => persist(zones, nextAssignments));
      return;
    }
    if (drag.kind === "ceiling-height") {
      const value = drag.materialId === "__none__" ? null : normalizeCeilingHeight(Number(drag.materialId));
      setCeilings(current => ({ ...current, ...Object.fromEntries(roomIds.map(id => [id, value])) }));
      materialSave.current = materialSave.current.catch(() => {}).then(() => patchStoredSketch(sketch.id, stored => ({ ...stored, layers: Array.isArray(stored.layers) ? fillRoomCeiling(stored.layers, drag.levelId, levelItems.map(layer => layer.id), drag.sourceIndex, drag.targetIndex, value) : stored.layers })));
      return;
    }
    const kind = drag.kind;
    setRoomMaterials((current) => {
      const next = { ...current };
      roomIds.forEach((roomId) => {
        next[roomId] = { ...next[roomId], [kind]: drag.materialId };
      });
      return next;
    });
    materialSave.current = materialSave.current.catch(() => {}).then(() => patchStoredSketch(sketch.id, (stored) => ({
      ...stored,
      layers: Array.isArray(stored.layers) ? stored.layers.map((layer: any) => roomIds.includes(String(layer.id))
        ? { ...layer, roomMaterials: { ...layer.roomMaterials, [kind]: drag.materialId } }
        : layer) : stored.layers,
    })));
  };
  const beginFill = (event: React.PointerEvent<HTMLSpanElement>, initial: FillDrag) => {
    fillCleanup.current?.();
    let current = initial;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = "none";
    setFillDrag(initial);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const move = (moveEvent: PointerEvent) => {
      const cell = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)?.closest<HTMLElement>("[data-fill-level][data-fill-kind][data-fill-index]");
      if (!cell || cell.dataset.fillLevel !== initial.levelId || cell.dataset.fillKind !== initial.kind) return;
      const targetIndex = Number(cell.dataset.fillIndex);
      if (!Number.isInteger(targetIndex) || targetIndex === current.targetIndex) return;
      current = { ...current, targetIndex };
      setFillDrag(current);
    };
    const cleanup = () => {
      document.body.style.userSelect = previousUserSelect;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      fillCleanup.current = null;
    };
    const up = () => {
      cleanup();
      applyFill(current);
    };
    const cancel = () => {
      cleanup();
      setFillDrag(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    window.addEventListener("pointercancel", cancel, { once: true });
    fillCleanup.current = cleanup;
  };
  useEffect(() => {
    return () => fillCleanup.current?.();
  }, []);
  const handleDownloadRks = async () => {
    if (rksBusy) return;
    // Use the latest on-screen selections so the file matches the table.
    const current: Sketch = {
      ...sketch,
      generalMaterials,
      layers: (sketch.layers ?? []).map((layer) => ({ ...layer, roomMaterials: roomMaterials[layer.id] ?? layer.roomMaterials })),
    };
    if (collectSpecMaterialRefs(current).length === 0) {
      toast.error("Belum ada material yang dipilih untuk dibuat RKS.");
      return;
    }
    setRksBusy(true);
    try {
      await downloadSketchRks(current, materials);
    } catch (error) {
      console.error(error);
      toast.error("RKS gagal dibuat. Silakan coba lagi.");
    } finally {
      setRksBusy(false);
    }
  };
  const saveGeneralMaterials = (next: GeneralMaterialSelections) => {
    setGeneralMaterials(next);
    materialSave.current = materialSave.current.catch(() => {}).then(() => patchStoredSketch(sketch.id, (stored) => ({ ...stored, generalMaterials: next })));
  };
  if (levels.length === 0) {
    return <div className="space-y-4"><p className="text-xs text-muted-foreground">Belum ada level.</p><GeneralMaterialsSection value={generalMaterials} materials={materials} onChange={saveGeneralMaterials} /></div>;
  }
  return (
    <div className="space-y-5 text-sm">
      {levels.map((lv) => {
        const items = ruang.filter((l) => l.levelId === lv.id);
        const totalAsli = items.reduce((s, l) => s + l.areaM2, 0);
        const totalEfektif = items.reduce((s, l) => s + l.areaM2 * (l.coefficient ?? 1), 0);
        return (
          <div key={lv.id} className="rounded-md border border-border/60">
            <div className="flex items-center justify-between bg-muted/30 px-2 py-1.5 text-xs font-medium">
              <span>{lv.name} · {fmt(lv.mdpl, 1)} Elev</span>
              <span className="font-mono tabular-nums text-muted-foreground">
                {fmt(totalEfektif)} m² efektif
              </span>
            </div>
            {items.length === 0 ? (
              <div className="px-2 py-2 text-xs text-muted-foreground">Belum ada ruang.</div>
            ) : (
              <div className="detail-table-scroll max-h-96 overflow-auto">
              <table className="w-full min-w-[1020px] text-xs">
                <thead className="sticky top-0 z-20 bg-background text-muted-foreground shadow-sm">
                  <tr className="border-b border-border/60 bg-muted/20">
                    <th colSpan={6} className="px-2 py-1 text-left font-medium">Rincian Ruang</th>
                    <th colSpan={ROOM_MATERIAL_KINDS.length} className="border-l border-border/60 px-2 py-1 font-medium">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>Material</span>
                        <div className="flex flex-wrap items-center gap-2">
                        <label className="flex cursor-pointer items-center gap-1.5 text-left text-[11px] font-normal text-foreground">
                          <Checkbox checked={sendToOutline} onCheckedChange={(value) => toggleOutline(value === true)} aria-label="Kirim ke slide Outline Spesifikasi" />
                          Kirim ke slide Outline Spesifikasi
                        </label>
                        <Button type="button" variant="outline" size="sm" className="h-7 gap-1 px-2 text-[11px] font-normal" onClick={() => void handleDownloadRks()} disabled={rksBusy} title="Unduh RKS (Rencana Kerja dan Syarat-syarat) sebagai file Word">
                          {rksBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
                          Download RKS
                        </Button>
                        </div>
                      </div>
                    </th>
                  </tr>
                  <tr className="border-b border-border/60">
                    <th className="px-2 py-1 text-left font-normal">Ruang</th>
                    <th className="px-2 py-1 text-left font-normal">Zona Fungsi</th>
                    <th className="px-2 py-1 text-right font-normal">Koef.</th>
                    <th className="px-2 py-1 text-right font-normal">Luas</th>
                    <th className="px-2 py-1 text-right font-normal">Efektif</th>
                    <th className="min-w-36 px-2 py-1 text-left font-normal">Tinggi plafon</th>
                    {ROOM_MATERIAL_KINDS.map((kind) => <th key={kind} className="min-w-40 px-2 py-1 text-left font-normal capitalize">{kind}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {items.map((r, rowIndex) => {
                    const coef = r.coefficient ?? 1;
                    return (
                      <tr key={r.id} className="border-b border-border/40 last:border-0">
                        <td className="px-2 py-1">{r.name}</td>
                        <td data-fill-level={lv.id} data-fill-kind="function-zone" data-fill-index={rowIndex} className={cn("min-w-36 px-2 py-1 transition-colors", fillDrag?.levelId === lv.id && fillDrag.kind === "function-zone" && rowIndex >= Math.min(fillDrag.sourceIndex, fillDrag.targetIndex) && rowIndex <= Math.max(fillDrag.sourceIndex, fillDrag.targetIndex) && "bg-primary/10")}>
                          <div className="group/zone-picker relative">
                          <Select value={assignments[r.id] || "__none__"} onValueChange={(value) => assignZone(r.id, value)} disabled={zones.length === 0}>
                            <SelectTrigger aria-label={`Zona fungsi ${r.name}`} className={cn("h-7 text-xs", !assignments[r.id] && "text-muted-foreground/50")}><SelectValue placeholder="Belum dipilih" /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">Belum dipilih</SelectItem>
                              {zones.map((zone) => <SelectItem key={zone.id} value={zone.id}>{zone.name}</SelectItem>)}
                            </SelectContent>
                          </Select>
                          {zones.length > 0 && (
                            <span
                              role="button"
                              aria-label={`Salin zona fungsi ${r.name} ke baris lain`}
                              title="Tarik untuk menyalin ke baris lain"
                              className="absolute -bottom-0.5 -right-0.5 z-10 h-2.5 w-2.5 cursor-ns-resize border border-background bg-primary touch-none opacity-70 transition-opacity group-hover/zone-picker:opacity-100"
                              onPointerDown={event => {
                                event.preventDefault();
                                event.stopPropagation();
                                beginFill(event, { levelId: lv.id, kind: "function-zone", sourceIndex: rowIndex, targetIndex: rowIndex, materialId: assignments[r.id] ?? "" });
                              }}
                            />
                          )}
                          </div>
                        </td>
                        <td className="px-2 py-1 text-right font-mono tabular-nums">{coef}</td>
                        <td className="px-2 py-1 text-right font-mono tabular-nums">{fmt(r.areaM2)}</td>
                        <td className="px-2 py-1 text-right font-mono tabular-nums">{fmt(r.areaM2 * coef)}</td>
                        <td data-fill-level={lv.id} data-fill-kind="ceiling-height" data-fill-index={rowIndex} className={cn("min-w-36 px-2 py-1", fillDrag?.levelId === lv.id && fillDrag.kind === "ceiling-height" && rowIndex >= Math.min(fillDrag.sourceIndex, fillDrag.targetIndex) && rowIndex <= Math.max(fillDrag.sourceIndex, fillDrag.targetIndex) && "bg-primary/10")}>
                          <CeilingHeightPicker value={ceilings[r.id]} label={`Tinggi plafon ${r.name}`} onChange={value => assignCeiling(r.id, value)} onFillStart={event => beginFill(event, { levelId: lv.id, kind: "ceiling-height", sourceIndex: rowIndex, targetIndex: rowIndex, materialId: ceilings[r.id] === null ? "__none__" : String(ceilings[r.id] ?? 2.8) })} />
                        </td>
                        {ROOM_MATERIAL_KINDS.map((kind) => {
                          const dragFirst = fillDrag ? Math.min(fillDrag.sourceIndex, fillDrag.targetIndex) : -1;
                          const dragLast = fillDrag ? Math.max(fillDrag.sourceIndex, fillDrag.targetIndex) : -1;
                          const inFillRange = fillDrag?.levelId === lv.id && fillDrag.kind === kind && rowIndex >= dragFirst && rowIndex <= dragLast;
                          return (
                            <td
                              key={kind}
                              data-fill-level={lv.id}
                              data-fill-kind={kind}
                              data-fill-index={rowIndex}
                              className={cn("w-44 px-2 py-1 transition-colors", inFillRange && "bg-primary/10")}
                            >
                              <MaterialPicker
                                kind={kind}
                                value={roomMaterials[r.id]?.[kind]}
                                materials={materials}
                                onChange={(id) => assignMaterial(r.id, kind, id)}
                                onFillStart={roomMaterials[r.id]?.[kind] ? (event) => beginFill(event, { levelId: lv.id, kind, sourceIndex: rowIndex, targetIndex: rowIndex, materialId: roomMaterials[r.id]?.[kind] ?? "" }) : undefined}
                              />
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                  <tr className="bg-muted/20 font-medium">
                    <td className="px-2 py-1" colSpan={3}>Total</td>
                    <td className="px-2 py-1 text-right font-mono tabular-nums">{fmt(totalAsli)}</td>
                    <td className="px-2 py-1 text-right font-mono tabular-nums">{fmt(totalEfektif)}</td>
                    <td colSpan={ROOM_MATERIAL_KINDS.length + 1} />
                  </tr>
                </tbody>
              </table>
              </div>
            )}
          </div>
        );
      })}
      <GeneralMaterialsSection value={generalMaterials} materials={materials} onChange={saveGeneralMaterials} />
      <div className="rounded-md border border-border/60 p-2">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-medium">Tipologi Zona Fungsi</span>
          <Button type="button" variant="outline" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => {
            const nextZones = [...zones, newFunctionZone(zones)];
            setZones(nextZones);
            void persist(nextZones, assignments);
          }}><Plus className="h-3.5 w-3.5" />Tambah</Button>
        </div>
        {zones.length === 0 ? <p className="text-xs text-muted-foreground">Tambahkan zona untuk mengelompokkan ruang.</p> : (
          <div className="space-y-2">
            {zones.map((zone) => <div key={zone.id} className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: zone.color }} />
              <Input value={zone.name} onChange={(event) => updateZone(zone.id, event.target.value)} onBlur={() => {
                const cleaned = zones.map((item) => item.id === zone.id ? { ...item, name: item.name.trim() || "Zona Tanpa Nama" } : item);
                setZones(cleaned);
                void persist(cleaned, assignments);
              }} className="h-8 text-xs" aria-label={`Nama ${zone.name}`} />
              <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => removeZone(zone.id)} title={`Hapus ${zone.name}`}><Trash2 className="h-3.5 w-3.5" /></Button>
            </div>)}
          </div>
        )}
      </div>
    </div>
  );
}

function GeneralMaterialList({ kind, values, materials, onChange }: { kind: MaterialKind; values: string[]; materials: LibraryMaterial[]; onChange: (values: string[]) => void }) {
  return <div className="space-y-2">
    {values.map((value, index) => <div key={`${value}-${index}`} className="flex items-center gap-2">
      <MaterialPicker kind={kind} value={value} materials={materials} onChange={(materialId) => {
        if (!materialId) onChange(values.filter((_, itemIndex) => itemIndex !== index));
        else onChange(values.map((item, itemIndex) => itemIndex === index ? materialId : item));
      }} />
      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" title="Hapus material" onClick={() => onChange(values.filter((_, itemIndex) => itemIndex !== index))}><Trash2 className="h-3.5 w-3.5" /></Button>
    </div>)}
    <MaterialPicker kind={kind} materials={materials} addMode onChange={(materialId) => {
      if (materialId) onChange([...values, materialId]);
    }} />
  </div>;
}

function GeneralMaterialsSection({ value, materials, onChange }: { value: GeneralMaterialSelections; materials: LibraryMaterial[]; onChange: (value: GeneralMaterialSelections) => void }) {
  const directions: FacadeDirection[] = ["barat", "timur", "utara", "selatan"];
  return <div className="rounded-md border border-border/60 p-3">
    <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Material Umum</div>
    <div className="grid gap-5 lg:grid-cols-2">
      <section><h3 className="mb-2 text-xs font-semibold">Pekerjaan Dasar</h3><GeneralMaterialList kind="pekerjaan dasar" values={value.foundation} materials={materials} onChange={(foundation) => onChange({ ...value, foundation })} /></section>
      <section><h3 className="mb-2 text-xs font-semibold">Fasad</h3><div className="grid gap-3 sm:grid-cols-2">{directions.map((direction) => <div key={direction}><div className="mb-1 text-xs font-medium capitalize">{direction}</div><GeneralMaterialList kind="fasad" values={value.facades[direction]} materials={materials} onChange={(items) => onChange({ ...value, facades: { ...value.facades, [direction]: items } })} /></div>)}</div></section>
    </div>
  </div>;
}

// ---------- Excel export ----------

function escapeXml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function tableHtml(title: string, headers: string[], rows: (string | number)[][]): string {
  const head = headers
    .map((h) => `<th style="background:#eee;border:1px solid #999;padding:4px;text-align:left;">${escapeXml(h)}</th>`)
    .join("");
  const body = rows
    .map(
      (r) =>
        "<tr>" +
        r
          .map(
            (c) =>
              `<td style="border:1px solid #ccc;padding:4px;${typeof c === "number" ? "text-align:right;mso-number-format:'0.00';" : ""}">${escapeXml(String(c))}</td>`,
          )
          .join("") +
        "</tr>",
    )
    .join("");
  return `<h3>${escapeXml(title)}</h3><table style="border-collapse:collapse;margin-bottom:16px;"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function downloadSketchExcel(sketch: Sketch, data: Stats, materials: LibraryMaterial[]) {
  const levels = [...(sketch.levels ?? [])].sort((a, b) => a.mdpl - b.mdpl);
  const ruang = (sketch.layers ?? []).filter((l) => !isLahan(l.name));

  const sections: string[] = [];

  // Rekapitulasi
  const rekapRows: (string | number)[][] = [
    ["Luas Lahan (m²)", Number(data.totalLahanM2.toFixed(2))],
    ["Jumlah Lapis", data.jumlahLapis],
    ["Ketinggian (m)", Number(data.ketinggianM.toFixed(2))],
    [`KDB${data.kdbPct ? ` (${data.kdbPct}%)` : ""} — Limit (m²)`, Number(data.kdbLimitM2.toFixed(2))],
    ["KDB Rencana (m²)", Number(data.kdbRencanaM2.toFixed(2))],
    [`KLB${data.klbCoef ? ` (×${data.klbCoef})` : ""} — Limit (m²)`, Number(data.klbLimitM2.toFixed(2))],
    ["KLB Rencana (m²)", Number(data.klbRencanaM2.toFixed(2))],
    [`KDH${data.kdhPct ? ` (min ${data.kdhPct}%)` : ""} — Limit (m²)`, Number(data.kdhLimitM2.toFixed(2))],
    ["KDH Rencana (m²)", Number(data.kdhRencanaM2.toFixed(2))],
    [`KTB${data.ktbPct ? ` (maks ${data.ktbPct}%)` : ""} — Limit (m²)`, Number(data.ktbLimitM2.toFixed(2))],
    ["KTB Rencana (m²)", Number(data.ktbRencanaM2.toFixed(2))],
    ["Total Luas Ruang (m²)", Number(data.totalRuangM2.toFixed(2))],
    ["Luas Efektif (m²)", Number(data.totalEfektifM2.toFixed(2))],
    ["Luas Sarana (m²)", Number(data.totalSaranaM2.toFixed(2))],
    ["Luas Semi (m²)", Number(data.totalSetengahM2.toFixed(2))],
  ];
  if (data.totalKolom > 0) {
    rekapRows.push(["Modul Struktur — Kolom (titik)", data.totalKolom]);
    rekapRows.push(["Volume Beton Kolom (m³)", Number(data.volumeBetonM3.toFixed(2))]);
  }
  sections.push(tableHtml("Rekapitulasi", ["Parameter", "Nilai"], rekapRows));

  // Rincian per Level
  for (const lv of levels) {
    const items = ruang.filter((l) => l.levelId === lv.id);
    if (items.length === 0) continue;
    const rows: (string | number)[][] = items.map((r) => {
      const coef = r.coefficient ?? 1;
      const zoneName = normalizeFunctionZones(sketch.functionZones).find((zone) => zone.id === r.functionZoneId)?.name ?? "";
      return [r.name, zoneName, coef, Number(r.areaM2.toFixed(2)), Number((r.areaM2 * coef).toFixed(2)), ...ROOM_MATERIAL_KINDS.map((kind) => materials.find((m) => m.id === r.roomMaterials?.[kind])?.name ?? "")];
    });
    const totalAsli = items.reduce((s, l) => s + l.areaM2, 0);
    const totalEfektif = items.reduce((s, l) => s + l.areaM2 * (l.coefficient ?? 1), 0);
    rows.push(["TOTAL", "", "", Number(totalAsli.toFixed(2)), Number(totalEfektif.toFixed(2)), "", "", ""]);
    sections.push(
      tableHtml(
        `Rincian — ${lv.name} (${fmt(lv.mdpl, 1)} Elev)`,
        ["Ruang", "Zona Fungsi", "Koef.", "Luas (m²)", "Efektif (m²)", "Material Lantai", "Material Dinding", "Material Plafon"],
        rows,
      ),
    );
  }

  const general = normalizeGeneralMaterialSelections(sketch.generalMaterials);
  const materialName = (id: string) => materials.find((material) => material.id === id)?.name ?? "";
  sections.push(tableHtml("Pekerjaan Dasar", ["Material"], general.foundation.map((id) => [materialName(id)])));
  sections.push(tableHtml("Fasad", ["Sisi", "Material"], (["barat", "timur", "utara", "selatan"] as FacadeDirection[]).flatMap((direction) =>
    general.facades[direction].map((id) => [direction[0].toUpperCase() + direction.slice(1), materialName(id)]),
  )));

  // Distribusi per Level
  const totalAll = ruang.reduce((s, l) => s + l.areaM2, 0) || 1;
  const distRows: (string | number)[][] = levels.map((lv) => {
    const sum = ruang.filter((r) => r.levelId === lv.id).reduce((s, l) => s + l.areaM2, 0);
    return [lv.name, Number(sum.toFixed(2)), Number(((sum / totalAll) * 100).toFixed(2))];
  });
  sections.push(tableHtml("Distribusi per Level", ["Level", "Luas (m²)", "Persentase (%)"], distRows));

  // Estimasi biaya
  const costMap = loadCostMap();
  const rate = costMap[sketch.id] ?? 0;
  const totalCostM2 = (sketch.layers ?? [])
    .filter((l) => !isLahan(l.name) && !isVoid(l.name) && !isTaman(l.name))
    .reduce((s, l) => s + (l.areaM2 || 0), 0);
  const totalCost = totalCostM2 * rate;
  sections.push(
    tableHtml(
      "Estimasi Biaya",
      ["Parameter", "Nilai"],
      [
        ["Total Luas Terhitung (m²)", Number(totalCostM2.toFixed(2))],
        ["Biaya per m² (Rp)", rate],
        ["Estimasi Total (Rp)", Math.round(totalCost)],
        ["Arsitektur 25% (Rp)", Math.round(totalCost * 0.25)],
        ["Struktur 35% (Rp)", Math.round(totalCost * 0.35)],
        ["MEP 40% (Rp)", Math.round(totalCost * 0.4)],
      ],
    ),
  );

  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="UTF-8"><!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>${escapeXml(sketch.title).slice(0, 31)}</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]--></head><body><h2>${escapeXml(sketch.title)}</h2><p>Skala ${escapeXml(sketch.scale)}</p>${sections.join("")}</body></html>`;

  const blob = new Blob(["\uFEFF" + html], { type: "application/vnd.ms-excel" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeName = sketch.title.replace(/[^a-z0-9\-_ ]/gi, "_").slice(0, 60) || "tabulasi";
  a.href = url;
  a.download = `${safeName}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function downloadSketchRks(sketch: Sketch, materials: LibraryMaterial[]) {
  const data = computeStats(sketch);
  const levels = [...(sketch.levels ?? [])].sort((a, b) => a.mdpl - b.mdpl);
  const ruang = (sketch.layers ?? []).filter((l) => !isLahan(l.name) && !isVoid(l.name) && !isTaman(l.name));
  const overview: Array<{ label: string; value: string }> = [
    { label: "Nama Proyek", value: sketch.title || "Tanpa judul" },
  ];
  if (sketch.fungsi?.trim()) overview.push({ label: "Fungsi Bangunan", value: sketch.fungsi.trim() });
  if (sketch.geo && Number.isFinite(sketch.geo.lat) && Number.isFinite(sketch.geo.lon)) {
    overview.push({ label: "Lokasi", value: sketch.geo.label?.trim() || `${sketch.geo.lat.toFixed(5)}, ${sketch.geo.lon.toFixed(5)}` });
  }
  overview.push(
    { label: "Skala Gambar", value: sketch.scale },
    { label: "Luas Lahan", value: data.totalLahanM2 > 0 ? `${fmt(data.totalLahanM2)} m²` : "Belum ditentukan" },
    { label: "Jumlah Lapis", value: `${data.jumlahLapis} lapis` },
    { label: "Ketinggian Bangunan", value: `${fmt(data.ketinggianM)} m` },
    { label: "Total Luas Bangunan", value: `${fmt(data.totalRuangM2)} m²` },
    { label: "Luas Efektif", value: `${fmt(data.totalEfektifM2)} m²` },
    { label: "KDB Rencana", value: `${fmt(data.kdbRencanaM2)} m²${data.kdbLimitM2 > 0 ? ` (batas ${fmt(data.kdbLimitM2)} m²)` : ""}` },
    { label: "KLB Rencana", value: `${fmt(data.klbRencanaM2)} m²${data.klbLimitM2 > 0 ? ` (batas ${fmt(data.klbLimitM2)} m²)` : ""}` },
    { label: "KDH Rencana", value: `${fmt(data.kdhRencanaM2)} m²${data.kdhLimitM2 > 0 ? ` (minimal ${fmt(data.kdhLimitM2)} m²)` : ""}` },
    { label: "Jumlah Ruang", value: `${ruang.filter((l) => !l.isReferenceRoom).length} ruang` },
  );
  const { prepareRksAssets } = await import("@/lib/rks-assets");
  const assets = await prepareRksAssets(sketch, materials);
  const content = buildRksMhtml({
    projectTitle: sketch.title || "Tanpa judul",
    dateLabel: new Date().toLocaleDateString("id-ID", { month: "long", year: "numeric" }),
    overview,
    levels: levels.map((lv) => ({
      name: lv.name,
      elevation: `${fmt(lv.mdpl)} m`,
      typical: Math.max(1, lv.typicalCount ?? 1) > 1 ? `${Math.max(1, lv.typicalCount ?? 1)}×` : "—",
      area: `${fmt(ruang.filter((l) => l.levelId === lv.id).reduce((s, l) => s + (l.areaM2 || 0), 0))} m²`,
    })),
    sketch,
    materials,
    pasals: loadRksPasals(),
    ...assets,
  });
  const blob = new Blob([content], { type: "application/msword" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeName = (sketch.title || "proyek").replace(/[^a-z0-9\-_ ]/gi, "_").slice(0, 60);
  a.href = url;
  a.download = `RKS - ${safeName}.doc`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function InfographicSection({ data, sketch }: { data: Stats; sketch: Sketch }) {
  const total = data.totalRuangM2 || 1;
  const pctEfektif = (data.totalEfektifM2 / total) * 100;
  const pctSarana = (data.totalSaranaM2 / total) * 100;
  const pctSetengah = (data.totalSetengahM2 / total) * 100;

  const kdbUsage = data.kdbLimitM2 > 0 ? (data.kdbRencanaM2 / data.kdbLimitM2) * 100 : 0;
  const klbUsage = data.klbLimitM2 > 0 ? (data.klbRencanaM2 / data.klbLimitM2) * 100 : 0;
  const kdhUsage = data.kdhLimitM2 > 0 ? (data.kdhRencanaM2 / data.kdhLimitM2) * 100 : 0;
  const ktbUsage = data.ktbLimitM2 > 0 ? (data.ktbRencanaM2 / data.ktbLimitM2) * 100 : 0;


  // Per-level distribution
  const levels = [...(sketch.levels ?? [])].sort((a, b) => a.mdpl - b.mdpl);
  const ruang = (sketch.layers ?? []).filter((l) => !isLahan(l.name));
  const totalAll = ruang.reduce((s, l) => s + l.areaM2, 0) || 1;
  const perLevel = levels.map((lv) => {
    const sum = ruang.filter((r) => r.levelId === lv.id).reduce((s, l) => s + l.areaM2, 0);
    return { name: lv.name, pct: (sum / totalAll) * 100, m2: sum };
  });

  return (
    <div className="space-y-5 text-sm">
      <div>
        <div className="mb-2 text-xs font-medium text-muted-foreground">Fungsi Ruang</div>
        <div className="flex items-center gap-4">
          <DonutMulti
            size={120}
            thickness={8}
            segments={[
              { label: "Efektif", value: pctEfektif, color: "hsl(152 65% 45%)" },
              { label: "Semi", value: pctSetengah, color: "hsl(38 92% 55%)" },
              { label: "Sarana", value: pctSarana, color: "hsl(200 85% 55%)" },
            ]}
            centerValue={`${fmt(pctEfektif, 0)}%`}
            centerLabel="Efektif"
          />
          <div className="flex-1 space-y-1.5 text-xs">
            <LegendItem color="bg-emerald-500" label="Efektif" pct={pctEfektif} />
            <LegendItem color="bg-amber-500" label="Semi" pct={pctSetengah} />
            <LegendItem color="bg-sky-500" label="Sarana" pct={pctSarana} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <RingStat
          label="KDB"
          value={kdbUsage}
          caption={data.kdbLimitM2 > 0 ? `${fmt(data.kdbRencanaM2, 0)} / ${fmt(data.kdbLimitM2, 0)} m²` : "Belum diatur"}
        />
        <RingStat
          label="KLB"
          value={klbUsage}
          caption={data.klbLimitM2 > 0 ? `${fmt(data.klbRencanaM2, 0)} / ${fmt(data.klbLimitM2, 0)} m²` : "Belum diatur"}
        />
        <RingStat
          label="KDH"
          value={kdhUsage}
          invert
          caption={data.kdhLimitM2 > 0 ? `${fmt(data.kdhRencanaM2, 0)} / ${fmt(data.kdhLimitM2, 0)} m²` : "Belum diatur"}
        />
        <RingStat
          label="KTB"
          value={ktbUsage}
          caption={data.ktbLimitM2 > 0 ? `${fmt(data.ktbRencanaM2, 0)} / ${fmt(data.ktbLimitM2, 0)} m²` : "Belum diatur"}
        />
      </div>


      {perLevel.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-medium text-muted-foreground">Distribusi per Level</div>
          <div className="space-y-1.5">
            {perLevel.map((p) => (
              <div key={p.name}>
                <div className="mb-0.5 flex items-center justify-between text-xs">
                  <span>{p.name}</span>
                  <span className="font-mono tabular-nums text-muted-foreground">
                    {fmt(p.m2)} m² · {fmt(p.pct, 1)}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, p.pct)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function LegendItem({ color, label, pct }: { color: string; label: string; pct: number }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className={cn("h-2 w-2 shrink-0 rounded-full", color)} />
      <span className="text-muted-foreground">{label}</span>
      <span className="ml-auto font-mono tabular-nums">{fmt(pct, 1)}%</span>
    </div>
  );
}

function DonutMulti({
  segments,
  size = 120,
  thickness = 8,
  centerValue,
  centerLabel,
}: {
  segments: { label: string; value: number; color: string }[];
  size?: number;
  thickness?: number;
  centerValue?: string;
  centerLabel?: string;
}) {
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  let offset = 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="hsl(var(--muted))" strokeWidth={thickness} opacity={0.35} />
        {segments.map((s) => {
          const len = (s.value / total) * c;
          const dash = `${len} ${c - len}`;
          const el = (
            <circle
              key={s.label}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={thickness}
              strokeDasharray={dash}
              strokeDashoffset={-offset}
              strokeLinecap="butt"
            />
          );
          offset += len;
          return el;
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center leading-tight">
        {centerValue && <span className="font-mono text-lg font-semibold tabular-nums">{centerValue}</span>}
        {centerLabel && <span className="text-[10px] text-muted-foreground">{centerLabel}</span>}
      </div>
    </div>
  );
}

function RingStat({ label, value, caption, invert }: { label: string; value: number; caption?: string; invert?: boolean }) {
  const over = value > 100;
  const pct = Math.max(0, Math.min(100, value));
  const size = 84;
  const thickness = 6;
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const dash = (pct / 100) * c;
  // Default (KDB/KLB/KTB): di bawah limit hijau, mendekati kuning, lewat merah.
  // Invert (KDH): minimal — mencapai/melebihi hijau, di bawah merah.
  const color = invert
    ? value >= 100
      ? "hsl(152 65% 45%)"
      : value >= 70
        ? "hsl(38 92% 55%)"
        : "hsl(0 84% 60%)"
    : over
      ? "hsl(0 84% 60%)"
      : value > 85
        ? "hsl(38 92% 55%)"
        : "hsl(152 65% 45%)";

  return (
    <div className="flex flex-col items-center rounded-lg border border-border/60 bg-background/40 p-2">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="hsl(var(--muted))" strokeWidth={thickness} opacity={0.35} />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={thickness}
            strokeDasharray={`${dash} ${c - dash}`}
            strokeLinecap="round"
          />
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center leading-tight">
          <span className="font-mono text-sm font-semibold tabular-nums">{fmt(value, 0)}%</span>
          <span className="text-[10px] text-muted-foreground">{label}</span>
        </div>
      </div>
      {caption && <div className="mt-1 text-center text-[10px] text-muted-foreground">{caption}</div>}
    </div>
  );
}

function CostEstimateSection({ sketch }: { sketch: Sketch }) {
  const totalM2 = useMemo(() => {
    return (sketch.layers ?? [])
      .filter((l) => !isLahan(l.name) && !isVoid(l.name) && !isTaman(l.name))
      .reduce((s, l) => s + (l.areaM2 || 0), 0);
  }, [sketch]);

  const [rate, setRate] = useState<number>(0);
  const [rateStr, setRateStr] = useState<string>("");

  useEffect(() => {
    const map = loadCostMap();
    const v = map[sketch.id] ?? 0;
    setRate(v);
    setRateStr(v ? String(v) : "");
  }, [sketch.id]);

  const update = useCallback(
    (v: number) => {
      setRate(v);
      const map = loadCostMap();
      if (v > 0) map[sketch.id] = v;
      else delete map[sketch.id];
      saveCostMap(map);
    },
    [sketch.id],
  );

  const total = totalM2 * rate;

  return (
    <div className="space-y-3 text-sm">
      <div>
        <label className="mb-1 block text-xs text-muted-foreground">Acuan biaya per m² (Rp)</label>
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          value={rateStr}
          placeholder="contoh: 7500000"
          onChange={(e) => {
            setRateStr(e.target.value);
            const n = parseFloat(e.target.value);
            update(Number.isFinite(n) && n >= 0 ? n : 0);
          }}
          className="h-8 text-sm"
        />
      </div>
      <div className="space-y-2 rounded-md border border-border/60 bg-background/40 p-2">
        <Row label="Total Luas Terhitung" value={`${fmt(totalM2)} m²`} />
        <Row label="Biaya per m²" value={fmtRp(rate)} />
        <div className="my-1 h-px bg-border" />
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Estimasi Total</span>
          <span className="font-mono text-base font-semibold tabular-nums">{fmtRp(total)}</span>
        </div>
      </div>
      <div className="space-y-1 rounded-md border border-border/60 bg-background/40 p-2">
        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          Pareto Biaya
        </div>
        {[
          { label: "Arsitektur", pct: 0.25 },
          { label: "Struktur", pct: 0.35 },
          { label: "MEP", pct: 0.40 },
        ].map((p) => (
          <div key={p.label} className="flex items-center justify-between gap-2 text-xs">
            <span className="text-muted-foreground">
              {p.label} <span className="font-mono">({(p.pct * 100).toFixed(0)}%)</span>
            </span>
            <span className="font-mono tabular-nums">{fmtRp(total * p.pct)}</span>
          </div>
        ))}
      </div>
      <p className="text-[10px] leading-relaxed text-muted-foreground">
        Tidak termasuk layer "Lahan" dan layer bernama "void".
      </p>
    </div>
  );
}

// ---------- Komposisi Ruang ----------

const KOMPOSISI_PALETTE = [
  "hsl(152 65% 45%)", "hsl(20 85% 55%)", "hsl(220 70% 55%)", "hsl(280 60% 55%)",
  "hsl(38 92% 55%)", "hsl(0 84% 60%)", "hsl(190 75% 45%)", "hsl(100 55% 45%)",
  "hsl(330 70% 55%)", "hsl(45 80% 50%)", "hsl(260 60% 60%)", "hsl(170 60% 40%)",
];

function normalizeRoomName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[._\-/()]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function roomGroupKey(name: string): { key: string; label: string } {
  const norm = normalizeRoomName(name);
  if (!norm) return { key: "lainnya", label: "Lainnya" };
  // Pengelompokan berdasarkan nama PERSIS termasuk angka, sehingga
  // "Unit 1 Htl" dan "Unit 2 Htl" terpisah sebagai dua kelompok.
  const key = norm;
  const label = key.split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  return { key, label };
}

function KomposisiSection({ sketch }: { sketch: Sketch }) {
  const layers = (sketch.layers ?? []).filter((l) => !isLahan(l.name) && !isVoid(l.name) && !isTaman(l.name));
  const levels = [...(sketch.levels ?? [])].sort((a, b) => a.mdpl - b.mdpl);
  const mul: Record<string, number> = {};
  for (const lv of levels) mul[lv.id] = Math.max(1, Math.round(lv.typicalCount ?? 1));

  type G = { key: string; label: string; count: number; area: number; levelIds: Set<string>; color: string };
  const map = new Map<string, G>();
  for (const l of layers) {
    const { key, label } = roomGroupKey(l.name);
    const k = (l.levelId && mul[l.levelId]) || 1;
    let g = map.get(key);
    if (!g) { g = { key, label, count: 0, area: 0, levelIds: new Set(), color: "#000" }; map.set(key, g); }
    g.count += k;
    g.area += (l.areaM2 || 0) * k;
    if (l.levelId) g.levelIds.add(l.levelId);
  }
  const groups = [...map.values()].sort((a, b) => b.area - a.area);
  groups.forEach((g, i) => { g.color = KOMPOSISI_PALETTE[i % KOMPOSISI_PALETTE.length]; });
  const totalArea = groups.reduce((s, g) => s + g.area, 0);
  const totalCount = groups.reduce((s, g) => s + g.count, 0);

  // Koefisien
  const coefBuckets = [
    { label: "Efektif", coef: 1 },
    { label: "Semi", coef: 0.5 },
    { label: "Sarana", coef: 0 },
  ].map((b) => {
    const items = layers.filter((l) => (l.coefficient ?? 1) === b.coef);
    return {
      ...b,
      count: items.reduce((s, l) => s + ((l.levelId && mul[l.levelId]) || 1), 0),
      area: items.reduce((s, l) => s + (l.areaM2 || 0) * ((l.levelId && mul[l.levelId]) || 1), 0),
    };
  });
  const coefTotal = coefBuckets.reduce((s, b) => s + b.area, 0) || 1;

  // Tipikalitas
  const tipMap = new Map<number, { area: number; count: number; levels: string[] }>();
  for (const lv of levels) {
    const k = Math.max(1, Math.round(lv.typicalCount ?? 1));
    const items = layers.filter((l) => l.levelId === lv.id);
    const e = tipMap.get(k) || { area: 0, count: 0, levels: [] };
    e.area += items.reduce((s, l) => s + (l.areaM2 || 0) * k, 0);
    e.count += items.length * k;
    e.levels.push(lv.name);
    tipMap.set(k, e);
  }
  const tipData = [...tipMap.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => ({
    k, label: k > 1 ? `Tipikal ×${k}` : "Non-tipikal", ...v,
  }));

  return (
    <div className="space-y-4 text-sm">
      <div className="flex items-center gap-3">
        <DonutMulti
          size={110}
          thickness={9}
          segments={groups.map((g) => ({ label: g.label, value: (g.area / (totalArea || 1)) * 100, color: g.color }))}
          centerValue={`${groups.length}`}
          centerLabel="kelompok"
        />
        <div className="flex-1 text-xs">
          <div className="mb-1 font-medium text-muted-foreground">Ringkasan</div>
          <Row label="Total kelompok" value={`${groups.length}`} />
          <Row label="Total item" value={`${totalCount}`} />
          <Row label="Total luas" value={`${fmt(totalArea)} m²`} />
        </div>
      </div>

      <div>
        <div className="mb-1 text-xs font-medium text-muted-foreground">Pengelompokkan Ruang</div>
        <div className="max-h-[260px] overflow-y-auto rounded-md border border-border/60">
          <table className="w-full text-xs">
            <thead className="bg-muted/30 text-muted-foreground">
              <tr>
                <th className="px-2 py-1 text-left font-normal">Kelompok</th>
                <th className="px-2 py-1 text-right font-normal">Jumlah</th>
                <th className="px-2 py-1 text-right font-normal">Luas m²</th>
                <th className="px-2 py-1 text-right font-normal">%</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.key} className="border-t border-border/40">
                  <td className="px-2 py-1">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2 w-2 rounded-sm" style={{ background: g.color }} />
                      {g.label}
                    </span>
                  </td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{g.count}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{fmt(g.area)}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{fmt((g.area / (totalArea || 1)) * 100, 1)}%</td>
                </tr>
              ))}
              <tr className="border-t border-border bg-muted/20 font-medium">
                <td className="px-2 py-1">Total</td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">{totalCount}</td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">{fmt(totalArea)}</td>
                <td className="px-2 py-1 text-right font-mono tabular-nums">100%</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <div className="mb-1 text-xs font-medium text-muted-foreground">Tipe Koefisien</div>
        <div className="space-y-1">
          {coefBuckets.map((b) => (
            <div key={b.label}>
              <div className="mb-0.5 flex items-center justify-between text-xs">
                <span>{b.label} <span className="text-muted-foreground">({b.count} item)</span></span>
                <span className="font-mono tabular-nums text-muted-foreground">{fmt(b.area)} m² · {fmt((b.area / coefTotal) * 100, 1)}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (b.area / coefTotal) * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="mb-1 text-xs font-medium text-muted-foreground">Tipikalitas Lantai</div>
        <div className="space-y-1 text-xs">
          {tipData.map((t) => (
            <div key={t.k} className="flex items-center justify-between gap-2 border-t border-border/40 pt-1 first:border-t-0 first:pt-0">
              <div className="min-w-0">
                <div className="font-medium">{t.label}</div>
                <div className="truncate text-[10px] text-muted-foreground">{t.levels.join(", ")}</div>
              </div>
              <div className="text-right font-mono tabular-nums text-muted-foreground">
                {t.count} · {fmt(t.area)} m²
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}



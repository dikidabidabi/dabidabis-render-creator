import { useState } from "react";
import {
  Box,
  Trash2,
  Pencil,
  Move,
  Plus,
  Minus,
  MousePointer2,
  Copy,
  Link2,
  ClipboardPaste,
  Unlink,
  Spline,
  Check,
  X,
  ArrowUpFromLine,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { boxOutline, DEFAULT_CLADING_COLOR, editCladingPoint, moveClading, normalizeCladingColor, type Clading } from "@/lib/clading";
import { Object3dMaterialPicker } from "@/components/object3d-material-picker";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cladingFaces, extrudeCladingFaces, snapCladingDistance } from "@/lib/clading";
import { moveCladingPoints } from "@/lib/clading-ops";

export type CladingPointSelection = { id: string; boxIndex: number; index: number };
export type CladingPlanMode = "draw" | "polygon" | "move" | "add" | "delete";
export function CladingTool({
  items,
  height,
  offset,
  onHeight,
  onOffset,
  onChange,
  mode,
  onMode,
  selection,
  onSelection,
  activeId,
  onActive,
  onCopy,
  onPaste,
  pasteLabel,
  ppm,
  objectMode = false, material = "beton", onMaterial, color = DEFAULT_CLADING_COLOR, onColor, onClosePolygon, onCancelPolygon, polygonCount = 0,
}: {
  items: Clading[];
  height: string;
  offset: string;
  onHeight: (v: string) => void;
  onOffset: (v: string) => void;
  onChange: (items: Clading[]) => void;
  mode: CladingPlanMode;
  onMode: (mode: CladingPlanMode) => void;
  selection: CladingPointSelection[];
  onSelection: (s: CladingPointSelection[]) => void;
  activeId: string | null;
  onActive: (id: string | null) => void;
  onCopy: (item: Clading, linked: boolean) => void;
  onPaste: (() => void) | null;
  pasteLabel: string;
  ppm: number;
  objectMode?: boolean; material?: string; onMaterial?: (value: string) => void;
  color?: string; onColor?: (value: string) => void;
  onClosePolygon?: () => void; onCancelPolygon?: () => void; polygonCount?: number;
}) {
  const [dx, setDx] = useState("0"),
    [dy, setDy] = useState("0"),
    [mx, setMx] = useState("0"),
    [my, setMy] = useState("0"),
    [mz, setMz] = useState("0");
  const [extrudeAxis, setExtrudeAxis] = useState("z+");
  const [extrudeDistance, setExtrudeDistance] = useState("0.5");
  const noun = objectMode ? "3D Object" : "clading";
  const primary = selection[0];
  const item = items.find((c) => c.id === primary?.id),
    box = primary && item?.boxes[primary.boxIndex],
    point = box && primary ? boxOutline(box)[primary.index] : undefined;
  const active = items.find((c) => c.id === activeId);
  const modeButton = (m: CladingPlanMode, label: string, Icon: typeof Box) => (
    <Button
      size="icon"
      variant={mode === m ? "secondary" : "ghost"}
      aria-label={label}
      title={label}
      onClick={() => onMode(m)}
    >
      <Icon className="h-4 w-4" />
    </Button>
  );
  return (
    <div className="space-y-3">
      {objectMode && onMaterial && <Object3dMaterialPicker value={active?.material ?? material} onChange={value => active ? onChange(items.map(c => c.id === active.id ? { ...c, material: value } : c)) : onMaterial(value)} />}
      {!objectMode && <Label className="block space-y-1 text-xs">
        {active ? `Warna ${active.name}` : "Warna clading baru"}
        <Input
          type="color"
          className="h-9 w-full cursor-pointer p-1"
          aria-label={active ? `Warna ${active.name}` : "Warna clading baru"}
          value={normalizeCladingColor(active?.color ?? color)}
          onChange={(event) => {
            const value = normalizeCladingColor(event.target.value);
            if (active) onChange(items.map(c => c.id === active.id ? { ...c, color: value } : c));
            else onColor?.(value);
          }}
        />
      </Label>}
      <div className="grid grid-cols-2 gap-2">
        <Label className="space-y-1 text-xs">
          Tinggi (m)
          <Input
            aria-label={`Tinggi ${noun}`}
            type="number"
            min="0.12"
            step="0.1"
            value={height}
            onChange={(e) => onHeight(e.target.value)}
          />
        </Label>
        <Label className="space-y-1 text-xs">
          Dasar dari level (m)
          <Input
            aria-label={`Dasar ${noun}`}
            type="number"
            step="0.1"
            value={offset}
            onChange={(e) => onOffset(e.target.value)}
          />
        </Label>
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label={`Edit titik ${noun}`}>
        {modeButton("draw", `Gambar kotak ${noun}`, Box)}
        {objectMode && modeButton("polygon", "Garis bidang tertutup", Spline)}
        {modeButton("move", `Edit titik ${noun}`, MousePointer2)}
        {modeButton("add", `Tambah titik ${noun}`, Plus)}
        {modeButton("delete", `Hapus titik ${noun}`, Minus)}
      </div>
      {mode === "polygon" && <div className="flex items-center gap-2"><span className="text-xs">{polygonCount} titik</span><Button size="icon" variant="outline" aria-label="Tutup bidang" title="Tutup bidang" disabled={polygonCount < 3} onClick={onClosePolygon}><Check className="h-4 w-4" /></Button><Button size="icon" variant="ghost" aria-label="Batalkan bidang" title="Batalkan bidang" onClick={onCancelPolygon}><X className="h-4 w-4" /></Button></div>}
      {mode !== "draw" && mode !== "polygon" && (
        <>
          <div className="text-xs text-muted-foreground">
            {selection.length > 1
              ? `${selection.length} titik terpilih`
              : point && primary
                ? `Titik ${primary.index + 1} · X ${Math.round((point.x / ppm) * 1000)} · Y ${Math.round((point.y / ppm) * 1000)} mm`
                : "Belum ada titik terpilih · tarik marquee untuk memilih banyak titik"}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Label className="text-xs">
              ΔX (mm)
              <Input
                aria-label={`Geser titik ${noun} X`}
                type="number"
                value={dx}
                onChange={(e) => setDx(e.target.value)}
              />
            </Label>
            <Label className="text-xs">
              ΔY (mm)
              <Input
                aria-label={`Geser titik ${noun} Y`}
                type="number"
                value={dy}
                onChange={(e) => setDy(e.target.value)}
              />
            </Label>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={!selection.length}
              onClick={() => {
                const next = moveCladingPoints(
                  items,
                  selection,
                  (Number(dx) / 1000) * ppm,
                  (Number(dy) / 1000) * ppm,
                );
                onChange(next);
                setDx("0");
                setDy("0");
              }}
            >
              <Move className="mr-1 h-3.5 w-3.5" />
              Geser titik
            </Button>
            <Button
              size="icon"
              variant="outline"
              disabled={selection.length !== 1 || !box || boxOutline(box).length <= 3}
              aria-label="Hapus titik terpilih"
              title="Hapus titik terpilih"
              onClick={() => {
                if (!item || !primary) return;
                const next = editCladingPoint(item, primary.boxIndex, primary.index, null);
                if (next === item) return;
                onChange(items.map((c) => (c.id === item.id ? next : c)));
                onSelection([]);
              }}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </>
      )}
      <div className="space-y-2 rounded-md border border-border p-2">
        <div className="text-xs font-medium">
          {active ? `${noun} terpilih: ${active.name}` : `Pilih ${noun} dari daftar`}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["X", mx, setMx],
              ["Y", my, setMy],
              ["Z", mz, setMz],
            ] as const
          ).map(([axis, value, set]) => (
            <Label key={axis} className="text-xs">
              Δ{axis} (mm)
              <Input
                aria-label={`Geser ${noun} ${axis}`}
                type="number"
                value={value}
                onChange={(e) => set(e.target.value)}
              />
            </Label>
          ))}
        </div>
        <Button
          size="sm"
          className="w-full"
          disabled={!active}
          onClick={() => {
            if (!active) return;
            const next = moveClading(
              active,
              (Number(mx) / 1000) * ppm,
              (Number(my) / 1000) * ppm,
              Number(mz) / 1000,
            );
            onChange(items.map((c) => (c.id === active.id ? next : c)));
            setMx("0");
            setMy("0");
            setMz("0");
          }}
        >
          <Move className="mr-1 h-3.5 w-3.5" />
          Geser {noun}
        </Button>
        {objectMode && <div className="flex flex-wrap items-center gap-2">
          <Select value={extrudeAxis} onValueChange={setExtrudeAxis}><SelectTrigger className="h-8 w-20" aria-label="Arah extrude"><SelectValue /></SelectTrigger><SelectContent>{["x+", "x-", "y+", "y-", "z+", "z-"].map(axis => <SelectItem key={axis} value={axis}>{axis.toUpperCase()}</SelectItem>)}</SelectContent></Select>
          <Input className="h-8 w-20" aria-label="Jarak extrude 3D Object (m)" type="number" value={extrudeDistance} onChange={event => setExtrudeDistance(event.target.value)} />
          <Button size="icon" variant="outline" aria-label="Extrude 3D Object" title="Extrude 3D Object" disabled={!active} onClick={() => {
            if (!active) return;
            const axis = extrudeAxis[0], sign = extrudeAxis.endsWith("+") ? 1 : -1;
            const faces = cladingFaces(active.boxes).filter(face => axis === "z" ? face.axis === "z" && face.sign === sign : face.normal && (axis === "x" ? face.normal.x * sign : face.normal.y * sign) > 0.99);
            const distance = snapCladingDistance(Number(extrudeDistance), 8 / ppm);
            onChange(items.map(item => item.id === active.id ? extrudeCladingFaces(item, faces, distance, ppm) : item));
          }}><ArrowUpFromLine className="h-4 w-4" /></Button>
        </div>}
        <div className="grid grid-cols-3 gap-1">
          <Button size="sm" variant="outline" disabled={!active} onClick={() => active && onCopy(active, false)}>
            <Copy className="mr-1 h-3.5 w-3.5" />
            Copy
          </Button>
          <Button size="sm" variant="outline" disabled={!active} onClick={() => active && onCopy(active, true)}>
            <Link2 className="mr-1 h-3.5 w-3.5" />
            Instance
          </Button>
          <Button size="sm" variant="outline" disabled={!onPaste} onClick={() => onPaste?.()} title={pasteLabel}>
            <ClipboardPaste className="mr-1 h-3.5 w-3.5" />
            Paste
          </Button>
        </div>
        <div className="text-[11px] text-muted-foreground">{pasteLabel}</div>
      </div>
      <div className="text-xs font-medium text-muted-foreground">
        Item 3D · {objectMode ? "3D Object" : "Clading"} ({items.length})
      </div>
      {items.map((c) => (
        <div key={c.id} className="flex items-center gap-1">
          <Button
            variant={c.id === activeId ? "secondary" : "ghost"}
            size="icon"
            className={cn("h-8 w-8 shrink-0", c.id === activeId && "text-primary")}
            aria-label={`Pilih ${c.name}`}
            title={`Pilih ${c.name}`}
            onClick={() => onActive(c.id === activeId ? null : c.id)}
          >
            {c.linkId ? <Link2 className="h-4 w-4" /> : <Box className="h-4 w-4" />}
          </Button>
          <Input
            className="h-8 min-w-0 text-xs"
            aria-label={`Nama ${c.name}`}
            value={c.name}
            onChange={(e) =>
              onChange(items.map((x) => (x.id === c.id ? { ...x, name: e.target.value } : x)))
            }
          />
          {c.linkId && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0"
              title={`Lepas instance ${c.name}`}
              aria-label={`Lepas instance ${c.name}`}
              onClick={() =>
                onChange(
                  items.map((x) => {
                    if (x.id !== c.id) return x;
                    const { linkId: _drop, ...rest } = x;
                    return rest;
                  }),
                )
              }
            >
              <Unlink className="h-3.5 w-3.5" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            title={`Edit titik ${c.name}`}
            aria-label={`Edit titik ${c.name}`}
            onClick={() => {
              onMode("move");
              onActive(c.id);
              onSelection([{ id: c.id, boxIndex: 0, index: 0 }]);
            }}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            title={`Hapus ${c.name}`}
            aria-label={`Hapus ${c.name}`}
            onClick={() => onChange(items.filter((x) => x.id !== c.id))}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
    </div>
  );
}

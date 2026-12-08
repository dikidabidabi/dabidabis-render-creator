// Slide Presentasi "Aksonometri Full": satu model bangunan utuh pada elevasi
// sebenarnya, memakai kamera dan pencahayaan yang sama dengan slide Detail 3D.
import { useEffect, useMemo, useState } from "react";
import type { Detail3dModel } from "@/lib/level-detail-3d";
import { renderDetail3dAxo, type AxoRender } from "@/components/detail3d-axo-renderer";

const INK = "#1d1d1b";
const MUTED = "#555555";
const BORDER = "#d8d4cc";
const ACCENT = "#e85d3a";
const cache = new WeakMap<Detail3dModel, Map<string, AxoRender>>();

export type FullAxonometricLevel = {
  id: string;
  name: string;
  mdpl: number;
  typicalCount?: number;
};

export type FullAxonometricSlideProps = {
  model: Detail3dModel;
  levels: FullAxonometricLevel[];
  slideWidth: number;
  slideHeight: number;
};

export function FullAxonometricSlide({ model, levels, slideWidth, slideHeight }: FullAxonometricSlideProps) {
  // Sama dengan kotak Detail 3D Full: rangka hanya untuk gambar potongan.
  const renderModel = useMemo(() => ({
    ...model,
    prisms: model.prisms.filter((prism) => prism.kind !== "ceilingFrame" && prism.kind !== "cladingFrame"),
  }), [model]);
  const viewW = Math.round(slideWidth * 0.72);
  const viewTop = Math.round(slideHeight * 0.16);
  const viewH = Math.round(slideHeight * 0.8);
  const cacheKey = `${viewW}x${viewH}`;
  const cached = cache.get(renderModel)?.get(cacheKey) ?? null;
  const [render, setRender] = useState<AxoRender | null>(cached);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const hit = cache.get(renderModel)?.get(cacheKey);
    if (hit) {
      setRender(hit);
      setFailed(false);
      return;
    }
    setRender(null);
    setFailed(false);
    try {
      // Tanpa viewDir: renderer memakai DETAIL3D_VIEW_DIR, sudut slide Detail 3D.
      const result = renderDetail3dAxo([{ model: renderModel, base: 0 }], [], viewW, viewH, { look: "bright" });
      if (!result) return;
      let bySize = cache.get(renderModel);
      if (!bySize) {
        bySize = new Map<string, AxoRender>();
        cache.set(renderModel, bySize);
      }
      if (bySize.size > 4) bySize.delete(bySize.keys().next().value as string);
      bySize.set(cacheKey, result);
      setRender(result);
    } catch (error) {
      console.warn("Aksonometri Full render failed", error);
      setFailed(true);
    }
  }, [cacheKey, renderModel, viewW, viewH]);

  const empty = renderModel.prisms.length === 0;
  const floorCount = levels.reduce((sum, level) => sum + Math.max(1, Math.round(Number(level.typicalCount) || 1)), 0);
  const fmt = (value: number) => value.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div data-full-axonometric-slide="true" style={{ position: "relative", width: "100%", height: "100%", background: "#ffffff", overflow: "hidden" }}>
      <div style={{ position: "absolute", left: "2%", top: viewTop, width: viewW, height: viewH }}>
        {render && <img data-full-axonometric-render="true" src={render.dataUrl} alt="Aksonometri full semua lantai" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" }} />}
        {!render && <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", padding: 40, textAlign: "center", fontFamily: "Manrope, sans-serif", fontSize: 18, color: MUTED }}>
          {empty ? "Belum ada lantai dengan ruang atau dinding bermaterial. Beri material dinding lewat Pick Material di halaman Sketsa." : failed ? "Aksonometri Full tidak dapat ditampilkan di perangkat ini." : "Menyiapkan aksonometri full…"}
        </div>}
      </div>
      <div style={{ position: "absolute", left: 52, top: 44, background: "rgba(255,255,255,0.92)", borderLeft: `8px solid ${ACCENT}`, padding: "16px 22px" }}>
        <div style={{ fontFamily: "Sora, sans-serif", fontSize: 28, fontWeight: 800 }}>AKSONOMETRI FULL</div>
        <div style={{ fontFamily: "Manrope, sans-serif", fontSize: 18, marginTop: 4 }}>Semua lantai · Model bangunan utuh</div>
        <div style={{ fontFamily: "Manrope, sans-serif", fontSize: 13, marginTop: 6, color: MUTED }}>
          {floorCount} lantai · tinggi model {fmt(renderModel.wallHeight)} m · {renderModel.counts.columns} kolom
        </div>
      </div>
      <aside aria-label="Daftar lantai Aksonometri Full" data-full-axonometric-legend="true" style={{ position: "absolute", right: "2%", top: "5%", width: "22%", maxHeight: "90%", overflow: "hidden", fontFamily: "Manrope, sans-serif", color: INK }}>
        <div style={{ fontFamily: "Sora, sans-serif", fontSize: 20, fontWeight: 800, marginBottom: 10 }}>Lantai</div>
        {[...levels].sort((a, b) => b.mdpl - a.mdpl).map((level) => {
          const mm = Math.round((Number(level.mdpl) || 0) * 1000);
          const typical = Math.max(1, Math.round(Number(level.typicalCount) || 1));
          return <div key={level.id} style={{ borderTop: `1px solid ${BORDER}`, padding: "8px 0" }}>
            <div style={{ fontSize: 15, fontWeight: 700 }}>{level.name}{typical > 1 ? ` · tipikal ×${typical}` : ""}</div>
            <div style={{ fontSize: 13, color: MUTED }}>Elevasi {mm >= 0 ? "+" : ""}{mm} mm</div>
          </div>;
        })}
      </aside>
    </div>
  );
}

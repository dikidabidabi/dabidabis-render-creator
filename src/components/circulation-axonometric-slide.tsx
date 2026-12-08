import { useEffect, useMemo, useState } from "react";
import { buildCirculationAxonometric, CIRCULATION_CONTEXT_OPACITY, CIRCULATION_LINK_OPACITY, type CirculationLevel } from "@/lib/circulation-axonometric";
import { renderDetail3dAxo, type AxoRender } from "./detail3d-axo-renderer";

const cache = new Map<string, AxoRender>();
export function CirculationAxonometricSlide({ levels, slideWidth, slideHeight }: { levels: CirculationLevel[]; slideWidth: number; slideHeight: number }) {
  const data = useMemo(() => buildCirculationAxonometric(levels), [levels]);
  const key = useMemo(() => JSON.stringify(levels) + `${slideWidth}:${slideHeight}`, [levels, slideWidth, slideHeight]);
  const [render, setRender] = useState<AxoRender | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const hit = cache.get(key);
    if (hit) { setRender(hit); return; }
    setRender(null); setFailed(false);
    try {
      const tokens = getComputedStyle(document.documentElement);
      const color = (name: string) => tokens.getPropertyValue(`--circulation-${name}`).trim();
      const parts = data.floors.flatMap(f => [
        { model: f.context, base: f.base, style: { color: color("context"), edges: color("context-edge"), opacity: CIRCULATION_CONTEXT_OPACITY } },
        { model: f.focus, base: f.base, style: { color: color("focus"), edges: color("focus-edge"), opacity: 1 } },
      ]);
      const points = data.floors.flatMap(f => {
        const b = f.focus.bounds;
        return b ? [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }].map((p, i) => ({ ...p, id: `${f.id}|${i}`, h: f.base })) : [];
      });
      const result = renderDetail3dAxo(parts, points, Math.round(slideWidth), Math.round(slideHeight * 0.87), { look: "bright", connectors: { faces: data.connectors, color: color("link"), opacity: CIRCULATION_LINK_OPACITY } });
      if (!result) return;
      if (cache.size >= 6) {
        const oldest = cache.keys().next().value;
        if (oldest) cache.delete(oldest);
      }
      cache.set(key, result); setRender(result);
    } catch (error) { console.warn("Aksonometri Sirkulasi", error); setFailed(true); }
  }, [data, key, slideWidth, slideHeight]);
  return <div data-circulation-axonometric-slide="true" className="relative h-full w-full overflow-hidden bg-[var(--circulation-paper)] text-[var(--circulation-ink)]">
    <header className="absolute left-[3%] right-[3%] top-[3%] flex items-baseline justify-between gap-6">
      <h2 className="font-display text-2xl font-extrabold">AKSONOMETRI SIRKULASI</h2>
      <span className="font-sans text-sm">{data.floors.length} lantai</span>
    </header>
    <div className="absolute inset-x-0 bottom-0 top-[13%]">
      {render ? <>
        <img data-circulation-axonometric-render="true" className="h-full w-full object-contain" src={render.dataUrl} alt="Aksonometri sirkulasi lantai terurai" />
        <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 ${slideWidth} ${slideHeight * 0.87}`} aria-hidden="true">
          {data.floors.map(f => {
            const corners = render.points.filter(p => p.id.startsWith(`${f.id}|`));
            const left = corners.reduce<(typeof corners)[number] | undefined>((best, p) => !best || p.x < best.x ? p : best, undefined);
            return left ? <text key={f.id} x={left.x - 12} y={left.y - 9} textAnchor="end" fontFamily="Manrope, sans-serif" fontSize="13" fill="var(--circulation-ink)">{f.name}</text> : null;
          })}
        </svg>
      </> : <div className="grid h-full place-items-center font-sans text-lg">{!data.floors.length ? "Belum ada lantai dengan tangga atau lift." : failed ? "Aksonometri sirkulasi tidak dapat ditampilkan di perangkat ini." : "Menyiapkan aksonometri sirkulasi…"}</div>}
    </div>
  </div>;
}
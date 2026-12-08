import { useEffect, useMemo, useState } from "react";
import { buildCirculationAxonometric, CIRCULATION_CONTEXT_OPACITY, CIRCULATION_LINK_OPACITY, type CirculationLevel } from "@/lib/circulation-axonometric";
import type { CirculationWorkerResponse } from "@/lib/circulation-axonometric.worker";
import { renderDetail3dAxo, type AxoRender } from "./detail3d-axo-renderer";

type CirculationData = ReturnType<typeof buildCirculationAxonometric>;
type CacheEntry = { data: CirculationData | null; renders: Map<string, AxoRender> };
const cache = new WeakMap<CirculationLevel[], CacheEntry>();

function entryFor(levels: CirculationLevel[]): CacheEntry {
  const existing = cache.get(levels);
  if (existing) return existing;
  const created: CacheEntry = { data: null, renders: new Map() };
  cache.set(levels, created);
  return created;
}

export function CirculationAxonometricSlide({ levels, slideWidth, slideHeight }: { levels: CirculationLevel[]; slideWidth: number; slideHeight: number }) {
  const [data, setData] = useState<CirculationData | null>(null);
  const [render, setRender] = useState<AxoRender | null>(null);
  const [failed, setFailed] = useState(false);
  const sizeKey = `${Math.round(slideWidth)}:${Math.round(slideHeight)}`;

  useEffect(() => {
    let cancelled = false;
    let worker: Worker | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const entry = entryFor(levels);
    const hit = entry.renders.get(sizeKey);
    if (hit && entry.data) {
      setData(entry.data);
      setRender(hit);
      setFailed(false);
      return;
    }

    setRender(null);
    setFailed(false);
    const fail = (error: unknown) => {
      if (cancelled) return;
      console.warn("Aksonometri Sirkulasi", error);
      setFailed(true);
    };
    const draw = (built: CirculationData) => {
      if (cancelled) return;
      entry.data = built;
      setData(built);
      if (!built.floors.length) return;
      // Beri browser satu kesempatan menggambar slide sebelum membuat PNG 3D.
      timer = setTimeout(() => {
        if (cancelled) return;
        try {
          const tokens = getComputedStyle(document.documentElement);
          const color = (name: string) => tokens.getPropertyValue(`--circulation-${name}`).trim();
          const parts = built.floors.flatMap(f => [
            { model: f.context, base: f.base, style: { color: color("context"), edges: color("context-edge"), opacity: CIRCULATION_CONTEXT_OPACITY } },
            { model: f.focus, base: f.base, style: { color: color("focus"), edges: color("focus-edge"), opacity: 1 } },
          ]);
          const points = built.floors.flatMap(f => {
            const b = f.focus.bounds;
            return b ? [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }].map((p, i) => ({ ...p, id: `${f.id}|${i}`, h: f.base })) : [];
          });
          const result = renderDetail3dAxo(parts, points, Math.round(slideWidth), Math.round(slideHeight * 0.87), {
            look: "bright",
            pixelRatio: 1,
            shadows: false,
            connectors: { faces: built.connectors, color: color("link"), opacity: CIRCULATION_LINK_OPACITY },
          });
          if (!result) {
            fail(new Error("Model aksonometri sirkulasi kosong"));
            return;
          }
          if (entry.renders.size >= 4) {
            const oldest = entry.renders.keys().next().value;
            if (oldest) entry.renders.delete(oldest);
          }
          entry.renders.set(sizeKey, result);
          if (!cancelled) setRender(result);
        } catch (error) {
          fail(error);
        }
      }, 0);
    };

    if (entry.data) {
      draw(entry.data);
    } else {
      const buildOnMainThread = () => {
        timer = setTimeout(() => {
          try {
            draw(buildCirculationAxonometric(levels));
          } catch (error) {
            fail(error);
          }
        }, 0);
      };
      try {
        worker = new Worker(new URL("../lib/circulation-axonometric.worker.ts", import.meta.url), { type: "module" });
        worker.onmessage = (event: MessageEvent<CirculationWorkerResponse>) => {
          worker?.terminate();
          worker = undefined;
          if (cancelled) return;
          if (!event.data.ok) {
            fail(new Error(event.data.error));
            return;
          }
          draw(event.data.data);
        };
        worker.onerror = () => {
          worker?.terminate();
          worker = undefined;
          if (!cancelled) buildOnMainThread();
        };
        worker.postMessage(levels);
      } catch {
        buildOnMainThread();
      }
    }
    return () => {
      cancelled = true;
      worker?.terminate();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [levels, sizeKey, slideWidth, slideHeight]);

  const floorCount = useMemo(() => data?.floors.length ?? 0, [data]);
  return <div data-circulation-axonometric-slide="true" className="relative h-full w-full overflow-hidden bg-[var(--circulation-paper)] text-[var(--circulation-ink)]">
    <header className="absolute left-[3%] right-[3%] top-[3%] flex items-baseline justify-between gap-6">
      <h2 className="font-display text-2xl font-extrabold">AKSONOMETRI SIRKULASI</h2>
      <span className="font-sans text-sm">{floorCount} lantai</span>
    </header>
    <div className="absolute inset-x-0 bottom-0 top-[13%]">
      {render ? <>
        <img data-circulation-axonometric-render="true" className="h-full w-full object-contain" src={render.dataUrl} alt="Aksonometri sirkulasi lantai terurai" />
        <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 ${slideWidth} ${slideHeight * 0.87}`} aria-hidden="true">
          {data?.floors.map(f => {
            const corners = render.points.filter(p => p.id.startsWith(`${f.id}|`));
            const left = corners.reduce<(typeof corners)[number] | undefined>((best, p) => !best || p.x < best.x ? p : best, undefined);
            return left ? <text key={f.id} x={left.x - 12} y={left.y - 9} textAnchor="end" fontFamily="Manrope, sans-serif" fontSize="13" fill="var(--circulation-ink)">{f.name}</text> : null;
          })}
        </svg>
      </> : <div className="grid h-full place-items-center font-sans text-lg">{data && !floorCount ? "Belum ada lantai dengan tangga atau lift." : failed ? "Aksonometri sirkulasi tidak dapat ditampilkan di perangkat ini." : "Menyiapkan aksonometri sirkulasi…"}</div>}
    </div>
  </div>;
}

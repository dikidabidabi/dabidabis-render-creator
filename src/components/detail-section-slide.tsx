import { useId, useMemo } from "react";
import { buildDetailSection, detailSectionHatch, detailSectionElevation, formatSectionElevation, type DetailSectionCut, type DetailSectionSketch } from "@/lib/detail-section";
import { sectionWallPlaster, SECTION_WALL_HATCH_STROKE } from "@/lib/section-wall-plaster";

export function DetailSectionSlide({ sketch, cut, ppm, width, height }: { sketch: DetailSectionSketch; cut: DetailSectionCut; ppm: number; width: number; height: number }) {
  const id = useId().replace(/:/g, "");
  const data = useMemo(() => buildDetailSection(sketch, cut, ppm), [sketch, cut, ppm]);
  const plaster = useMemo(() => sectionWallPlaster(data?.groups.find(group => group.kind === "wall")?.polygons ?? []), [data]);
  if (!data) return null;
  const w = width, h = height;
  const scale = Math.min((w - 190) / Math.max(0.1, data.maxS - data.minS), (h - 100) / Math.max(0.1, data.maxH - data.minH));
  const left = 55 + ((w - 190) - (data.maxS - data.minS) * scale) / 2;
  const top = 20 + ((h - 100) - (data.maxH - data.minH) * scale) / 2;
  const span = Math.max(data.maxS - data.minS, data.maxH - data.minH) * scale;
  const font = span * 0.012, dimStroke = span * 0.0001625;
  const x = (s: number) => left + (data.maxS - s) * scale;
  const y = (v: number) => top + (data.maxH - v) * scale;
  const path = (polygons: Array<Array<Array<{ s: number; h: number }>>>) => polygons.map(poly => poly.map(ring => ring.map((p, i) => `${i ? "L" : "M"}${x(p.s)} ${y(p.h)}`).join(" ") + "Z").join(" ")).join(" ");
  const mm = (v: number) => Math.round(v * 1000).toLocaleString("id-ID");
  const verticalDimension = (at: number, bottom: number, top: number, label: string) => <g stroke="var(--detail-dimension-ink)" strokeWidth={dimStroke}>
    <path d={`M${at} ${y(bottom)}V${y(top)} M${at - 4} ${y(bottom) + 4}l8 -8 M${at - 4} ${y(top) + 4}l8 -8`} fill="none" />
    <text x={at - 6} y={(y(bottom) + y(top)) / 2} transform={`rotate(-90 ${at - 6} ${(y(bottom) + y(top)) / 2})`} textAnchor="middle" stroke="none" fontSize={font} fontWeight={600}>{label}</text>
  </g>;
  const gridY = y(data.buildingMinH) + 28;
  const elevationMarker = (s: number, level: number, label: string, direction: "up" | "down", size: number, dx = 0) => {
    const boxW = size * 8.5, boxH = size * 1.6;
    const anchorX = x(s) + dx - boxW / 2 - size, anchorY = y(level);
    const boxX = anchorX + size, boxY = direction === "up" ? anchorY + size * 2.7 : anchorY - size * 4.3;
    const edgeY = direction === "up" ? boxY : boxY + boxH;
    return <g stroke="var(--detail-dimension-ink)" strokeWidth={dimStroke} fill="var(--detail-dimension-ink)">
      <path d={`M${anchorX} ${anchorY}l${-size * 0.65} ${direction === "up" ? size * 0.35 : -size * 0.35}h${size * 1.3}Z`} />
      <path d={`M${anchorX} ${anchorY}V${edgeY}H${boxX}`} fill="none" />
      <rect x={boxX} y={boxY} width={boxW} height={boxH} fill="var(--detail-opening-fill)" />
      <text x={boxX + boxW / 2} y={boxY + boxH / 2} dominantBaseline="central" textAnchor="middle" stroke="none" fontSize={size}>{label}</text>
    </g>;
  };
  // Room name, FFL and AFF share one size: the smallest that fits every room.
  const roomAvailable = (room: { s0: number; s1: number }) => (room.s1 - room.s0) * scale * 0.8;
  const ceilingRoom = (dim: { s: number; base: number }) => data.rooms.find(room => room.base === dim.base && dim.s >= room.s0 && dim.s <= room.s1);
  const labelCandidates = [
    ...data.rooms.flatMap(room => [roomAvailable(room) / Math.max(1, room.name.length * 0.62), roomAvailable(room) / 9]),
    ...data.ceilingDimensions.map(dim => { const room = ceilingRoom(dim); return room ? roomAvailable(room) / 9 : font; }),
  ];
  const labelSize = Math.max(font * 0.3, Math.min(font, ...labelCandidates));
  type Rect = { x0: number; x1: number; y0: number; y1: number };
  const placed: Rect[] = [];
  const hits = (r: Rect) => placed.some(o => r.x0 < o.x1 && r.x1 > o.x0 && r.y0 < o.y1 && r.y1 > o.y0);
  const markerRect = (s: number, level: number, direction: "up" | "down", dx: number): Rect => {
    const boxW = labelSize * 8.5, cx = x(s) + dx, ay = y(level);
    const y0 = direction === "up" ? ay : ay - labelSize * 4.3, y1 = direction === "up" ? ay + labelSize * 4.3 : ay;
    return { x0: cx - boxW / 2 - labelSize * 1.7, x1: cx + boxW / 2, y0, y1 };
  };
  const roomLabels = data.rooms.map(room => {
    const s = (room.s0 + room.s1) / 2;
    const nameW = room.name.length * 0.62 * labelSize, nameY = y(room.base) - labelSize * 5.3;
    let dy = 0;
    for (let i = 0; i < 12; i++) {
      const rects = [{ x0: x(s) - nameW / 2, x1: x(s) + nameW / 2, y0: nameY - labelSize + dy, y1: nameY + labelSize * 0.3 + dy }, markerRect(s, room.base, "down", 0)];
      if (!rects.some(hits) || i === 11) { placed.push(...rects); break; }
      dy -= labelSize * 1.4;
    }
    return { room, s, nameY: nameY + dy };
  });
  const ceilingLabels = data.ceilingDimensions.map(dim => {
    const step = labelSize * 10.5;
    const shifts = [0, step, -step, 2 * step, -2 * step, 3 * step, -3 * step];
    let dx = 0;
    for (const shift of shifts) { const r = markerRect(dim.s, dim.head, "up", shift); if (!hits(r)) { dx = shift; break; } }
    placed.push(markerRect(dim.s, dim.head, "up", dx));
    return { dim, dx };
  });
  // Paint order: other layers, then walls, then slabs and beams.
  const layerRank = (kind: string) => ["slab", "floor", "beam", "concrete"].includes(kind) ? 2 : ["wall", "concept", "parapet", "column"].includes(kind) ? 1 : 0;
  const orderedGroups = [...data.groups].sort((a, b) => layerRank(a.kind) - layerRank(b.kind));
  return <svg data-detail-section="true" aria-label={`Detail potongan ${cut.label ?? ""}`} width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid meet" className="detail-section-drawing">
    <defs>
      <pattern id={`${id}-wall`} width={7} height={7} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M1 0V7 M3 0V7" stroke="var(--detail-opening-ink)" strokeWidth={SECTION_WALL_HATCH_STROKE} /></pattern>
      <pattern id={`${id}-concrete`} width={7} height={7} patternUnits="userSpaceOnUse"><rect width={7} height={7} fill="var(--detail-concrete-fill)" /><g fill="var(--detail-opening-ink)" opacity={0.28}><circle cx={1.6} cy={1.7} r={0.3} /><circle cx={5.2} cy={5.1} r={0.24} /><circle cx={5.5} cy={1.5} r={0.16} /><circle cx={1.8} cy={5.4} r={0.16} /></g></pattern>
      <pattern id={`${id}-finish`} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V5" stroke="var(--detail-opening-ink)" strokeWidth={0.3} /></pattern>
      <pattern id={`${id}-soil`} width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width={8} height={8} fill="#8b5e3c" opacity={0.08} /><path d="M0 0V8 M4 0V8" stroke="#8b5e3c" strokeWidth={0.45} opacity={0.65} /></pattern>
    </defs>
    <rect width={w} height={h} fill="var(--detail-opening-fill)" />
    <path data-section-soil="true" d={path(data.soil)} fillRule="evenodd" fill={`url(#${id}-soil)`} stroke="none" />
    <g data-section-visible-projection="true" stroke="var(--detail-opening-ink)" strokeWidth={span * 0.00035} fill="none">{data.visibleLines.map((line, i) => <line key={i} x1={x(line.a.s)} y1={y(line.a.h)} x2={x(line.b.s)} y2={y(line.b.h)} />)}</g>
    <g data-section-clading-links="true" stroke="var(--detail-opening-ink)" strokeWidth={span * 0.000125} fill="none">{data.cladingLinks.map((line, i) => <line key={i} x1={x(line.a.s)} y1={y(line.a.h)} x2={x(line.b.s)} y2={y(line.b.h)} />)}</g>
    {orderedGroups.map(group => {
      const hatch = detailSectionHatch(group.kind);
      const fill = group.kind === "wall" ? "var(--detail-opening-fill)" : hatch ? `url(#${id}-${hatch})` : group.kind === "cladingFrame" || group.kind === "ceilingFrame" ? "var(--detail-opening-ink)" : "var(--detail-opening-fill)";
      return <g key={group.kind}><path data-section-material={group.kind} d={path(group.polygons)} fill={fill} fillRule="evenodd" stroke="var(--detail-opening-ink)" strokeWidth={span * (hatch ? 0.001 : group.kind === "cladingFrame" ? 0.00025 : 0.0005)} />{group.kind === "wall" && <path data-testid="Garis plesteran dinding" data-section-plaster-mm="15" d={path(plaster)} fill={`url(#${id}-wall)`} fillRule="evenodd" stroke="var(--detail-opening-ink)" strokeWidth={SECTION_WALL_HATCH_STROKE} />}</g>;
    })}
    <g data-section-level-lines="true" stroke="var(--architectural-grid-ink)" strokeWidth={Math.max(span * 0.00028, 0.12)} fill="none">{data.floors.map(floor => <line key={floor.key} x1={x(data.buildingMaxS)} x2={x(data.buildingMinS)} y1={y(floor.base)} y2={y(floor.base)} strokeDasharray="7 4" />)}</g>
    <g stroke="var(--architectural-grid-ink)" fill="var(--detail-opening-fill)" strokeWidth={Math.max(span * 0.00028, 0.12)}>{data.grids.map(hit => <g key={hit.key}>
      <line x1={x(hit.s)} x2={x(hit.s)} y1={y(data.maxH) - 10} y2={gridY + 18} strokeDasharray="7 4" />
      <circle cx={x(hit.s)} cy={gridY + 18} r={font * 0.8} /><text x={x(hit.s)} y={gridY + 18} textAnchor="middle" dominantBaseline="central" fontSize={font} fill="var(--detail-opening-ink)" stroke="none">{hit.label}</text>
    </g>)}</g>
    <g stroke="var(--detail-dimension-ink)" strokeWidth={dimStroke} fill="var(--detail-dimension-ink)">{data.grids.slice(1).map((hit, i) => {
      const prev = data.grids[i]; if (!prev) return null;
      const xa = x(prev.s), xb = x(hit.s);
      return <g key={hit.key}><path d={`M${xa} ${gridY}H${xb} M${xa - 4} ${gridY + 4}l8 -8 M${xb - 4} ${gridY + 4}l8 -8`} fill="none" /><text x={(xa + xb) / 2} y={gridY - 5} stroke="none" fontSize={font} fontWeight={600} textAnchor="middle">{mm(hit.s - prev.s)}</text></g>;
    })}</g>
    {data.floors.map((floor, i) => <g key={floor.key} fill="var(--detail-dimension-ink)">
      <text x={x(data.buildingMinS) + 8} y={y(floor.base) - 5} fontSize={font}>{floor.name}{floor.copies > 1 ? ` (${floor.copy + 1})` : ""}</text><text x={x(data.buildingMinS) + 8} y={y(floor.base) + font} fontSize={font}>FFL {formatSectionElevation(detailSectionElevation(floor.base, data.datum))}</text>
      {data.floors[i + 1] && verticalDimension(x(data.buildingMaxS) - 35, floor.base, data.floors[i + 1]?.base ?? floor.base, mm((data.floors[i + 1]?.base ?? floor.base) - floor.base))}
    </g>)}
    <g data-section-labels="true">
    {roomLabels.map(({ room, s, nameY }) => <g key={room.key} data-section-room={room.name}>
      <text x={x(s)} y={nameY} textAnchor="middle" fontSize={labelSize} fontWeight={600} fill="var(--detail-opening-ink)">{room.name}</text>
      {elevationMarker(s, room.base, `FFL ${formatSectionElevation(room.ffl)}`, "down", labelSize)}
    </g>)}
    {ceilingLabels.map(({ dim, dx }, i) => <g key={i} data-ceiling-dimension="true">{elevationMarker(dim.s, dim.head, `AFF ${formatSectionElevation(detailSectionElevation(dim.head, dim.base))}`, "up", labelSize, dx)}</g>)}
    </g>
    <g data-section-existing-level="true" stroke="#8b5e3c" fill="#8b5e3c" strokeWidth={Math.max(span * 0.00045, 0.2)}>
      {data.soilSurface.map(([s0, s1], i) => <line key={i} x1={x(s0)} x2={x(s1)} y1={y(data.existingLevel)} y2={y(data.existingLevel)} />)}
      <text x={x(data.soilS0) - 4} y={y(data.existingLevel) - font * 0.7} textAnchor="end" stroke="none" fontSize={font} fontWeight={700}>Level eksisting {formatSectionElevation(detailSectionElevation(data.existingLevel, data.datum))}</text>
    </g>
  </svg>;
}
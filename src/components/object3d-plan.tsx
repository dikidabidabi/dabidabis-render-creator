import { useId } from "react";
import type { Clading } from "@/lib/clading";
import { cladingPlanCut } from "@/lib/clading-ops";
import { object3dMaterialToken } from "@/lib/object3d-material";

/** Uses the same 1 m cut plane, paired wall lines and concrete dots as Pick Material. */
export function Object3dPlan({ items, pxPerM, sw }: { items: Clading[]; pxPerM: number; sw: number }) {
  const prefix = useId();
  const period = Math.max(1.8, pxPerM * 0.15);
  const path = (rings: { x: number; y: number }[][]) => rings.map(ring => `M ${ring.map(p => `${p.x} ${p.y}`).join(" L ")} Z`).join(" ");
  return <g data-object3d-plan="true">
    <defs>
      <pattern id={`${prefix}-wall`} patternUnits="userSpaceOnUse" width={period} height={period} patternTransform="rotate(45)">
        <rect width={period} height={period} fill="var(--detail-opening-fill)" />
        <path d={`M ${period * 0.1} 0 V ${period} M ${period * (0.1 + 4 / 15)} 0 V ${period}`} fill="none" stroke="var(--detail-opening-ink)" strokeWidth={0.045} />
      </pattern>
      <pattern id={`${prefix}-concrete`} width={7} height={7} patternUnits="userSpaceOnUse">
        <rect width={7} height={7} fill="var(--detail-concrete-fill)" />
        <circle cx={1.6} cy={1.7} r={0.3} fill="var(--detail-opening-ink)" opacity={0.28} />
        <circle cx={5.2} cy={5.1} r={0.24} fill="var(--detail-opening-ink)" opacity={0.22} />
        <circle cx={5.5} cy={1.5} r={0.16} fill="var(--detail-opening-ink)" opacity={0.18} />
        <circle cx={1.8} cy={5.4} r={0.16} fill="var(--detail-opening-ink)" opacity={0.18} />
      </pattern>
    </defs>
    {items.filter(item => item.entity === "object3d").map(item => {
      const cut = cladingPlanCut([item], pxPerM);
      const material = (item.material ?? "beton").trim().toLowerCase();
      const fill = material === "dinding" ? `url(#${prefix}-wall)` : material === "beton" ? `url(#${prefix}-concrete)` : `var(${object3dMaterialToken(material)})`;
      return <g key={item.id} data-object3d={item.id} data-material={material} stroke="var(--detail-opening-ink)" strokeWidth={sw * 0.00028}>
        {cut.below.length > 0 && <path d={path(cut.below)} fill={`var(${object3dMaterialToken(material)})`} fillOpacity={0.3} />}
        {cut.above.length > 0 && <path d={path(cut.above)} fill="none" strokeDasharray={`${sw * 0.003} ${sw * 0.002}`} />}
        {cut.skin.length > 0 && <path d={path(cut.skin)} fill={fill} fillRule="nonzero" />}
      </g>;
    })}
  </g>;
}
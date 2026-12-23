import { useEffect, useId, useRef, useState } from 'react';
import { Button } from './ui/button';
import { luxValue, type LightingPlan, type RoomLighting } from '@/lib/lighting-simulation';

export function LuxMap({rooms, plan, name, mode, target}:{rooms:RoomLighting[];plan:LightingPlan;name:string;mode:string;target:number}) {
  const ref = useRef<SVGSVGElement>(null);
  const clipId = useId().replace(/:/g,'');
  const [view,setView] = useState({x:0,y:0,z:1});
  const pointers = useRef(new Map<number,{x:number;y:number}>());
  const allPoints = [...rooms.flatMap(r=>r.polygon),...plan.outlines.flat(),...plan.columns.flat(),...plan.walls.flat(),...plan.windows.flatMap(w=>w.footprint),...plan.doors.flatMap(d=>d.footprint)];
  const xs=allPoints.map(p=>p.x),ys=allPoints.map(p=>p.y);
  const x0=(xs.length?Math.min(...xs):0)-0.5,y0=(ys.length?Math.min(...ys):0)-0.5;
  const width=(xs.length?Math.max(...xs):1)-x0+0.5,height=(ys.length?Math.max(...ys):1)-y0+0.5;
  const fit = Math.min(800/width,450/height);
  const tx=(800-width*fit)/2-x0*fit,ty=(450-height*fit)/2-y0*fit;
  const zoom=(factor:number,px:number,py:number)=>setView(v=>{const z=Math.max(0.5,Math.min(8,v.z*factor)),k=z/v.z;return {z,x:px-(px-v.x)*k,y:py-(py-v.y)*k};});
  // Map pointer coordinates through the actual SVG viewport, including letterboxing.
  const local=(x:number,y:number)=>{const el=ref.current!;const matrix=el.getScreenCTM();if(!matrix)return {x:400,y:225};const p=el.createSVGPoint();p.x=x;p.y=y;return p.matrixTransform(matrix.inverse());};
  useEffect(()=>{const el=ref.current;if(!el)return;const wheel=(e:WheelEvent)=>{e.preventDefault();const p=local(e.clientX,e.clientY);const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?100:1);zoom(Math.exp(-delta*0.0015),p.x,p.y);};el.addEventListener('wheel',wheel,{passive:false});return ()=>el.removeEventListener('wheel',wheel);},[]);
  const color=(lux:number)=>`hsl(${240-Math.min(1,lux/Math.max(1,target*2))*240} 75% 50%)`;
  const polygonPoints=(polygon:{x:number;y:number}[])=>polygon.map(p=>`${p.x},${p.y}`).join(' ');
  return <><div className="mb-2 flex flex-wrap gap-2"><Button variant="outline" size="sm" aria-label="Perbesar peta lux" onClick={()=>zoom(1.2,400,225)}>+</Button><Button variant="outline" size="sm" aria-label="Perkecil peta lux" onClick={()=>zoom(1/1.2,400,225)}>−</Button><Button variant="outline" size="sm" onClick={()=>setView({x:0,y:0,z:1})}>Atur ulang peta</Button><span className="self-center text-xs text-muted-foreground">Tarik untuk geser · gulir/cubit untuk zoom</span></div>
  <svg ref={ref} role="img" aria-label={`Peta lux seluruh lantai ${name}`} viewBox="0 0 800 450" className="w-full rounded-lg bg-background" style={{touchAction:'none'}} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);pointers.current.set(e.pointerId,local(e.clientX,e.clientY));}} onPointerMove={e=>{const old=pointers.current.get(e.pointerId);if(!old)return;const p=local(e.clientX,e.clientY);const other=[...pointers.current.entries()].find(([id])=>id!==e.pointerId)?.[1];if(other){const a=Math.hypot(old.x-other.x,old.y-other.y),b=Math.hypot(p.x-other.x,p.y-other.y);if(a>1)zoom(b/a,(other.x+p.x)/2,(other.y+p.y)/2);}else setView(v=>({...v,x:v.x+p.x-old.x,y:v.y+p.y-old.y}));pointers.current.set(e.pointerId,p);}} onPointerUp={e=>pointers.current.delete(e.pointerId)} onPointerCancel={e=>pointers.current.delete(e.pointerId)} onLostPointerCapture={e=>pointers.current.delete(e.pointerId)}>
    <defs>{rooms.map((room,i)=><clipPath key={room.id} id={`${clipId}-${i}`}><polygon points={polygonPoints(room.polygon)}/></clipPath>)}
      <mask id={`${clipId}-walls`} maskUnits="userSpaceOnUse" x={x0} y={y0} width={width} height={height}>
        <rect x={x0} y={y0} width={width} height={height} fill="white"/>
        {[...plan.windows,...plan.doors].map((o,i)=><polygon key={i} points={polygonPoints(o.footprint)} fill="black"/>)}
      </mask>
    </defs>
    <g data-testid="Tampilan peta lux" transform={`translate(${view.x} ${view.y}) scale(${view.z})`}><g transform={`translate(${tx} ${ty}) scale(${fit})`}>
      {plan.outlines.map((ring,i)=><polygon key={`base-${i}`} points={polygonPoints(ring)} fill="var(--muted)"/>)}
      {rooms.map((room,i)=><g key={room.id} data-testid={`Peta ruang ${room.id}`}><g clipPath={`url(#${clipId}-${i})`}>{room.points.map((p,j)=><rect key={j} shapeRendering="crispEdges" x={p.x-room.step/2} y={p.y-room.step/2} width={room.step} height={room.step} fill={color(luxValue(p,mode))}><title>{room.name} · {luxValue(p,mode).toFixed(0)} lux · ({p.x.toFixed(2)}, {p.y.toFixed(2)}) m</title></rect>)}</g></g>)}
      {plan.outlines.map((ring,i)=><polygon key={`outline-${i}`} points={polygonPoints(ring)} fill="none" stroke="var(--foreground)" strokeWidth={1.5/fit}/>)}
      <g data-testid="Dinding peta lux" mask={`url(#${clipId}-walls)`}>{plan.walls.map((ring,i)=><polygon key={i} points={polygonPoints(ring)} fill="var(--foreground)"><title>Dinding · ketebalan sesuai material sketsa</title></polygon>)}</g>
      {plan.columns.map((ring,i)=><polygon key={`column-${i}`} points={polygonPoints(ring)} fill="var(--foreground)"/>)}
      {plan.doors.map((d,i)=><g key={`door-${i}`}><polygon points={polygonPoints(d.footprint)} fill="var(--background)"/><line x1={d.a.x} y1={d.a.y} x2={d.b.x} y2={d.b.y} stroke="var(--foreground)" strokeWidth={1/fit} strokeDasharray={`${3/fit} ${3/fit}`}><title>Pintu</title></line></g>)}
      {plan.windows.map((w,i)=><g key={`window-${i}`} data-testid="Jendela peta lux"><polygon points={polygonPoints(w.footprint)} fill="var(--background)" stroke="var(--ember)" strokeWidth={1.2/fit}><title>Jendela · kaca dan kusen</title></polygon><line x1={w.a.x} y1={w.a.y} x2={w.b.x} y2={w.b.y} stroke="var(--ember)" strokeWidth={1/fit}/>{w.frames.map((ring,j)=><polygon key={j} points={polygonPoints(ring)} fill="var(--ember)" stroke="var(--ember)" strokeWidth={0.6/fit}/>)}</g>)}
      {rooms.map(room=>{const xs=room.polygon.map(v=>v.x),ys=room.polygon.map(v=>v.y);const cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;const label=room.points.reduce<{x:number;y:number}|undefined>((best,p)=>{return !best || (p.x-cx)**2+(p.y-cy)**2<(best.x-cx)**2+(best.y-cy)**2?p:best;},undefined);return <g key={`marks-${room.id}`}>
        {mode!=='daylight' && room.fixtures.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={4/fit} fill="var(--background)" stroke="var(--foreground)" strokeWidth={1.5/fit}><title>{room.name} · Lampu ideal {i+1}</title></circle>)}
        {label && <text x={label.x} y={label.y} textAnchor="middle" dominantBaseline="central" fontSize={11/fit} fill="var(--foreground)" stroke="var(--background)" strokeWidth={3/fit} paintOrder="stroke" className="pointer-events-none">{room.name}</text>}
      </g>;})}
    </g></g>
  </svg>
  <div className="mt-3 flex items-center gap-3 text-xs text-muted-foreground"><span>0 lux</span><div className="h-2 flex-1 rounded-full" style={{background:'linear-gradient(to right, hsl(240 75% 50%), hsl(180 75% 50%), hsl(120 75% 50%), hsl(60 75% 50%), hsl(0 75% 50%))'}}/><span>≥ {target*2} lux</span></div></>;
}

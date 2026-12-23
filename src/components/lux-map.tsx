import { useEffect, useRef, useState } from 'react';
import { Button } from './ui/button';
import { luxValue, type RoomLighting } from '@/lib/lighting-simulation';

export function LuxMap({room, mode, target}:{room:RoomLighting;mode:string;target:number}) {
  const ref = useRef<SVGSVGElement>(null);
  const [view,setView] = useState({x:0,y:0,z:1});
  const pointers = useRef(new Map<number,{x:number;y:number}>());
  const xs=room.polygon.map(p=>p.x),ys=room.polygon.map(p=>p.y);
  const x0=Math.min(...xs)-room.step,y0=Math.min(...ys)-room.step;
  const width=Math.max(...xs)-x0+room.step,height=Math.max(...ys)-y0+room.step;
  const fit = Math.min(800/width,450/height);
  const tx=(800-width*fit)/2-x0*fit,ty=(450-height*fit)/2-y0*fit;
  const zoom=(factor:number,px:number,py:number)=>setView(v=>{const z=Math.max(0.5,Math.min(8,v.z*factor)),k=z/v.z;return {z,x:px-(px-v.x)*k,y:py-(py-v.y)*k};});
  useEffect(()=>{const el=ref.current;if(!el)return;const wheel=(e:WheelEvent)=>{e.preventDefault();const r=el.getBoundingClientRect();const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?100:1);zoom(Math.exp(-delta*0.0015),(e.clientX-r.left)*800/r.width,(e.clientY-r.top)*450/r.height);};el.addEventListener('wheel',wheel,{passive:false});return ()=>el.removeEventListener('wheel',wheel);},[]);
  const local=(x:number,y:number)=>{const r=ref.current!.getBoundingClientRect();return {x:(x-r.left)*800/r.width,y:(y-r.top)*450/r.height};};
  const color=(lux:number)=>`hsl(${240-Math.min(1,lux/Math.max(1,target*2))*240} 75% 50%)`;
  return <><div className="mb-2 flex gap-2"><Button variant="outline" size="sm" aria-label="Perbesar peta lux" onClick={()=>zoom(1.2,400,225)}>+</Button><Button variant="outline" size="sm" aria-label="Perkecil peta lux" onClick={()=>zoom(1/1.2,400,225)}>−</Button><Button variant="outline" size="sm" onClick={()=>setView({x:0,y:0,z:1})}>Atur ulang peta</Button><span className="self-center text-xs text-muted-foreground">Tarik untuk geser · gulir/cubit untuk zoom</span></div>
  <svg ref={ref} role="img" aria-label={`Peta lux ${room.name}`} viewBox="0 0 800 450" className="w-full rounded-lg bg-background" style={{touchAction:'none'}} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);pointers.current.set(e.pointerId,local(e.clientX,e.clientY));}} onPointerMove={e=>{const old=pointers.current.get(e.pointerId);if(!old)return;const p=local(e.clientX,e.clientY);const other=[...pointers.current.entries()].find(([id])=>id!==e.pointerId)?.[1];if(other){const a=Math.hypot(old.x-other.x,old.y-other.y),b=Math.hypot(p.x-other.x,p.y-other.y);if(a>1)zoom(b/a,(other.x+p.x)/2,(other.y+p.y)/2);}else setView(v=>({...v,x:v.x+p.x-old.x,y:v.y+p.y-old.y}));pointers.current.set(e.pointerId,p);}} onPointerUp={e=>pointers.current.delete(e.pointerId)} onPointerCancel={e=>pointers.current.delete(e.pointerId)}>
  <defs><clipPath id={`lux-${room.id}`}><polygon points={room.polygon.map(p=>`${p.x},${p.y}`).join(' ')}/></clipPath></defs><g transform={`translate(${view.x} ${view.y}) scale(${view.z})`}><g transform={`translate(${tx} ${ty}) scale(${fit})`}><polygon points={room.polygon.map(p=>`${p.x},${p.y}`).join(' ')} fill="var(--muted)"/><g clipPath={`url(#lux-${room.id})`}>{room.points.map((p,i)=><rect key={i} x={p.x-room.step/2} y={p.y-room.step/2} width={room.step} height={room.step} fill={color(luxValue(p,mode))}><title>{luxValue(p,mode).toFixed(0)} lux · ({p.x.toFixed(2)}, {p.y.toFixed(2)}) m</title></rect>)}</g><polygon points={room.polygon.map(p=>`${p.x},${p.y}`).join(' ')} fill="none" stroke="var(--foreground)" strokeWidth={1.5/fit}/>{mode!=='daylight' && room.fixtures.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={5/fit} fill="var(--background)" stroke="var(--foreground)" strokeWidth={1.5/fit}><title>Lampu ideal {i+1}</title></circle>)}</g></g></svg>
  <div className="mt-3 flex items-center gap-3 text-xs text-muted-foreground"><span>0 lux</span><div className="h-2 flex-1 rounded-full" style={{background:'linear-gradient(to right, hsl(240 75% 50%), hsl(180 75% 50%), hsl(120 75% 50%), hsl(60 75% 50%), hsl(0 75% 50%))'}}/><span>≥ {target*2} lux</span></div></>;
}

import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import { Sun, Lightbulb, Layers, FlaskConical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SKETCH_STORAGE_KEY } from '@/lib/sketch-store';
import { DEFAULT_LIGHTING, simulateLighting, lightingFloorPlan, luxSummary, type SimulationSketch, type LightingSettings } from '@/lib/lighting-simulation';
import { LuxMap } from '@/components/lux-map';

export const Route = createFileRoute('/simulasi')({
  validateSearch: z.object({ sketch: z.string().optional(), level: z.string().optional(), room: z.string().optional(), mode: z.string().optional() }),
  head: () => ({ meta: [ { title: "Simulasi — Dabidabi's" }, { name: 'description', content: 'Estimasi pencahayaan alami, buatan, dan gabungan untuk level Detail 3D sketsa.' }, { property:'og:title', content: "Simulasi — Dabidabi's" }, { property: 'og:description', content: 'Periksa peta lux seluruh lantai sesuai denah dan ringkasan tiap ruang pada sketsa Anda.' }, { property:'og:type', content:'website' }, { name:'twitter:card',content:'summary' } ] }),
  component: SimulationPage,
});
const modes = [{id:'daylight',label:'Daylighting',icon:Sun},{id:'artificial',label:'Artificial lighting',icon:Lightbulb},{id:'combined',label:'Gabungan',icon:Layers}];
const fields: {key:keyof LightingSettings;label:string;min:number;max:number;step:number}[] = [
  {key:'skyLux',label:'Iluminansi luar difus (lux)',min:0,max:100000,step:100},
  {key:'transmission',label:'Transmisi kaca (0–1)',min:0,max:1,step:0.05},
  {key:'workplane',label:'Tinggi bidang ukur (m)',min:0,max:10,step:0.1},
  {key:'flux',label:'Fluks tiap lampu (lumen)',min:0,max:100000,step:100},
  {key:'count',label:'Jumlah lampu per ruang',min:0,max:64,step:1},
  {key:'mounting',label:'Tinggi pemasangan lampu (m)',min:0.1,max:20,step:0.1},
  {key:'maintenance',label:'Faktor pemeliharaan (0–1)',min:0,max:1,step:0.05},
  {key:'target',label:'Target pemeriksaan (lux)',min:1,max:10000,step:10},
];
function SimulationPage() {
  const search = Route.useSearch(); const navigate = Route.useNavigate();
  const [sketches,setSketches] = useState<SimulationSketch[]>([]); const [ready,setReady] = useState(false);
  const [settings,setSettings] = useState<LightingSettings>(DEFAULT_LIGHTING);
  useEffect(()=>{
    const load = () => { try { const raw = JSON.parse(localStorage.getItem(SKETCH_STORAGE_KEY) || '{}'); setSketches(Array.isArray(raw.sketches) ? raw.sketches : []); } catch { setSketches([]); } setReady(true); };
    load(); const handler = (e:StorageEvent) => { if(e.key === SKETCH_STORAGE_KEY) load(); }; window.addEventListener('storage',handler); return ()=>window.removeEventListener('storage',handler);
  },[]);
  const sketch = search.sketch ? sketches.find(s=>s.id===search.sketch) : sketches[0];
  const levels = sketch?.levels.filter(l=>l.detail3d) ?? [];
  const level = search.level ? levels.find(l=>l.id===search.level) : levels[0];
  const mode = modes.some(m=>m.id===search.mode) ? search.mode! : 'combined';
  const results = useMemo(()=>sketch && level ? simulateLighting(sketch,level.id,settings) : [],[sketch,level,settings]);
  const plan = useMemo(()=>sketch && level ? lightingFloorPlan(sketch,level.id) : undefined,[sketch,level]);
  const floorPoints = useMemo(()=>results.flatMap(r=>r.points),[results]);
  const summary = luxSummary(floorPoints,mode,settings.target);
  return <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
    <header className="mb-7"><p className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-ember"><FlaskConical size={16}/> Analisis pencahayaan</p><h1 className="mt-2 font-display text-3xl font-bold">Simulasi</h1><p className="mt-2 text-sm text-muted-foreground">Dari sketsa ke peta lux: pencahayaan alami, buatan, dan gabungan.</p></header>
    {!ready ? <p role="status">Memuat sketsa…</p> : !sketches.length ? <section className="rounded-xl border border-border p-8"><h2 className="font-display text-xl">Belum ada sketsa</h2><p className="my-3 text-muted-foreground">Buat sketsa dan aktifkan Detail 3D pada level yang ingin diperiksa.</p><Button asChild><Link to="/sketch">Buka Sketsa</Link></Button></section> : <>
    <div className="mb-6 grid gap-4 sm:grid-cols-2"><div><Label>Judul sketsa</Label><Select value={sketch?.id ?? ''} onValueChange={id=>navigate({to:'.',search:{sketch:id,mode}})}><SelectTrigger aria-label="Judul sketsa" className="mt-2"><SelectValue placeholder="Pilih sketsa"/></SelectTrigger><SelectContent>{sketches.map(s=><SelectItem key={s.id} value={s.id}>{s.title}</SelectItem>)}</SelectContent></Select></div><div><Label>Level Detail 3D</Label><Select value={level?.id ?? ''} onValueChange={id=>navigate({to:'.',search:{sketch:sketch?.id,level:id,mode}})} disabled={!levels.length}><SelectTrigger aria-label="Level Detail 3D" className="mt-2"><SelectValue placeholder="Tidak ada level aktif"/></SelectTrigger><SelectContent>{levels.map(l=><SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}</SelectContent></Select></div></div>
    {!sketch ? <p>Sketsa tidak ditemukan. Pilih judul sketsa lain.</p> : !level ? <section className="rounded-xl border border-border p-6"><h2 className="font-semibold">Aktifkan Detail 3D di Sketsa</h2><p className="mt-2 text-sm text-muted-foreground">Hanya level tercentang Detail 3D pada {sketch.title} yang dapat disimulasikan. Level yang tidak aktif tidak disertakan.</p><Button asChild variant="outline" className="mt-4"><Link to="/sketch">Buka Sketsa</Link></Button></section> : <>
    <div className="mb-5 flex flex-wrap gap-2">{modes.map(m=><Button key={m.id} asChild variant={mode===m.id?'default':'outline'}><Link to="/simulasi" search={{...search,mode:m.id}}><m.icon size={16}/>{m.label}</Link></Button>)}</div>
    <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]"><aside className="rounded-xl border border-border bg-surface/40 p-5"><h2 className="mb-1 font-display font-semibold">Parameter estimasi</h2><p className="mb-5 text-xs text-muted-foreground">Bawaan ilustratif, bukan spesifikasi proyek. Perubahan dihitung langsung; parameter belum disimpan.</p><div className="space-y-4">{fields.filter(f=> mode==='combined' || (mode==='daylight' ? !['flux','count','mounting','maintenance'].includes(f.key) : !['skyLux','transmission'].includes(f.key))).map(f=><div key={f.key}><Label htmlFor={`sim-${f.key}`} className="text-xs">{f.label}</Label><Input className="mt-1" id={`sim-${f.key}`} type="number" min={f.min} max={f.max} step={f.step} value={settings[f.key]} onChange={e=>{const value=e.target.valueAsNumber;if(Number.isFinite(value))setSettings(prev=>({...prev,[f.key]:Math.max(f.min,Math.min(f.max,f.key==='count'?Math.round(value):value))}));}}/></div>)}</div></aside>
    <section className="min-w-0 space-y-4"><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[{label:'Lux rata-rata',value:summary.average.toFixed(0)},{label:'Lux minimum',value:summary.min.toFixed(0)},{label:'Keseragaman U₀',value:summary.uniformity.toFixed(2)},{label:'Titik ≥ target',value:`${summary.coverage.toFixed(0)}%`}].map(s=><div key={s.label} className="rounded-xl border border-border bg-surface/40 p-4"><p className="text-xs text-muted-foreground">{s.label}</p><p className="mt-2 font-display text-2xl font-semibold" data-testid={s.label}>{s.value}</p></div>)}</div>
    <div className="rounded-xl border border-border bg-surface/40 p-4"><div className="mb-4"><h2 className="font-display text-lg font-semibold">Peta lux seluruh lantai · {level.name}</h2><p className="mt-1 text-xs text-muted-foreground">Peta rapat mengikuti denah sketsa, dengan ketebalan dinding dan kusen jendela. Ringkasan di atas mencakup seluruh titik ukur lantai.</p></div>{plan && plan.outlines.length ? <><LuxMap key={`${sketch.id}-${level.id}`} rooms={results} plan={plan} name={level.name} mode={mode} target={settings.target}/><p className="mt-3 text-xs text-muted-foreground">{results.length} ruang · {floorPoints.length} titik ukur · {results.reduce((n,r)=>n+r.windows,0)} bukaan luar · {mode==='daylight'?0:results.reduce((n,r)=>n+r.fixtures.length,0)} lampu ideal · maksimum {summary.max.toFixed(0)} lux</p><p className="mt-1 text-xs text-muted-foreground">Kusen jingga: jendela · bidang tebal: dinding sesuai material · garis putus-putus: pintu · lingkaran: lampu ideal. Area tanpa titik ukur tidak diberi warna lux.</p>{!floorPoints.length && <p className="mt-2 text-sm">Belum ada titik ukur pada denah ini; ruang terlalu kecil atau tidak termasuk ruang simulasi.</p>}{mode!=='artificial' && results.length>0 && results.every(r=>!r.windows) && <p className="mt-2 text-sm">Tidak ada jendela luar yang terhubung ke ruang pada lantai ini; estimasi daylighting 0 lux.</p>}{mode!=='daylight' && results.some(r=>settings.mounting<=settings.workplane || r.ceiling<=settings.workplane) && <p role="alert" className="mt-2 text-sm">Lampu harus berada di atas bidang ukur dan tidak melampaui plafon. Ruang yang tidak memenuhi kondisi ini memiliki kontribusi lampu 0 lux.</p>}</> : <p className="py-12 text-center text-muted-foreground">Belum ada denah pada level ini.</p>}</div>
    <div className="overflow-x-auto rounded-xl border border-border"><table className="w-full text-left text-sm"><caption className="p-4 text-left font-semibold">Ringkasan ruang · {level.name}</caption><thead className="bg-muted/30 text-xs text-muted-foreground"><tr>{['Ruang','Rata-rata (lux)','Min / Maks (lux)','U₀','≥ target'].map(h=><th className="p-3" key={h}>{h}</th>)}</tr></thead><tbody>{results.map(r=>{const s=luxSummary(r.points,mode,settings.target);return <tr className="border-t border-border" key={r.id}><td className="p-3">{r.name}</td><td className="p-3">{s.average.toFixed(0)}</td><td className="p-3">{s.min.toFixed(0)} / {s.max.toFixed(0)}</td><td className="p-3">{s.uniformity.toFixed(2)}</td><td className="p-3">{s.coverage.toFixed(0)}%</td></tr>;})}</tbody></table></div></section></div>
    <section className="mt-6 rounded-xl border border-border bg-muted/20 p-5 text-sm text-muted-foreground"><h2 className="mb-2 font-semibold text-foreground">Batas penggunaan · estimasi awal, bukan validasi DIALux</h2><p>Daylighting memakai langit difus seragam, transmisi kaca dan integrasi bukaan luar. Lampu ideal memancarkan ke bawah secara Lambertian, dibagi otomatis pada titik dalam ruang; tinggi dibatasi plafon. Gabungan menjumlahkan lux kedua sumber pada titik yang sama.</p><p className="mt-2">Belum menghitung matahari langsung, lokasi/waktu/cuaca, pantulan material, furnitur, bayangan bangunan sekitar, atau fotometri IES/LDT. Bukaan antar-ruang bukan sumber cahaya luar. Target adalah angka pemeriksaan Anda, bukan penilaian kepatuhan standar. Level tipikal memakai satu denah per level, bukan analisis bayangan tiap salinan.</p></section>
    </> }</>}
  </main>;
}

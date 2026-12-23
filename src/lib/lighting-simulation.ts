import { detail3dInputForSketch } from './level-detail-3d';
import { pointInPolygon } from './floors';
import { windowVerticalRange, windowPlanGeometry, windowFramePolygons } from './windows';
import { computeStraightSegments, edgeMaterialForSegment } from './edge-segments';
import { WALL_THICK_MM, materialForEdgeSegment, wallBandPolygon, windowWallCandidates } from './wall-materials';
import { curveWallBand, sampleCurveLine } from './curve-wall';

export type SimulationSketch = Omit<Parameters<typeof detail3dInputForSketch>[0], 'levels'> & {
  id: string; title: string; scale: string;
  levels: Array<{ id: string; name: string; mdpl: number; detail3d?: boolean; typicalCount?: number; typicalHeight?: number }>;
};
export type LightingSettings = { skyLux: number; transmission: number; workplane: number; flux: number; count: number; mounting: number; maintenance: number; target: number };
export const DEFAULT_LIGHTING: LightingSettings = { skyLux: 10000, transmission: 0.7, workplane: 0.8, flux: 3000, count: 4, mounting: 2.8, maintenance: 0.8, target: 300 };
export type LuxPoint = { x: number; y: number; daylight: number; artificial: number };
export type RoomLighting = { id: string; name: string; polygon: { x: number; y: number }[]; points: LuxPoint[]; fixtures: { x: number; y: number }[]; windows: number; step: number; ceiling: number };
export type LightingPlan = {
  outlines: { x: number; y: number }[][];
  columns: { x: number; y: number }[][];
  walls: { x: number; y: number }[][];
  windows: { a: { x: number; y: number }; b: { x: number; y: number }; footprint: { x: number; y: number }[]; frames: { x: number; y: number }[][] }[];
  doors: { a: { x: number; y: number }; b: { x: number; y: number }; footprint: { x: number; y: number }[] }[];
};
/** Keep the sketch's world coordinates and orientation; never center rooms individually. */
export function lightingFloorPlan(sketch: SimulationSketch, levelId: string): LightingPlan {
  if (!sketch.levels.some(l => l.id === levelId && l.detail3d)) return { outlines: [], columns: [], walls: [], windows: [], doors: [] };
  const input = detail3dInputForSketch(sketch, levelId, simulationScale(sketch.scale));
  const point = (p: { x: number; y: number }) => ({ x: p.x / input.pxPerMeter, y: p.y / input.pxPerMeter });
  const segment = (s: { a: { x: number; y: number }; b: { x: number; y: number } }) => ({ a: point(s.a), b: point(s.b) });
  const lines = input.lines ?? [], attrs = input.edgeAttrs ?? {};
  const levelLines = lines.filter(l => l.levelId === levelId);
  const candidates = windowWallCandidates(levelLines, attrs);
  const walls = computeStraightSegments(lines).flatMap(s => {
    if (s.levelId !== levelId || (lines[s.sourceLineIndex]?.kind ?? 'straight') !== 'straight') return [];
    const material = materialForEdgeSegment(s, lines, attrs);
    if (!material) return [];
    const half = WALL_THICK_MM[material] / 2000 * input.pxPerMeter;
    return [wallBandPolygon(s, half, half).map(point)];
  });
  for (const line of levelLines) {
    if ((line.kind ?? 'straight') === 'straight') continue;
    const material = edgeMaterialForSegment(attrs, line);
    if (material) walls.push(curveWallBand(sampleCurveLine(line), WALL_THICK_MM[material] / 2000 * input.pxPerMeter).map(point));
  }
  const footprint = (s: Parameters<typeof windowPlanGeometry>[0]) => (windowPlanGeometry(s, input.pxPerMeter, candidates)?.footprint ?? []).map(point);
  return {
    outlines: [...input.rooms.filter(r => r.points.length >= 3 && !r.name.trim().toLowerCase().startsWith('lahan')).map(r => r.points.map(point)), ...(input.slabs ?? []).flatMap(s => [s.outer.map(point), ...(s.holes ?? []).map(r => r.map(point))])],
    columns: (input.columns ?? []).map(r => r.map(point)),
    walls,
    windows: input.windows.map(w => ({...segment(w), footprint: footprint(w), frames: windowFramePolygons(w, input.pxPerMeter, candidates).map(r => r.map(point))})),
    doors: input.doors.map(d => ({...segment(d), footprint: footprint(d)})),
  };
}
export function simulationScale(scale: string) { const denominator = Number(scale.split(':')[1]); return Number.isFinite(denominator) && denominator > 0 ? 8000 / denominator : 80; }
export function luxValue(p: LuxPoint, mode: string) { return mode === 'daylight' ? p.daylight : mode === 'artificial' ? p.artificial : p.daylight + p.artificial; }
export function luxSummary(points: LuxPoint[], mode: string, target: number) {
  const values = points.map(p => luxValue(p, mode));
  const average = values.reduce((a,b) => a+b, 0) / (values.length || 1);
  const min = values.length ? values.reduce((a,b) => Math.min(a,b), Infinity) : 0;
  return { average, min, max: values.length ? values.reduce((a,b) => Math.max(a,b), -Infinity) : 0, uniformity: average ? min / average : 0, coverage: values.length ? values.filter(v => v >= target).length / values.length * 100 : 0 };
}
function visible(a: { x: number; y: number }, b: { x: number; y: number }, polygon: { x: number; y: number }[]) {
  return Array.from({length: 12}, (_,i) => (i+0.5)/12).every(t => pointInPolygon({ x: a.x+(b.x-a.x)*t, y: a.y+(b.y-a.y)*t }, polygon));
}
export function simulateLighting(sketch: SimulationSketch, levelId: string, settings: LightingSettings): RoomLighting[] {
  if (!sketch.levels.some(l => l.id === levelId && l.detail3d)) return [];
  const input = detail3dInputForSketch(sketch, levelId, simulationScale(sketch.scale));
  const ppm = input.pxPerMeter;
  const rooms = input.rooms.filter(r => r.points.length >= 3 && !r.name.trim().toLowerCase().startsWith('lahan') && r.name.trim().toLowerCase() !== 'void');
  const sky = Math.max(0, settings.skyLux), transmission = Math.max(0, Math.min(1, settings.transmission));
  return rooms.map((room, index) => {
    const polygon = room.points.map(p => ({x:p.x/ppm, y:p.y/ppm}));
    const xs = polygon.map(p=>p.x), ys = polygon.map(p=>p.y);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), width = Math.max(...xs)-x0, height = Math.max(...ys)-y0;
    // Finer measurement cells, bounded to 80 × 80 per room for large plans.
    const step = Math.max(0.125, Math.max(width,height)/80);
    const samples: {x:number;y:number}[] = [];
    for (let y=y0+step/2; y<y0+height; y+=step) for(let x=x0+step/2; x<x0+width; x+=step) if(pointInPolygon({x,y},polygon)) samples.push({x,y});
    const ceiling = room.ceilingHeightM ?? input.wallHeight;
    const workplane = Math.max(0, settings.workplane);
    const mounting = Math.min(ceiling, Math.max(0, settings.mounting));
    const h = mounting - workplane;
    const count = Math.min(64, Math.max(0, Math.round(settings.count)));
    const columns = Math.max(1, Math.ceil(Math.sqrt(count * width / Math.max(height, 0.01))));
    const rows = Math.max(1, Math.ceil(count / columns));
    const used = new Set<number>();
    const fixtures = samples.length && h > 0 ? Array.from({length:Math.min(count,samples.length)},(_,i)=> {
      const row = Math.floor(i / columns), inRow = Math.min(columns,count-row*columns);
      const goal = {x:x0+width*((i%columns)+0.5)/inRow,y:y0+height*(row+0.5)/rows};
      let best = -1, distance = Infinity;
      samples.forEach((p,j)=>{const d=(p.x-goal.x)**2+(p.y-goal.y)**2;if(!used.has(j)&&d<distance){distance=d;best=j;}});
      used.add(best); return {...samples[best]!};
    }) : [];
    const apertures = input.windows.flatMap(w => {
      const a = {x:w.a.x/ppm,y:w.a.y/ppm}, b = {x:w.b.x/ppm,y:w.b.y/ppm};
      const length = Math.hypot(b.x-a.x,b.y-a.y);
      if (length < 0.01) return [];
      const mid = {x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      const nx = -(b.y-a.y)/length, ny = (b.x-a.x)/length;
      const sides = [1,-1].map(sign => ({x:mid.x+nx*0.2*sign,y:mid.y+ny*0.2*sign}));
      const adjoining = rooms.filter(r => sides.some(p=>pointInPolygon({x:p.x*ppm,y:p.y*ppm},r.points)));
      // Internal glazing is not an outdoor daylight source.
      if(adjoining.length !== 1 || adjoining[0] !== room) return [];
      const sign = sides.findIndex(p=>pointInPolygon(p,polygon)) === 0 ? 1 : -1;
      const range = windowVerticalRange(w.heightType, input.wallHeight, 2.4, room.ceilingHeightM ?? 2.8);
      return [{a,b,nx:nx*sign,ny:ny*sign,length,range}];
    });
    const points = samples.map(p => {
      let daylight = 0;
      for(const aperture of apertures) for(let u=0;u<4;u++) for(let v=0;v<4;v++) {
        const q = {x:aperture.a.x+(aperture.b.x-aperture.a.x)*(u+0.5)/4,y:aperture.a.y+(aperture.b.y-aperture.a.y)*(u+0.5)/4};
        const z = aperture.range.sill+(aperture.range.head-aperture.range.sill)*(v+0.5)/4;
        const dz = z-workplane, dx=p.x-q.x, dy=p.y-q.y, d2=dx*dx+dy*dy+dz*dz;
        const inward = dx*aperture.nx+dy*aperture.ny;
        if(dz <= 0 || inward <= 0 || d2 < 0.001 || !visible(p,q,polygon)) continue;
        daylight += sky / Math.PI * transmission * aperture.length * (aperture.range.head-aperture.range.sill)/16 * inward*dz/(d2*d2);
      }
      const artificial = fixtures.reduce((sum,f)=> {
        if(!visible(p,f,polygon)) return sum;
        const d2=(p.x-f.x)**2+(p.y-f.y)**2+h*h;
        return sum+Math.max(0,settings.flux)/Math.PI*Math.max(0,Math.min(1,settings.maintenance))*h*h/(d2*d2);
      },0);
      return {...p, daylight, artificial};
    });
    return {id:room.id ?? `room-${index}`,name:room.name,polygon,points,fixtures,windows:apertures.length,step,ceiling};
  });
}

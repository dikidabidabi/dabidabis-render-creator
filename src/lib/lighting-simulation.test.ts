import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LIGHTING, simulateLighting, luxSummary, luxValue, simulationScale, lightingFloorPlan, type SimulationSketch } from './lighting-simulation';
import { edgeMaterialKey } from './edge-segments';
const sketch: SimulationSketch = {
 id:'test',title:'Test',scale:'1:100',levels:[{id:'level',name:'Dasar',mdpl:0,detail3d:true},{id:'off',name:'Tidak aktif',mdpl:4}],
 layers:[{id:'room',name:'Ruang',levelId:'level',points:[{x:0,y:0},{x:320,y:0},{x:320,y:320},{x:0,y:320}],color:'#ffffff'}],
 windows:[{id:'w',levelId:'level',a:{x:80,y:0},b:{x:240,y:0},nx:0,ny:1,leaves:2,widthCm:200,heightType:'standard'}],
};
test('hanya level Detail 3D tercentang yang dapat dihitung',()=>{assert.equal(simulateLighting(sketch,'off',DEFAULT_LIGHTING).length,0);assert.equal(simulateLighting(sketch,'level',DEFAULT_LIGHTING).length,1);});
test('gabungan menjumlahkan daylighting dan artificial pada titik sama',()=>{const room=simulateLighting(sketch,'level',DEFAULT_LIGHTING)[0]!;assert.equal(room.windows,1);assert.ok(room.points.some(p=>p.daylight>0));assert.ok(room.points.every(p=>p.artificial>0));for(const p of room.points)assert.equal(luxValue(p,'combined'),luxValue(p,'daylight')+luxValue(p,'artificial'));});
test('tanpa bukaan daylighting nol; tanpa lampu artificial nol',()=>{const rooms=simulateLighting({...sketch,windows:[]},'level',{...DEFAULT_LIGHTING,count:0});assert.ok(rooms[0]!.points.every(p=>p.daylight===0&&p.artificial===0));});
test('iluminansi luar dan fluks mengubah lux secara linear',()=>{const a=simulateLighting(sketch,'level',DEFAULT_LIGHTING)[0]!;const b=simulateLighting(sketch,'level',{...DEFAULT_LIGHTING,skyLux:20000,flux:6000})[0]!;assert.ok(a.points.every((p,i)=>Math.abs(b.points[i]!.daylight-2*p.daylight)<1e-8&&Math.abs(b.points[i]!.artificial-2*p.artificial)<1e-8));});
test('jendela internal bukan sumber daylighting luar',()=>{const other={id:'other',name:'Lain',levelId:'level',color:'#fff',points:[{x:0,y:-320},{x:320,y:-320},{x:320,y:0},{x:0,y:0}]};const rooms=simulateLighting({...sketch,layers:[...(sketch.layers??[]),other]},'level',DEFAULT_LIGHTING);assert.ok(rooms.every(r=>r.windows===0&&r.points.every(p=>p.daylight===0)));});
test('lampu di bawah bidang ukur tidak menghasilkan lux',()=>{const r=simulateLighting(sketch,'level',{...DEFAULT_LIGHTING,mounting:0.5})[0]!;assert.equal(r.fixtures.length,0);assert.ok(r.points.every(p=>p.artificial===0));});
test('ringkasan min max rata-rata keseragaman dan target dihitung dari lux',()=>{const s=luxSummary([{x:0,y:0,daylight:100,artificial:0},{x:1,y:1,daylight:300,artificial:0}],'daylight',200);assert.deepEqual(s,{average:200,min:100,max:300,uniformity:0.5,coverage:50});});
test('peta lebih rapat pada ruang 4 m dengan batas grid untuk ruang besar',()=>{
 assert.equal(simulationScale('1:100'),80);assert.equal(simulationScale('1:200'),40);
 const room=simulateLighting(sketch,'level',DEFAULT_LIGHTING)[0]!;
 assert.equal(room.step,0.125);assert.equal(room.points.length,1024);
 const large={...sketch,windows:[],layers:[{...sketch.layers![0]!,points:[{x:0,y:0},{x:8000,y:0},{x:8000,y:8000},{x:0,y:8000}]}]};
 assert.equal(simulateLighting(large,'level',{...DEFAULT_LIGHTING,count:0})[0]!.points.length,6400);
});

test('lampu otomatis tersebar dua arah dan tetap di dalam ruang',()=>{const r=simulateLighting(sketch,'level',DEFAULT_LIGHTING)[0]!;assert.equal(r.fixtures.length,4);assert.equal(new Set(r.fixtures.map(p=>p.x)).size,2);assert.equal(new Set(r.fixtures.map(p=>p.y)).size,2);assert.ok(r.fixtures.every(p=>p.x>0&&p.x<4&&p.y>0&&p.y<4));});

test('peta lantai mempertahankan posisi seluruh ruang dan bukaan sesuai denah', () => {
 const second = {id:'second',name:'Ruang kedua',levelId:'level',color:'#fff',points:[{x:400,y:160},{x:720,y:240},{x:640,y:480},{x:320,y:400}]};
 const off = {...second,id:'off-room',levelId:'off'};
 const floorSketch = {...sketch,layers:[...(sketch.layers??[]),second,off]};
 const results = simulateLighting(floorSketch,'level',DEFAULT_LIGHTING);
 const plan = lightingFloorPlan(floorSketch,'level');
 assert.equal(results.length,2);
 assert.deepEqual(results[1]!.polygon,second.points.map(p=>({x:p.x/80,y:p.y/80})));
 assert.deepEqual(plan.outlines,results.map(r=>r.polygon));
 assert.deepEqual(plan.windows[0]!.a,{x:1,y:0});assert.deepEqual(plan.windows[0]!.b,{x:3,y:0});
 const points = results.flatMap(r=>r.points);
 const summary = luxSummary(points,'combined',300);
 assert.equal(summary.average,points.reduce((sum,p)=>sum+luxValue(p,'combined'),0)/points.length);
 assert.ok(points.length>results[0]!.points.length);
 assert.deepEqual(lightingFloorPlan(floorSketch,'off'),{outlines:[],columns:[],walls:[],windows:[],doors:[]});
});

test('pita dinding dan kedalaman kusen mengikuti material dan level denah',()=>{
 const a={x:0,y:0},b={x:320,y:0};
 const plan=lightingFloorPlan({...sketch,lines:[{a,b,levelId:'level'},{a,b,levelId:'off'}],edgeAttrs:{[edgeMaterialKey('level',a,b)]:'concrete300',[edgeMaterialKey('off',a,b)]:'standard150'}},'level');
 assert.equal(plan.walls.length,1);
 const ys=plan.walls[0]!.map(p=>p.y);assert.equal(Math.max(...ys)-Math.min(...ys),0.3);
 const window=plan.windows[0]!;assert.equal(window.frames.length,3);
 assert.equal(Math.max(...window.footprint.map(p=>p.y))-Math.min(...window.footprint.map(p=>p.y)),0.3);
 assert.ok(Math.abs(Math.max(...window.frames[0]!.map(p=>p.x))-Math.min(...window.frames[0]!.map(p=>p.x))-0.05)<1e-10);
});

test('ringkasan lantai tetap aman untuk banyak titik peta rapat',()=>{const points=Array.from({length:200000},(_,i)=>({x:i,y:0,daylight:i%2?300:100,artificial:0}));assert.deepEqual(luxSummary(points,'daylight',200),{average:200,min:100,max:300,uniformity:0.5,coverage:50});});

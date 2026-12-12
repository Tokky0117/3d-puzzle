import {readFileSync} from 'node:fs';
import {deepStrictEqual} from 'node:assert';
import {makeEngine} from '../layered-test/engine.mjs';
const E=makeEngine(),{cases}=JSON.parse(readFileSync(process.argv[2],'utf8'));
const sort=p=>p.slice().sort((a,b)=>a[1]-b[1]||a[0]-b[0]);
const snap=s=>({n:s.n,layers:s.layers.map(l=>({holes:sort(l.holes),blocks:l.blocks.map(b=>({fixed:b.fixed,cells:sort(b.cells)}))})),ball:s.ball,waters:s.waters.map(w=>({z:w.z,p:w.p})).sort((a,b)=>a.z-b.z||a.p[1]-b.p[1]||a.p[0]-b.p[0]),reached:s.reached,clear:s.clear,waterEnabled:s.waterEnabled});
let actions=0,frames=0;
for(const c of cases){
 let s=E.initial(c.stage);deepStrictEqual(snap(s),c.initial,c.stage.name+' initial');
 for(const step of c.steps){
  const r=E.act(s,step.action);if(!r)throw Error('illegal '+c.stage.name);
  deepStrictEqual(r.frames.map(f=>({kind:f.kind,state:snap(f.state)})),step.frames,c.stage.name+' trace');
  actions++;frames+=r.frames.length;s=r.state;
 }
}
console.log('Wide JS/Rust parity:',cases.length,'cases',actions,'actions',frames,'frames');

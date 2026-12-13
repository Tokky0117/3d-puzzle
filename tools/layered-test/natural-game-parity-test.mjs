import {spawnSync} from 'node:child_process';
import {createNaturalGame} from './natural-game.mjs';
import {fixtures} from './natural-game-test.mjs';
const g=createNaturalGame(),bin=process.argv[2];if(!bin)throw Error('Rust binary required');
const normalize=s=>({n:s.n,ball:s.ball,waters:s.waters??[],stones:s.stones??[],heldBy:s.heldBy??null,riseSupport:s.riseSupport??null,clear:!!s.clear,failed:!!s.failed,reached:s.reached??0,winds:s.winds??null,layers:s.layers.map(l=>({holes:l.holes,blocks:l.blocks.map(b=>({fixed:b.fixed,ice:!!b.ice,cells:b.cells})),caves:l.caves??[],winds:l.winds??[]}))});
const canonical=v=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const eq=(a,b,label)=>{if(canonical(a)!==canonical(b))throw Error(label+' '+canonical(a)+' != '+canonical(b));};
const cases=fixtures().map(f=>{
 const root=g.initial(f.state),sol=g.solve(root,f.cap);
 // Replay a deliberately illegal lower-layer action, then the shortest witness.
 return {...f,root,sol,actions:[{kind:'rotate',z:root.ball.z+1,d:1},...sol.path]};
});
const proc=spawnSync(bin,['game'],{input:JSON.stringify(cases.map(({state,actions,cap})=>({state,actions,cap}))),encoding:'utf8',maxBuffer:16*1024*1024});
if(proc.error||proc.status!==0)throw Error(String(proc.error??proc.stderr));
const results=JSON.parse(proc.stdout);eq(results.length,cases.length,'result count');
let transitions=0;
for(let i=0;i<cases.length;i++){
 const f=cases[i],r=results[i].Ok;if(!r)throw Error(f.name+' Rust '+JSON.stringify(results[i]));
 eq(r.legal,g.actions(f.root),f.name+' legal');
 eq(r.status,f.sol.status,f.name+' status');
 eq(r.path,f.sol.path,f.name+' path');
 eq(r.visited,f.sol.visited,f.name+' visited');
 eq(r.expanded,f.sol.expanded,f.name+' expanded');
 let t=f.root;eq(r.replay.length,f.actions.length,f.name+' replay count');
 for(let j=0;j<f.actions.length;j++){
  const x=g.apply(t,f.actions[j]),y=r.replay[j];
  if(x===null){eq(y,null,'illegal action');continue;}
  eq(normalize(x.state),normalize(y.state),f.name+' replay state');
  eq(x.events.map(e=>e.kind),y.events,f.name+' replay events');
  eq(x.proofEvents,y.proofEvents??[],f.name+' replay proof events');
  t=x.state;transitions++;
 }
 if(r.status==='solved')eq(t.clear,true,f.name+' clear');
}
console.log('natural game JS/Rust parity:',cases.length,'cases;',transitions,'legal witness transitions');

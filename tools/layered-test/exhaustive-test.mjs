import {makeEngine,stages} from './engine.mjs';
function exhaustive(makeEngine,stages){
 const E=makeEngine(),same=(a,b)=>a.z===b.z&&a.p[0]===b.p[0]&&a.p[1]===b.p[1],coord=(z,p)=>({z,p}),pos=(n,i)=>[i%n,Math.floor(i/n)],sort=a=>a.slice().sort((x,y)=>x-y);
 let checks=0,states=0,steps=0,transitions=0,cycles=0,maxSteps=0;
 function ok(v,m){if(!v)throw Error(m);checks++;}
 // Independent slow oracle: eliminate candidates whose destination water is not moving, to a fixed point.
 function oracle(s,kind){
  const fall=kind==='fall',last=s.layers.length-1;
  const dest=o=>fall?coord(o.z+1,o.p.slice()):coord(o.z,[o.p[0],o.p[1]+1]);
  const basic=o=>{const q=dest(o);if(fall&&!s.layers[o.z].holes.some(p=>p[0]===o.p[0]&&p[1]===o.p[1]))return false;if(q.z>last)return fall;return q.p.every(v=>v>=0&&v<s.n)&&!s.layers[q.z].blocks.some(b=>b.cells.some(p=>p[0]===q.p[0]&&p[1]===q.p[1]));};
  let moving=new Set(s.waters.filter(basic).map(w=>w.id));let changed=true;
  while(changed){changed=false;for(const w of s.waters){if(!moving.has(w.id))continue;const next=s.waters.find(v=>same(v,dest(w)));if(next&&!moving.has(next.id)){moving.delete(w.id);changed=true;}}}
  let ball=basic(s.ball);if(fall&&ball){for(const w of s.waters)if((same(w,s.ball)||same(w,dest(s.ball)))&&!moving.has(w.id))ball=false;}
  return {ball,water:sort([...moving]),dest};
 }
 function reference(s){let t=E.clone(s),trace=[],phase="fall";const seen=new Set();
  while(!t.clear){let k=phase+E.key(t);if(seen.has(k))throw Error("reference cycle");seen.add(k);
   if(phase==='rise'){const b=t.ball;if(b.z>0&&t.waters.some(w=>same(w,b))&&t.layers[b.z-1].holes.some(p=>p[0]===b.p[0]&&p[1]===b.p[1])&&!t.layers[b.z-1].blocks.some(o=>o.cells.some(p=>p[0]===b.p[0]&&p[1]===b.p[1]))){t.ball.z--;trace.push(['rise',E.key(t)]);continue;}phase="after-rise";}
   const kind=phase==='fall'?'fall':'slide',p=oracle(t,kind);
   if(!p.ball&&!p.water.length){if(phase==='fall'){phase='slide';continue;}if(phase==='slide'){phase='rise';continue;}break;}
   const movers=new Set(p.water);t.waters=t.waters.flatMap(w=>{if(!movers.has(w.id))return [w];const q=p.dest(w);return q.z>=t.layers.length?[]:[{id:w.id,...q}];});
   if(p.ball){const q=p.dest(t.ball);if(q.z>=t.layers.length)t.clear=true;else{t.ball=q;t.reached=Math.max(t.reached,q.z);}}
   trace.push([p.ball?(t.clear?'goal':kind):'water-'+kind,E.key(t)]);if(kind==='slide')phase='fall';
  }return {t,trace};
 }
 function invariant(s){const coords=s.waters.map(w=>w.z+':'+w.p);ok(new Set(coords).size===coords.length,"water collision");ok(s.waters.every(w=>w.z>=0&&w.z<s.layers.length&&w.p.every(v=>v>=0&&v<s.n)&&!E.occupied(s.layers[w.z],w.p)),"water bounds");ok(s.ball.z>=0&&s.ball.z<s.layers.length&&s.ball.p.every(v=>v>=0&&v<s.n)&&!E.occupied(s.layers[s.ball.z],s.ball.p),"ball bounds");ok(s.reached>=s.ball.z,"reached history");}
 function verify(s){
  states++;
  for(const kind of ['fall','slide']){const a=E.plan(s,kind),b=oracle(s,kind);ok(a.ball===b.ball&&JSON.stringify(sort(a.water))===JSON.stringify(b.water),"oracle plan mismatch");}
  const a=E.clone(s),b=reference(s),f=E.settle(a);ok(E.key(a)===E.key(b.t),"oracle final mismatch");ok(JSON.stringify(f.map(x=>[x.kind,E.key(x.state)]))===JSON.stringify(b.trace),"oracle steps mismatch");maxSteps=Math.max(maxSteps,f.length);steps+=f.length;invariant(a);
  const rev=E.clone(s);rev.waters.reverse();E.settle(rev);ok(E.key(rev)===E.key(a),"order dependence");if(!a.clear){ok(E.settle(E.clone(a)).length===0,"unstable terminal");ok(!E.plan(a,'fall').ball&&!E.plan(a,'fall').water.length,"terminal fall");}
 }
 // Every ball position and every possible water subset on two 2x2 layers, one hole each.
 for(let h0=0;h0<4;h0++)for(let h1=0;h1<4;h1++)for(let mask=0;mask<256;mask++)for(let b=0;b<8;b++){
  const layers=[{holes:[pos(2,h0)],blocks:[]},{holes:[pos(2,h1)],blocks:[]}],waters=[];
  for(let i=0;i<8;i++)if(mask&(1<<i))waters.push({id:i+1,z:Math.floor(i/4),p:pos(2,i%4)});
  verify({n:2,layers,waters,ball:{z:Math.floor(b/4),p:pos(2,b%4)},waterEnabled:true,reached:1,moves:0,clear:false});
 }
 let seed=92817;const rnd=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/4294967296*n);};
 for(let i=0;i<1500;i++){const n=2+rnd(3),depth=1+rnd(4),layers=[],waters=[],free=[];for(let z=0;z<depth;z++){let cells=Array.from({length:n*n},(_,j)=>pos(n,j)),h=1+rnd(z===depth-1?1:Math.min(3,cells.length)),holes=[];while(holes.length<h){let q=cells[rnd(cells.length)];if(!holes.some(p=>String(p)===String(q)))holes.push(q);}let blocks=cells.filter(()=>rnd(5)===0).map(p=>({cells:[p],fixed:!!rnd(2)}));if(blocks.length===cells.length)blocks.pop();layers.push({holes,blocks});for(const p of cells)if(!blocks.some(b=>String(b.cells[0])===String(p))){free.push({z,p});if(rnd(3)===0)waters.push({id:waters.length+1,z,p});}}let ball=free[rnd(free.length)];verify({n,layers,waters,ball,waterEnabled:true,reached:depth-1,moves:0,clear:false});}
 // Reachable-state traversals: bounded breadth-first, all legal operations on each expanded state.
 const graph=[];for(const st of stages){const root=E.initial(st),queue=[root],seen=new Set([E.key(root)]);let edges=0,expanded=0;const cap=st.waterEnabled?1200:2500;for(let i=0;i<queue.length&&expanded<cap;i++){const s=queue[i];expanded++;for(const a of E.actions(s)){const before=JSON.stringify(s),r=E.tryAct(s,a);transitions++;edges++;ok(JSON.stringify(s)===before,"mutation");if(r.status==="cycle"){cycles++;continue;}ok(r.status==="ok","legal action rejected");ok(r.state.moves===s.moves+1&&r.state.reached>=s.reached,"move/reached");invariant(r.state);ok(r.state.clear||E.settle(E.clone(r.state)).length===0,"settled action");const k=E.key(r.state);if(!seen.has(k)){seen.add(k);queue.push(r.state);}}}graph.push({name:st.name,expanded,discovered:seen.size,edges,complete:expanded===queue.length});}
 return {states,steps,transitions,checks,cycles,maxSteps,graph};
}
console.log(JSON.stringify(exhaustive(makeEngine,stages),null,2));

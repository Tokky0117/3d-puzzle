// Experimental, game-specific ordering hypotheses derived from batch-2 feedback.
// Scores never certify or reject candidates. No learned thresholds or fixed layouts.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {createNaturalPhysics} from '../layered-test/natural-physics.mjs';
const physics=createNaturalPhysics(),game=createNaturalGame(physics);
const dirs=[[0,-1],[1,0],[0,1],[-1,0]],key=p=>p.join(',');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const specialKinds=new Set(['ice-break','freeze','rise','capture','cave-exit','stone-break']);
const specialLabels=r=>new Set([...r.events.map(e=>e.kind),...r.proofEvents].filter(k=>specialKinds.has(k)));
const actorKey=s=>JSON.stringify([s.ball,s.waters,s.stones,s.heldBy,s.riseSupport,s.clear,s.failed]);
function geometry(stage){
 return stage.layers.map((l,z)=>{
  const blocks=l.blocks.filter(b=>!b.fixed&&!b.ice),owner=new Map();
  for(const [i,b] of l.blocks.entries())for(const p of b.cells)owner.set(key(p),i);
  const caves=new Set((l.caves??[]).flatMap(g=>g.cells.map(c=>key(c.p))));
  let viable=0,blocked=0,free=0;
  for(const b of blocks)for(const d of dirs){
   const dest=b.cells.map(p=>[p[0]+d[0],p[1]+d[1]]);
   if(dest.some(p=>p.some(v=>v<0||v>=stage.n)||caves.has(key(p))))continue;
   const hits=dest.map(p=>owner.get(key(p))).filter(i=>i!==undefined&&l.blocks[i]!==b);
   if(hits.some(i=>l.blocks[i].fixed))continue;
   viable++;if(hits.length)blocked++;else free++;
  }
  return {z,pieces:blocks.length,viable,blocked,free,dependencyFraction:viable?blocked/viable:0,mobility:blocks.length?free/(4*blocks.length):0};
 });
}
export function candidateKnowledge(stage){
 const root=game.initial(stage),layers=geometry(stage),actions=game.actions(root);
 const rotations=actions.filter(a=>a.kind==='rotate'),moves=actions.filter(a=>a.kind==='move');
 const direct=rotations.map(a=>({a,r:game.apply(root,a,{withStart:true})}));
 let probes=direct.length,changed=0,specialChanged=0,vacancyPassage=0,validPairs=0;
 const affected=new Set(),specialPieces=new Set();
 for(const a of moves){
  const before=root.layers[a.z].blocks[a.i],r=game.apply(root,a,{withStart:true});probes++;
  if(!r||r.state.failed)continue;
  const after=new Set(r.start.layers[a.z].blocks[a.i].cells.map(key));
  const vacated=new Set(before.cells.map(key).filter(k=>!after.has(k)));
  let passage=false;
  for(const e of r.events){
   if(!e.state.clear&&e.state.ball.z===a.z&&vacated.has(key(e.state.ball.p)))passage=true;
   for(const o of [...e.state.waters,...e.state.stones])if(o.z===a.z&&vacated.has(key(o.p)))passage=true;
  }
  if(passage){vacancyPassage++;affected.add(a.z+':'+a.i);}
  if(r.state.clear)continue;
  const firstLabels=specialLabels(r);
  for(const {a:turn,r:baseline} of direct){
   const second=game.apply(r.state,turn,{withStart:true});probes++;
   if(!second||second.state.failed||!baseline||baseline.state.failed)continue;
   validPairs++;
   if(actorKey(second.state)!==actorKey(baseline.state)){changed++;affected.add(a.z+':'+a.i);}
   const combined=new Set([...firstLabels,...specialLabels(second)]),plain=specialLabels(baseline);
   // New special effect only after the preparatory move, compared with rotation alone.
   if([...combined].some(k=>!plain.has(k))){specialChanged++;specialPieces.add(a.z+':'+a.i);}
  }
 }
 const minMobility=Math.min(...layers.map(l=>l.mobility));
 const meanDependency=layers.reduce((s,l)=>s+l.dependencyFraction,0)/layers.length;
 const totalMovable=layers[0].pieces||1;
 // Uncalibrated, predeclared ranking: reward interactions and alternative pieces,
 // preserve geometric mobility in every layer, and prefer coupled special effects.
 const terms={vacancy:vacancyPassage/Math.max(1,moves.length),changed:changed/Math.max(1,validPairs),
  pieces:affected.size/totalMovable,special:specialPieces.size/totalMovable,
  mobility:minMobility,dependency:meanDependency};
 const score=terms.vacancy+terms.changed+terms.pieces+terms.special+terms.mobility+terms.dependency;
 return {version:'candidate-knowledge-v1',score,terms,probes,validPairs,changed,specialChanged,vacancyPassage,layers};
}
export function rankDensePool(pool){
 return pool.candidates.map((candidate,index)=>({candidate,index,knowledge:candidateKnowledge(candidate.stage)}))
  .sort((a,b)=>b.knowledge.score-a.knowledge.score||a.index-b.index);
}

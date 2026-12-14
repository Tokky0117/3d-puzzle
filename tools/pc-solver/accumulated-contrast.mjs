// Adaptive ordering of a fixed local proposal pool. Counterexamples are concrete
// paths, not global nogoods. Every attempted candidate still gets exact proof.
import {contrastProposals,replayEffect,proveContrastCandidate} from './contrast-repair.mjs';
const pathKey=path=>JSON.stringify(path);
const boardKey=s=>JSON.stringify([s.n,s.ball,s.layers.map(l=>[l.holes.map(String).sort(),l.blocks.map(b=>[b.fixed,!!b.ice,b.cells.map(String).sort()]),l.caves]),s.waters,s.stones]);
function counterexample(proof,required,stage){
 if(proof.status!=='counterexample')return null;
 const e=proof.effect;
 const paths=[e?.observed?.path,...Object.values(e?.avoid??{}).filter(v=>v.status==='solved').map(v=>v.path)];
 for(const path of paths){if(!path)continue;const r=replayEffect(stage,path);
  if(r.status==='clear'&&!required.every(k=>r.labels.includes(k)))return {path:path.slice(0,r.steps),labels:r.labels};
 }
 throw Error('counterexample without legal replay');
}
export function compareAccumulated({stage,positive,negative,required,exclude=[]},{budget=6,cap=6000,horizon=26,min=8,layerMinimum=[]}={}){
 const started=Date.now(),pool=contrastProposals(stage,positive,negative,required);
 const excluded=new Set(exclude.map(boardKey)),candidates=pool.candidates.filter(c=>!excluded.has(boardKey(c.stage)));
 const poolMs=Date.now()-started,proofCache=new Map();
 function run(mode){
  const start=Date.now(),history=[{path:negative,labels:pool.negative.labels,source:'initial'}],seenPaths=new Set([pathKey(negative)]);
  const tested=new Set(),rows=[];let replayCount=0,rankingMs=0;
  const replayCache=new Map();
  function replay(c,h){const k=c.id+':'+pathKey(h.path);if(!replayCache.has(k)){replayCount++;replayCache.set(k,replayEffect(c.stage,h.path));}return replayCache.get(k);}
  for(let round=0;round<budget&&tested.size<candidates.length;round++){
   const t=Date.now(),active=mode==='latest'?history.slice(-1):history.slice();
   const ranking=candidates.filter(c=>!tested.has(c.id)).map(c=>{
    const unblocked=active.filter(h=>{const r=replay(c,h);return r.status==='clear'&&!required.every(e=>r.labels.includes(e));}).length;
    // Keep positive-witness preservation first; rank by fraction of blocked
    // known paths, then original spatial contrast. No candidate is pruned.
    return {c,unblocked,score:100*Number(c.preserved)+40*(1-unblocked/active.length)+c.contrast};
   }).sort((a,b)=>b.score-a.score||a.c.id-b.c.id);
   rankingMs+=Date.now()-t;const choice=ranking[0],c=choice.c;tested.add(c.id);
   if(!proofCache.has(c.id)){const t=Date.now(),proof=proveContrastCandidate(c,required,{cap,horizon,min});proofCache.set(c.id,{proof,proofMs:Date.now()-t});}
   const {proof,proofMs}=proofCache.get(c.id),ce=counterexample(proof,required,c.stage);
   const added=!!ce&&!seenPaths.has(pathKey(ce.path));
   if(added){seenPaths.add(pathKey(ce.path));history.push({...ce,source:c.id});}
   const layerPass=proof.status==='certified'&&layerMinimum.every((v,z)=>proof.route.layerSlides[z]?.minimum>=v);
   rows.push({round,id:c.id,active:active.length,unblocked:choice.unblocked,score:choice.score,proof,proofMs,newCounterexample:added,layerPass});
  }
  return {mode,rows,history,replayCount,rankingMs,wallMs:Date.now()-start,estimatedMs:poolMs+rankingMs+rows.reduce((n,r)=>n+r.proofMs,0),
   certified:rows.filter(r=>r.proof.status==='certified').length,layerPass:rows.filter(r=>r.layerPass).length,
   primaryVisited:rows.reduce((n,r)=>n+r.proof.normal.visited,0)};
 }
 return {version:'accumulated-contrast-v1',settings:{budget,cap,horizon,min,layerMinimum,required},poolSize:candidates.length,poolMs,
  candidates:candidates.map(c=>({id:c.id,stage:c.stage,edit:c.edit,preserved:c.preserved,contrast:c.contrast})),
  latest:run('latest'),accumulated:run('accumulated')};
}

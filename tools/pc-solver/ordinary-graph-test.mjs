// Reproduce the concentrated-generation comparison and verify graph proofs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {generateLayout} from './ordinary-assets.mjs';
import {ordinaryBinaryKey,OrdinaryCache,solveCachedOrdinary} from './ordinary-cache.mjs';
import {ordinaryClassCodec} from './ordinary-class-codec.mjs';
import {solveOrdinaryGraph} from './ordinary-graph.mjs';
const expected=JSON.parse(readFileSync(new URL('./joint-trials/ordinary-concentrated-graph-v1.json',import.meta.url),'utf8'));
for(const row of expected.results){
 const roots=[],layouts=[],classes=new Map();
 for(let i=0;i<row.layouts;i++)layouts.push(generateLayout(i,row.settings,s=>{roots.push(s);return {status:'limit',path:[],visited:0};}));
 assert.equal(roots.length,row.roots);assert.equal(new Set(layouts.map(x=>x.geometryKey)).size,row.uniqueLayouts);
 roots.forEach((s,i)=>{const h=ordinaryClassCodec(ordinaryBinaryKey(s)).header;if(!classes.has(h))classes.set(h,[]);classes.get(h).push(i);});
 assert.equal(classes.size,row.classes);assert.equal(Math.max(...[...classes.values()].map(x=>x.length)),row.maxClass);
 const cache=new OrdinaryCache(),proofs=roots.map(s=>solveCachedOrdinary(s,row.settings.cap,{maxMoves:row.settings.maxMoves,cache,learnBounds:false}));
 assert.equal(proofs.filter(p=>p.status==='solved').length,row.baseline.solved);
 assert.equal(proofs.reduce((a,p)=>a+p.expanded,0),row.baseline.expanded);
 assert.equal(proofs.reduce((a,p)=>a+p.exactHits,0),row.baseline.hits);
 // Full replay of the concentrated sample; only bounded smoke on the random
 // sample since its full graph expands far more states than individual BFS.
 const selected=row.settings.groupSpan>1?[...classes.values()]:[[[...classes.values()][0][0]]];
 let compared=0;
 for(const ids of selected){
  const g=solveOrdinaryGraph(ids.map(i=>roots[i]),{cap:12000,maxMoves:row.settings.maxMoves});
  if(row.settings.groupSpan>1)assert.equal(g.status,'complete');
  if(g.status==='complete')g.results.forEach((p,j)=>{
   const b=proofs[ids[j]];
   assert.equal(p.status,b.status);assert.equal(p.path.length,b.path.length);compared++;
  });
 }
 if(row.settings.groupSpan>1)assert.equal(compared,row.roots);
 const capped=solveOrdinaryGraph([roots[0]],{cap:1,maxMoves:row.settings.maxMoves});
 if(capped.status==='limit')assert.ok(capped.results.every(p=>p.status==='limit'&&!p.path.length));
}
console.log('ordinary concentrated generation and graph checks passed');

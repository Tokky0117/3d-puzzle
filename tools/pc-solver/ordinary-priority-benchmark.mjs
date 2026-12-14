import {openSearch} from './ordinary-persistent-search.mjs';
import {ordinaryBinaryKey} from './ordinary-cache.mjs';
import {geometryKey} from './ordinary-assets.mjs';
import {ordinaryClassCodec} from './ordinary-class-codec.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const game=createNaturalGame(),dir=mkdtempSync(join(tmpdir(),'priority-'));
const ms=Number(process.argv[2]??1200),largeMs=Number(process.argv[3]??2400);
assert(Number.isSafeInteger(largeMs)&&largeMs>0);
assert(Number.isSafeInteger(ms)&&ms>0);
function run(n,seed,schedule){
 const s=openSearch(join(dir,[n,seed,schedule].join('-')),{heuristic:'support'});
 const {added}=s.addLayouts({n,seed,minPieces:n===6?5:23,maxPieces:n===6?9:36,pairs:2},0,n===6?36:8);
 const start=performance.now();
 let slices=0,expanded=0;
 while(performance.now()-start<(n===6?ms:largeMs)){
  const r=s.slice(128,{schedule,memoryNodes:40000});
  if(!r)break;
  expanded+=r.expanded;slices++;
 }
 const elapsed=Math.round(performance.now()-start);
 const assets=[...s.exportSolved()],layouts=new Set(),classes=new Set(),lengths=[];
 let slides=0,pieces=0,all=0;
 for(const {stage,path,shortest} of assets){
  const k=ordinaryBinaryKey(game.initial(stage));
  const proof=solveCompact(k,{budget:50000,heuristic:'support'});
  assert.equal(proof.shortest,shortest);
  layouts.add(geometryKey(n,stage.layers[0].blocks));
  classes.add(ordinaryClassCodec(k).header);
  lengths.push(shortest);
  const moves=path.filter(a=>a.kind==='move');
  slides+=moves.length;pieces+=new Set(moves.map(a=>a.i)).size;all+=stage.layers[0].blocks.length;
 }
 const queued=s.db.prepare("SELECT count(*) n FROM jobs WHERE status='queued'").get().n;
 const unsolvable=s.db.prepare("SELECT count(*) n FROM jobs WHERE status='unsolvable'").get().n;
 assert.equal(added,assets.length+queued+unsolvable);
 assert.equal(queued,s.db.prepare('SELECT count(*) n FROM priorities').get().n);
 s.close();
 return {n,seed,schedule,added,elapsed,slices,expanded,queued,unsolvable,solved:lengths.length,lengths:lengths.sort((a,b)=>a-b),slides,pieces,all,layouts:layouts.size,classes:classes.size};
}
try{
 for(const n of [6,12])for(const seed of [34131,34132,34133,34134]){
  const modes=['round','priority'];if(seed%2===0)modes.reverse();
  for(const schedule of modes)console.log(JSON.stringify(run(n,seed,schedule)));
 }
}finally{rmSync(dir,{recursive:true,force:true});}

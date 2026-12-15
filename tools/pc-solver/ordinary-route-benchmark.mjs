import {auditRoute} from './ordinary-route-audit.mjs';
import {openSearch} from './ordinary-persistent-search.mjs';
import {addRoute,denseControl} from './ordinary-route-builder.mjs';
import {ordinaryClassCodec} from './ordinary-class-codec.mjs';
import {geometryKey} from './ordinary-assets.mjs';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const dir=mkdtempSync(join(tmpdir(),'route-'));
const ms=Number(process.argv[2]??2000),rows=[],long=[];
assert(Number.isSafeInteger(ms)&&ms>0);
function run(seed,mode){
 const s=openSearch(join(dir,seed+mode),{heuristic:'support'});
 let index=0,expanded=0,added=0,slices=0;
 const start=performance.now();
 while(performance.now()-start<ms){
  // Feed small groups to the same scheduler. Charge construction, proof
  // and checkpoint times to each arm. No depth cutoff.
  if(index===0||slices>=8||s.db.prepare("SELECT 1 FROM jobs WHERE status='queued' LIMIT 1").get()===undefined||index%4!==0){
   slices=0;
   if(mode==='random')added+=s.addLayouts({n:12,minPieces:23,maxPieces:36,pairs:1,seed},index,1).added;
   else if(mode==='dense')added+=Number(s.enqueue(denseControl(seed,index),{seed,index}));
   else added+=Number(addRoute(s,seed,index));
   index++;
  }else{
   const r=s.slice(128,{schedule:'priority',memoryNodes:40000});
   expanded+=r.expanded;slices++;
  }
 }
 const elapsed=Math.round(performance.now()-start);
 const assets=[...s.exportSolved()],layouts=new Set(),shapes=new Set();
 let slides=0,pieces=0,total=0,multi=0;
 const lengths=[];
 for(const a of assets){
  const moves=a.path.filter(x=>x.kind==='move');
  const count=new Set(moves.map(x=>x.i)).size;
  slides+=moves.length;pieces+=count;total+=a.stage.layers[0].blocks.length;
  if(count>=2)multi++;
  lengths.push(a.shortest);layouts.add(geometryKey(12,a.stage.layers[0].blocks));
  if(a.shortest>=10)long.push({mode,...a});
 }
 for(const {root} of s.db.prepare("SELECT root FROM jobs WHERE status='solved'").iterate()){
  shapes.add(JSON.stringify(ordinaryClassCodec(Buffer.from(root).toString('latin1')).groups.map(g=>[g.k,g.count])));
 }
 const counts=Object.fromEntries(s.status().jobs.map(j=>[j.status,j.count]));
 assert.equal(added,assets.length+(counts.queued??0)+(counts.unsolvable??0));
 const row={seed,mode,elapsed,index,added,expanded,counts,lengths:lengths.sort((a,b)=>a-b),multi,slides,pieces,total,layouts:layouts.size,shapes:shapes.size};
 rows.push(row);console.log(JSON.stringify({...row,lengths:undefined,at8:lengths.filter(x=>x>=8).length,max:lengths.at(-1)}));
 s.close();
}
try{
 const modes=['random','dense','route'];
 for(const seed of [34151,34152,34153]){
  for(const mode of modes)run(seed,mode);
  modes.push(modes.shift());
 }
 // Run the independent audit outside the timed intervals.
 for(const a of long.sort((a,b)=>b.shortest-a.shortest)){
  a.audit=auditRoute(a.stage,a.shortest);
  if(a.audit.status!=='incomplete')assert.equal(a.audit.shortest,a.shortest);
 }
 if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify({ms,rows,long},null,2)+'\n',{flag:'wx'});
}finally{rmSync(dir,{recursive:true,force:true});}

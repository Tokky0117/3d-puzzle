// Larger-board disk workload: a real expansion budget is a pause only.
// Compare exact answers if the memory and disk modes finish, and record
// storage/throughput even when neither completes.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync,existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateLayout} from './ordinary-assets.mjs';
import {ordinaryBinaryKey} from './ordinary-cache.mjs';
import {openSearch} from './ordinary-persistent-search.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
const n=12,dir=mkdtempSync(join(tmpdir(),'ordinary-large-')),roots=[];
try{
 for(let i=0;i<2;i++)generateLayout(i,{n,seed:34123,minPieces:23,maxPieces:36,pairs:2,qualityCap:0},s=>{roots.push(ordinaryBinaryKey(s));return {status:'limit',path:[],visited:0};});
 const rows=[];
 for(const root of roots.slice(0,2)){
  const path=join(dir,'job-'+rows.length+'.sqlite'),budget=4096;
  let t=performance.now(),compact=solveCompact(root,{budget}),memoryMs=Math.round(performance.now()-t),s=openSearch(path);
  s.enqueue(root,{fixture:'large'});let diskMs=0,slices=0,expanded=0;
  while(expanded<budget){
   t=performance.now();const r=s.slice(Math.min(512,budget-expanded));diskMs+=performance.now()-t;
   if(!r)break;slices++;expanded+=r.expanded;
   const before=s.status();s.close();s=openSearch(path);assert.deepEqual(s.status(),before);
   if(['solved','unsolvable'].includes(r.status))break;
  }
  const status=s.status(),assets=[...s.exportSolved()];
  if(compact.status==='solved'&&assets.length)assert.equal(compact.shortest,assets[0].shortest);
  if(compact.status==='unsolvable')assert.equal(assets.length,0);
  assert.equal(s.db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');s.close();
  rows.push({budget,compact:{status:compact.status,shortest:compact.shortest,expanded:compact.expanded,visited:compact.visited,ms:memoryMs},disk:{status,slices,expanded,ms:Math.round(diskMs),shortest:assets[0]?.shortest??null,bytes:statSync(path).size+(existsSync(path+'-wal')?statSync(path+'-wal').size:0)}});
 }
 const result={n,rows,maxRssKiB:process.resourceUsage().maxRSS,integrity:'ok'};
 console.log(JSON.stringify(result));if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(result,null,2)+'\n');
}finally{rmSync(dir,{recursive:true,force:true});}

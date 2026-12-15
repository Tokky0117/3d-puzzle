import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {decodeOrdinaryAsset} from './ordinary-cache.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
const dir=process.argv[2],rows=JSON.parse(readFileSync(join(dir,'results.json'),'utf8'));
assert.equal(rows.length,16);
const roots=new Map();
for(const r of rows){
 const db=new DatabaseSync(join(dir,r.seed+'-'+r.mode+'.sqlite'),{readOnly:true});
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 assert.equal(r.queued,db.prepare("SELECT COUNT(*) n FROM jobs WHERE status='queued'").get().n);
 let solved=0;
 const candidates=[];
 for(const row of db.prepare('SELECT * FROM jobs ORDER BY id').iterate()){
  const origin=JSON.parse(row.origin),key=Buffer.from(row.root).toString('latin1');
  if(origin.kind==='root'){
   const id=r.seed+'-'+origin.index;
   if(roots.has(id))assert.equal(roots.get(id),key);
   roots.set(id,key);
  }
  if(row.status!=='solved')continue;
  solved++;
  const asset=decodeOrdinaryAsset(key,row.best);
  assert.equal(asset.shortest,row.shortest);
  if(asset.shortest<10)continue;
  const second=solveCompact(key,{budget:100000,heuristic:false});
  assert.equal(second.shortest,row.shortest);
  candidates.push({index:origin.index,kind:origin.kind??'root',shortest:asset.shortest});
 }
 assert(solved>=r.solved&&solved<=r.solved+1);
 assert.equal(candidates.length,r.long+Number(candidates.length>r.long));
 assert.equal(r.qualified,r.qualifiedPaths.length);
 assert.equal(new Set(r.qualifiedPaths.map(a=>a.index)).size,r.families);
 for(const a of r.qualifiedPaths){
  const i=candidates.findIndex(b=>a.index===b.index&&a.kind===b.kind&&a.shortest===b.shortest);
  assert(i>=0&&a.essential>=3);candidates.splice(i,1);
 }
 db.close();
}
for(const mode of new Set(rows.map(r=>r.mode))){
 const group=rows.filter(r=>r.mode===mode);
 assert.equal(new Set(group.map(r=>r.seed)).size,4);
 const totals={};
 for(const k of ['ms','actualMs','index','solved','long','unknown','qualified','families','shapes','strict','added','queued','tried','pruned','variants'])totals[k]=group.reduce((s,r)=>s+r[k],0);
 console.log({mode,...totals,max:Math.max(...group.map(r=>r.max))});
}

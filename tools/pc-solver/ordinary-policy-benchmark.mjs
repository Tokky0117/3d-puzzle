// Multi-seed end-to-end generation-policy comparison; ordinary one-layer only.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,statSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {encodeOrdinaryAsset} from './ordinary-cache.mjs';
import {ordinaryClassCodec} from './ordinary-class-codec.mjs';
import {geometryKey} from './ordinary-assets.mjs';
const count=Number(process.argv[2]??32),output=process.argv[3];
if(!Number.isSafeInteger(count)||count<8||count>256)throw Error('invalid layout count');
const seeds=[34121,34122,34123,34124],spans=[1,4,8],results=[];
const dir=mkdtempSync(join(tmpdir(),'ordinary-policy-'));
const cli=fileURLToPath(new URL('./ordinary-group-library-cli.mjs',import.meta.url));
const unique=new Map(spans.map(s=>[s,{assets:new Set(),shapes:new Set(),geometries:new Set()}]));
function run(args){
 const start=performance.now();
 const p=spawnSync(process.execPath,[cli,...args],{encoding:'utf8',maxBuffer:64*1024*1024});
 if(p.status!==0)throw Error(p.stderr||p.error||p.stdout);
 return {ms:performance.now()-start,rows:p.stdout.trim().split('\n').filter(Boolean).map(x=>JSON.parse(x))};
}
try{
 for(const [i,seed] of seeds.entries()){
  // Rotate policy execution order to limit fixed-order bias.
  for(let j=0;j<spans.length;j++){
   const groupSpan=spans[(i+j)%spans.length],dbPath=join(dir,seed+'-'+groupSpan+'.sqlite');
   const first=run(['--db',dbPath,'--seed',String(seed),'--count',String(count),'--pairs','8','--cap','3000','--maxMoves','16','--learnBounds','0','--groupSpan',String(groupSpan),'--memoGroups','4','--memoLimit','20000']);
   const summary=first.rows.at(-1).summary,layouts=first.rows.slice(0,-1);
   assert.equal(summary.generated,count);assert.equal(layouts.length,count);
   const counts={},histogram={},assets=new Set(),shapes=new Set(),geometries=new Set();
   let attempted=0,packingFailed=0;
   for(const l of layouts){
    attempted+=l.attempted;packingFailed+=Number(l.status==='packing-failed');
    for(const [k,v] of Object.entries(l.counts))counts[k]=(counts[k]??0)+v;
   }
   const rows=run(['--db',dbPath,'--exportLimit',String(count*8)]).rows;
   const all=unique.get(groupSpan);
   for(const a of rows){
    const b=encodeOrdinaryAsset(a.stage,a.path);
    assert.equal(a.path.length,a.shortest);assert.ok(!assets.has(b.key));
    const codec=ordinaryClassCodec(b.key),shape=JSON.stringify(codec.groups.map(g=>[g.k,g.count]));
    const geometry=geometryKey(a.stage.n,a.stage.layers[0].blocks);
    assets.add(b.key);shapes.add(shape);geometries.add(geometry);
    all.assets.add(b.key);all.shapes.add(shape);all.geometries.add(geometry);
    histogram[a.shortest]=(histogram[a.shortest]??0)+1;
   }
   assert.equal(rows.length,summary.totalAssets);assert.equal(summary.newAssets,assets.size);
   const db=new DatabaseSync(dbPath,{readOnly:true});
   assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');db.close();
   const row={seed,groupSpan,elapsedMs:Math.round(first.ms),dbBytes:statSync(dbPath).size,attempted,packingFailed,counts,summary,histogram,assetShapeCompositions:shapes.size,assetGeometries:geometries.size};
   results.push(row);console.log(JSON.stringify(row));
  }
 }
 const aggregate=spans.map(groupSpan=>{
  const rows=results.filter(r=>r.groupSpan===groupSpan),all=unique.get(groupSpan);
  const sum=f=>rows.reduce((s,r)=>s+f(r),0),histogram={};
  for(const r of rows)for(const [d,v] of Object.entries(r.histogram))histogram[d]=(histogram[d]??0)+v;
  const elapsedMs=sum(r=>r.elapsedMs),attempted=sum(r=>r.attempted),solved=sum(r=>r.counts.solved??0),assets=sum(r=>r.summary.newAssets);
  return {groupSpan,elapsedMs,attempted,solved,assets,assetsPerSecond:assets*1000/elapsedMs,uniqueAssetsAcrossSeeds:all.assets.size,uniqueAssetsPerSecond:all.assets.size*1000/elapsedMs,shapeCompositions:all.shapes.size,geometries:all.geometries.size,histogram,packingFailed:sum(r=>r.packingFailed),dbBytes:sum(r=>r.dbBytes),expanded:sum(r=>r.summary.expanded),exactHits:sum(r=>r.summary.exactHits),memoHits:sum(r=>r.summary.memoHits),dbReads:sum(r=>r.summary.dbReads)};
 });
 const result={version:1,platform:process.platform,node:process.version,seeds,count,spans,scope:'Different candidate pools per policy, fresh DB per seed and span. Timed generation includes Node startup and DB writes; export/audit excluded. Diversity is measured among saved assets. Histogram counts per-run assets, may include cross-seed duplicates. Single run per seed/policy, not an isolated ordering effect.',results,aggregate};
 console.log(JSON.stringify({aggregate}));
 if(output)writeFileSync(output,JSON.stringify(result,null,2)+'\n');
}finally{rmSync(dir,{recursive:true,force:true});}

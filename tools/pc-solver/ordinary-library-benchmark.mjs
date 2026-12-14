// Real SQLite end-to-end benchmark, same roots within each setting.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,statSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {encodeOrdinaryAsset} from './ordinary-cache.mjs';
const count=Number(process.argv[2]??16),output=process.argv[3];
if(!Number.isSafeInteger(count)||count<1||count>1000)throw Error('invalid benchmark count');
const dir=mkdtempSync(join(tmpdir(),'ordinary-db-bench-')),results=[];
function run(script,args){
 const start=performance.now(),p=spawnSync(process.execPath,[fileURLToPath(new URL(script,import.meta.url)),...args],{encoding:'utf8',maxBuffer:64*1024*1024});
 if(p.status!==0)throw Error(p.stderr||p.error||p.stdout);
 return {ms:performance.now()-start,rows:p.stdout.trim().split('\n').filter(Boolean).map(x=>JSON.parse(x))};
}
try{
 for(const groupSpan of [1,4]){
  const baseline=new Map();
  for(const mode of ['raw','grouped','grouped-memo']){
   const dbPath=join(dir,groupSpan+'-'+mode+'.sqlite'),script=mode==='raw'?'./ordinary-library-cli.mjs':'./ordinary-group-library-cli.mjs';
   const args=['--db',dbPath,'--count',String(count),'--pairs','8','--cap','3000','--maxMoves','16','--learnBounds','0','--groupSpan',String(groupSpan)];
   if(mode==='grouped')args.push('--memoGroups','0','--memoLimit','0');
   const first=run(script,args),summary=first.rows.at(-1).summary;
   assert.equal(summary.generated,count);
   const resumed=run(script,args).rows.at(-1).summary;
   assert.equal(resumed.generated,0);assert.equal(resumed.reused,count);assert.equal(resumed.totalAssets,summary.totalAssets);assert.equal(resumed.totalDistances,summary.totalDistances);
   const rows=run(script,['--db',dbPath,'--exportLimit',String(count*8)]).rows;
   const map=new Map();for(const a of rows){const k=encodeOrdinaryAsset(a.stage,a.path).key;assert.ok(!map.has(k));map.set(k,a.shortest);}
   assert.equal(map.size,summary.totalAssets);
   if(mode==='raw')for(const [k,d] of map)baseline.set(k,d);else assert.deepEqual(map,baseline);
   const db=new DatabaseSync(dbPath,{readOnly:true});assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');db.close();
   const row={groupSpan,mode,elapsedMs:Math.round(first.ms),dbBytes:statSync(dbPath).size,summary,resume:resumed.reused,integrity:'ok'};
   results.push(row);console.log(JSON.stringify(row));
  }
 }
 const result={version:1,count,platform:process.platform,node:process.version,scope:'same candidates per groupSpan; elapsed includes Node startup and DB writes; single run, no cold-cache guarantee',results};
 if(output)writeFileSync(output,JSON.stringify(result,null,2)+'\n');
}finally{rmSync(dir,{recursive:true,force:true});}

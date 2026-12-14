// Compare point-query memo against bounded complete-class snapshots.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {encodeOrdinaryAsset} from './ordinary-cache.mjs';
const count=Number(process.argv[2]??32),output=process.argv[3];
if(!Number.isSafeInteger(count)||count<8||count>256)throw Error('bad count');
const dir=mkdtempSync(join(tmpdir(),'ordinary-memo-')),cli=fileURLToPath(new URL('./ordinary-group-library-cli.mjs',import.meta.url));
const modes=[{name:'point',groups:4,limit:20000,preload:0},{name:'snapshot',groups:4,limit:20000,preload:1},{name:'snapshot-small',groups:4,limit:8,preload:1},{name:'snapshot-wide',groups:16,limit:20000,preload:1}];
const results=[];
function run(args){
 const start=performance.now(),p=spawnSync(process.execPath,[cli,...args],{encoding:'utf8',maxBuffer:64*1024*1024});
 if(p.status!==0)throw Error(p.stderr||p.error||p.stdout);
 return {ms:performance.now()-start,rows:p.stdout.trim().split('\n').filter(Boolean).map(x=>JSON.parse(x))};
}
try{
 for(const groupSpan of [1,8]){
  const baseline=[];
  for(const m of modes){
   const dbPath=join(dir,groupSpan+'-'+m.name+'.sqlite');
   for(const [batch,seed] of [34121,34122].entries()){
    const args=['--db',dbPath,'--count',String(count),'--seed',String(seed),'--pairs','8','--cap','3000','--maxMoves','16','--groupSpan',String(groupSpan),'--memoGroups',String(m.groups),'--memoLimit',String(m.limit),'--memoPreload',String(m.preload)];
    const first=run(args),summary=first.rows.at(-1).summary;
    assert.equal(summary.generated,count);
    const assets=new Map();
    for(const a of run(['--db',dbPath,'--exportLimit',String(count*8*2)]).rows){
     const b=encodeOrdinaryAsset(a.stage,a.path);assert.equal(a.shortest,a.path.length);
     assert.ok(!assets.has(b.key));assets.set(b.key,a.shortest);
    }
    assert.equal(assets.size,summary.totalAssets);
    const db=new DatabaseSync(dbPath,{readOnly:true});
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    // Exact persistent cache contents must match independently of the memo.
    const distances=db.prepare('SELECT c.header,d.k,d.d,d.action FROM distances d JOIN classes c ON c.id=d.g ORDER BY c.header,d.k').all().map(r=>[Buffer.from(r.header).toString('hex'),Buffer.from(r.k).toString('hex'),r.d,r.action]);
    db.close();
    const proof={assets,distances,layouts:first.rows.slice(0,-1)};
    if(m.name==='point')baseline.push(proof);else assert.deepEqual(proof,baseline[batch]);
    const row={groupSpan,mode:m.name,batch,seed,elapsedMs:Math.round(first.ms),dbBytes:statSync(dbPath).size,summary};
    results.push(row);console.log(JSON.stringify(row));
   }
  }
 }
 assert.ok(results.some(r=>r.mode==='snapshot-small'&&r.summary.preloadOverflow>0),'overflow path not exercised');
 assert.ok(results.some(r=>r.mode==='snapshot'&&r.summary.completeMisses>0),'complete miss not exercised');
 const result={version:1,platform:process.platform,node:process.version,count,scope:'Identical candidates per span, two seeds appended to one DB, separate processes. Timed generation includes startup and writes; export/audit excluded. Single run per setting.',results};
 if(output)writeFileSync(output,JSON.stringify(result,null,2)+'\n');
}finally{rmSync(dir,{recursive:true,force:true});}

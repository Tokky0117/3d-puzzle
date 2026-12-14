// Historical import, proof replay, duplicate and atomic rollback regression.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {encodeOrdinaryAsset} from './ordinary-cache.mjs';
const cli=fileURLToPath(new URL('./ordinary-group-library-cli.mjs',import.meta.url));
const files=['ordinary-assets-smoke-v1.json','ordinary-assets-008-019-v1.json','ordinary-assets-020-039-v1.json'].map(f=>fileURLToPath(new URL('./joint-trials/'+f,import.meta.url)));
const expected=new Map();
for(const file of files)for(const l of JSON.parse(readFileSync(file,'utf8')).rows)for(const a of l.assets){
 const b=encodeOrdinaryAsset(a.stage,a.proof.path);assert.ok(!expected.has(b.key));expected.set(b.key,{id:a.id,shortest:a.shortest,qualityStatus:a.quality.status});
}
assert.equal(expected.size,122);
const dir=mkdtempSync(join(tmpdir(),'ordinary-import-'));
function run(db,args,fail=false){
 const p=spawnSync(process.execPath,[cli,'--db',db,...args],{encoding:'utf8',maxBuffer:64*1024*1024});
 if(fail){assert.notEqual(p.status,0);assert.match(p.stderr,/invalid historical asset/);return;}
 assert.equal(p.status,0,p.stderr||p.error?.message||p.stdout);
 return p.stdout.trim().split('\n').filter(Boolean).map(x=>JSON.parse(x));
}
function inspect(path){
 const db=new DatabaseSync(path,{readOnly:true});
 try{
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  return Object.fromEntries(['assets','distances','classes','layouts'].map(t=>[t,db.prepare('SELECT count(*) AS n FROM '+t).get().n]));
 }finally{db.close();}
}
try{
 const db=join(dir,'import.sqlite'),args=files.flatMap(f=>['--importFile',f]);
 const first=run(db,args)[0].importSummary;
 assert.equal(first.imported,122);assert.equal(first.reproved,122);assert.equal(first.duplicates,0);assert.ok(first.totalDistances>=122);
 const before=inspect(db);assert.equal(before.layouts,0);
 const actual=new Map();
 for(const a of run(db,['--exportLimit','122'])){
  const b=encodeOrdinaryAsset(a.stage,a.path);assert.ok(!actual.has(b.key));
  actual.set(b.key,{id:a.origin.id,shortest:a.shortest,qualityStatus:a.origin.qualityStatus});
  assert.match(a.origin.sourceSha256,/^[0-9a-f]{64}$/);
 }
 assert.deepEqual(actual,expected);
 const second=run(db,args)[0].importSummary;
 assert.equal(second.imported,0);assert.equal(second.duplicates,122);assert.equal(second.reproved,122);assert.deepEqual(inspect(db),before);
 const bad=join(dir,'bad.json'),data=JSON.parse(readFileSync(files[1],'utf8'));
 data.rows.find(l=>l.assets.length).assets[0].shortest++;
 writeFileSync(bad,JSON.stringify(data));
 const rollback=join(dir,'rollback.sqlite');
 run(rollback,['--importFile',files[0],'--importFile',bad],true);
 assert.deepEqual(inspect(rollback),{assets:0,distances:0,classes:0,layouts:0});
 const result={version:1,import:first,repeat:second,dbBytes:statSync(db).size,qualityAccepted:[...actual.values()].filter(a=>a.qualityStatus==='accepted').length,rollback:'ok',integrity:'ok'};
 console.log(JSON.stringify(result));
 if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(result,null,2)+'\n');
}finally{rmSync(dir,{recursive:true,force:true});}

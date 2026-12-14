// Real abrupt termination, before and after a SQLite transaction commits.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
const cli=fileURLToPath(new URL('./ordinary-group-library-cli.mjs',import.meta.url));
const hook=new URL('./ordinary-recovery-hook.mjs',import.meta.url).href;
const dir=mkdtempSync(join(tmpdir(),'ordinary-recovery-'));
const total=16,target=6,results=[];
const opts=['--seed','34121','--pairs','8','--cap','3000','--maxMoves','16'];
function args(path,count){return ['--db',path,'--count',String(count),...opts];}
function run(path,count){
 const p=spawnSync(process.execPath,[cli,...args(path,count)],{encoding:'utf8',maxBuffer:64*1024*1024});
 assert.equal(p.status,0,p.stderr||p.error?.message||p.stdout);
 return JSON.parse(p.stdout.trim().split('\n').at(-1)).summary;
}
function snapshot(path){
 const db=new DatabaseSync(path);
 try{
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  const tables={
   metadata:'SELECT k,v FROM metadata ORDER BY k',
   classes:'SELECT id,hex(header) AS h,hex(example) AS e FROM classes ORDER BY id',
   assets:'SELECT g,hex(k) AS k,hex(path) AS path,shortest,origin FROM assets ORDER BY g,k',
   distances:'SELECT g,hex(k) AS k,d,action FROM distances ORDER BY g,k',
   layouts:'SELECT run,idx,summary FROM layouts ORDER BY run,idx',
   pending:'SELECT g,hex(k) AS k,max_moves,cap,origin FROM pending ORDER BY g,k,max_moves'
  };
  return Object.fromEntries(Object.entries(tables).map(([k,q])=>[k,db.prepare(q).all()]));
 }finally{db.close();}
}
function killAt(path,phase){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,['--import',hook,cli,...args(path,total)],{
   env:{...process.env,ORDINARY_RECOVERY_PHASE:phase,ORDINARY_RECOVERY_COMMIT:String(target)},
   stdio:['ignore','pipe','pipe']
  });
  let stderr='',ready=false,killed=false;
  child.stdout.resume();
  const timer=setTimeout(()=>{child.kill('SIGKILL');reject(Error('recovery marker timeout: '+stderr));},20000);
  child.stderr.on('data',chunk=>{
   stderr+=chunk.toString();
   if(!ready&&stderr.includes('ORDINARY_RECOVERY_READY '+phase+' '+target+'\n')){
    ready=true;killed=child.kill('SIGKILL');
   }
  });
  child.on('error',e=>{clearTimeout(timer);reject(e);});
  child.on('close',(code,signal)=>{
   clearTimeout(timer);
   try{assert.ok(ready&&killed,'child not killed at marker: '+stderr);assert.notEqual(code,0);assert.equal(signal,'SIGKILL');resolve({signal});}
   catch(e){reject(e);}
  });
 });
}
try{
 const baseline=join(dir,'full.sqlite');
 const expected=run(baseline,total),full=snapshot(baseline);
 assert.equal(expected.generated,total);
 for(const phase of ['before','after']){
  const committed=phase==='before'?target-1:target;
  const prefix=join(dir,'prefix-'+phase+'.sqlite'),path=join(dir,'crash-'+phase+'.sqlite');
  run(prefix,committed);
  const expectedPrefix=snapshot(prefix);
  assert.equal(expectedPrefix.layouts.length,committed);
  const termination=await killAt(path,phase);
  const recovered=snapshot(path);
  assert.deepEqual(recovered,expectedPrefix);
  const resumed=run(path,total);
  assert.equal(resumed.reused,committed);assert.equal(resumed.generated,total-committed);
  assert.deepEqual(snapshot(path),full);
  const repeat=run(path,total);
  assert.equal(repeat.reused,total);assert.equal(repeat.generated,0);
  assert.deepEqual(snapshot(path),full);
  const row={phase,termination,committedBeforeResume:committed,assetsBeforeResume:recovered.assets.length,distancesBeforeResume:recovered.distances.length,resumed:resumed.generated,finalAssets:full.assets.length,finalDistances:full.distances.length,integrity:'ok',exactDatabaseMatch:true};
  results.push(row);console.log(JSON.stringify(row));
 }
 if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify({version:1,platform:process.platform,total,target,results},null,2)+'\n');
}finally{rmSync(dir,{recursive:true,force:true});}

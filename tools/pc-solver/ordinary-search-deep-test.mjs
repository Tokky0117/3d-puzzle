// Prove a historical 14-move fixture beyond the obsolete 12-move limit,
// kill the persistent search at real commit boundaries, merge proven assets,
// and compare guided proposals by shortest distance (not witness length).
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {generateLayout} from './ordinary-assets.mjs';
import {encodeOrdinaryAsset,ordinaryBinaryKey} from './ordinary-cache.mjs';
import {officialWitness} from './ordinary-search-kernel.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
import {openSearch} from './ordinary-persistent-search.mjs';
import {reverseConstruct} from './ordinary-reverse-construction.mjs';
import {mergeProven} from './ordinary-search-merge.mjs';
const game=createNaturalGame(),dir=mkdtempSync(join(tmpdir(),'ordinary-deep-'));
const cli=fileURLToPath(new URL('./ordinary-search-pc.mjs',import.meta.url)),oldCli=fileURLToPath(new URL('./ordinary-group-library-cli.mjs',import.meta.url)),hook=new URL('./ordinary-recovery-hook.mjs',import.meta.url).href;
const historical=['ordinary-assets-smoke-v1.json','ordinary-assets-008-019-v1.json','ordinary-assets-020-039-v1.json'].flatMap(f=>JSON.parse(readFileSync(new URL('./joint-trials/'+f,import.meta.url),'utf8')).rows.flatMap(r=>r.assets)).sort((a,b)=>b.shortest-a.shortest);
const seed=historical[0];assert.equal(seed.shortest,14);
function codes(a){const x=encodeOrdinaryAsset(a.stage,a.proof.path),b=Buffer.from(x.bytes);return {root:x.key,witness:Array.from({length:b.length/2},(_,i)=>b.readUInt16LE(i*2))};}
const fixture=codes(seed);
function init(path){const s=openSearch(path);assert.ok(s.enqueue(fixture.root,{fixture:seed.id},fixture.witness));s.close();}
function snapshot(path){const s=openSearch(path);try{assert.equal(s.db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');return {status:s.status(),jobs:s.db.prepare('SELECT * FROM jobs ORDER BY id').all(),nodes:s.db.prepare('SELECT * FROM nodes ORDER BY job,k').all()};}finally{s.close();}}
function killAt(path,phase){return new Promise((resolve,reject)=>{
 const p=spawn(process.execPath,['--import',hook,cli,'work','--db',path,'--memoryNodes',process.env.ORDINARY_TEST_MEMORY_NODES??'0','--budget','1','--slices','4','--minFreeMB','0'],{env:{...process.env,ORDINARY_RECOVERY_PHASE:phase,ORDINARY_RECOVERY_COMMIT:'2'},stdio:['ignore','pipe','pipe']});
 let stderr='',ready=false,killed=false;p.stdout.resume();
 const timer=setTimeout(()=>{p.kill('SIGKILL');reject(Error('marker timeout '+stderr));},60000);
 p.stderr.on('data',c=>{stderr+=c.toString();if(!ready&&stderr.includes('ORDINARY_RECOVERY_READY '+phase+' 2\n')){ready=true;killed=p.kill('SIGKILL');}});
 p.on('error',e=>{clearTimeout(timer);reject(e);});p.on('close',(code,signal)=>{clearTimeout(timer);try{assert.ok(ready&&killed,stderr);assert.notEqual(code,0);assert.equal(signal,'SIGKILL');resolve(signal);}catch(e){reject(e);}});
});}
function finish(path){const s=openSearch(path);try{let slices=0,r;while(slices++<500&&(r=s.slice(128))){}assert.ok(slices<500);const assets=[...s.exportSolved()];assert.equal(assets.length,1);assert.equal(assets[0].shortest,14);assert.equal(s.status().nodes,0);assert.equal(s.db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');return {expanded:s.status().jobs[0].expanded,shortest:assets[0].shortest,slices};}finally{s.close();}}
function summarize(roots){let solved=0,limited=0,unsolvable=0,long8=0,long12=0,long14=0,max=0,slides=0,participants=0;const start=performance.now();for(const k of new Set(roots)){
 const r=solveCompact(k,{budget:20000});
 if(r.status==='incomplete'){limited++;continue;}if(r.status==='unsolvable'){unsolvable++;continue;}
 solved++;max=Math.max(max,r.shortest);if(r.shortest>=8)long8++;if(r.shortest>=12)long12++;if(r.shortest>=14)long14++;
 const v=officialWitness(k,r.codes),moves=v.path.filter(a=>a.kind==='move');slides+=moves.length;participants+=new Set(moves.map(a=>a.i)).size;
 }return {proposed:roots.length,unique:new Set(roots).size,solved,limited,unsolvable,long8,long12,long14,max,meanWitnessSlides:solved?slides/solved:0,meanWitnessParticipants:solved?participants/solved:0,ms:Math.round(performance.now()-start)};}
try{
 const proof=solveCompact(fixture.root,{budget:100000});assert.equal(proof.status,'solved');assert.equal(proof.shortest,14);
 const baseline=join(dir,'baseline.sqlite');init(baseline);let s=openSearch(baseline);
 assert.equal(s.slice(1).status,'witness-unproved');s.close();const prefix1=snapshot(baseline);
 s=openSearch(baseline);assert.equal(s.slice(1).status,'witness-unproved');s.close();const prefix2=snapshot(baseline);
 const uninterrupted=finish(baseline),crashes=[];
 for(const phase of ['before','after']){const p=join(dir,phase+'.sqlite');init(p);const signal=await killAt(p,phase);assert.deepEqual(snapshot(p),phase==='before'?prefix1:prefix2);const final=finish(p);assert.equal(final.expanded,uninterrupted.expanded);crashes.push({phase,signal,final});}
 const catalogue=join(dir,'v2.sqlite'),p=spawnSync(process.execPath,[oldCli,'--db',catalogue,'--count','1','--pairs','1','--cap','32','--maxMoves','1'],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);
 assert.throws(()=>mergeProven(baseline,catalogue),/stop every/);
 const merge=mergeProven(baseline,catalogue,{stopped:true}),repeat=mergeProven(baseline,catalogue,{stopped:true});
 assert.equal(merge.inserted,1);assert.equal(merge.integrity,'ok');assert.equal(repeat.inserted,0);assert.equal(repeat.duplicates,1);
 const exported=spawnSync(process.execPath,[oldCli,'--db',catalogue,'--exportLimit','100'],{encoding:'utf8'});assert.equal(exported.status,0,exported.stderr);
 assert.ok(exported.stdout.trim().split('\n').map(JSON.parse).some(a=>a.shortest===14&&ordinaryBinaryKey(game.initial(a.stage))===fixture.root));
 const guided=[];
 for(const steps of [1,2,4,12]){
  const roots=[];
  for(const a of historical.slice(0,3)){const f=codes(a);for(let i=0;i<4;i++){const r=reverseConstruct(f.root,f.witness,{seed:34123+i,steps});if(r.addedSteps)roots.push(r.root);}}
  guided.push({steps,...summarize(roots)});
 }
 const random=[];for(let i=0;i<6;i++)generateLayout(i,{n:4,seed:34123,pairs:2,qualityCap:0},s=>{random.push(ordinaryBinaryKey(s));return {status:'limit',path:[],visited:0};});
 const result={fixture:seed.id,proof:{shortest:proof.shortest,expanded:proof.expanded},uninterrupted,crashes,merge,repeat,guided,random:summarize(random)};
 console.log(JSON.stringify(result));if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(result,null,2)+'\n');
}finally{rmSync(dir,{recursive:true,force:true});}

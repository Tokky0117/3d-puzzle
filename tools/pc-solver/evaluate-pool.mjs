// Read-only offline review of approved and retained solvable stages.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {qualityProfile} from './natural-quality.mjs';
import {profile} from './natural-difficulty.mjs';
import {scaledLevel} from './vendor/gamefactory/quality.mjs';

const [input,...extra]=process.argv.slice(2);
if(!input||extra.length)throw Error('Usage: node tools/pc-solver/evaluate-pool.mjs <generation directory or stage JSON>');
const calibration=JSON.parse(readFileSync(new URL('./natural-difficulty-v1.json',import.meta.url),'utf8'));
function files(folder){
 const entries=readdirSync(folder,{withFileTypes:true});
 const out=entries.filter(e=>e.isFile()&&/^stage-\d+\.json$/.test(e.name)).map(e=>join(folder,e.name));
 const pool=entries.find(e=>e.isDirectory()&&e.name==='pool');
 if(pool)for(const e of readdirSync(join(folder,'pool'),{withFileTypes:true})){
  if(e.isFile()&&/^candidate-\d+\.json$/.test(e.name))out.push(join(folder,'pool',e.name));
 }
 if(entries.some(e=>e.isDirectory()&&e.name==='workers')){
  for(const e of readdirSync(join(folder,'workers'),{withFileTypes:true})){
   if(e.isDirectory()&&/^\d+$/.test(e.name))out.push(...files(join(folder,'workers',e.name)));
  }
 }
 return out;
}
const source=resolve(input);
const paths=statSync(source).isDirectory()?files(source):[source];
const stages=new Map();
for(const file of paths.sort()){
 const record=JSON.parse(readFileSync(file,'utf8'));
 const pooled=record.format==='candidate-pool-v1';
 assert.ok(record.stage_id&&record.stage&&Array.isArray(record.path));
 const certified=pooled?record.proof_status==='shortest-verified':record.search.status==='solved';
 if(certified)assert.equal(record.path.length,record.shortest);
 else assert.equal(record.shortest,null);
 const quality=qualityProfile(record.stage,record.path);
 let difficulty=null;
 if(certified){
  const metrics=profile(record.stage,record.path);
  difficulty={...metrics,draftLevel:scaledLevel(metrics.score,calibration.referenceScore)};
 }
 const entry={source:file,stage_id:record.stage_id,geometry:{n:record.stage.n,layers:record.stage.layers.length},
  sourceType:pooled?'retained-candidate':'accepted-generation-result',
  proofStatus:certified?'shortest-verified-by-python':'feasible-only',
  shortest:certified?record.shortest:null,witnessLength:record.path.length,
  necessaryEvents:pooled?record.necessary_events:record.proofs.map(p=>p.event),
  rejectionReason:pooled?record.rejection_reason:null,
  publicationStatus:'not-approved-for-publication',difficulty,quality};
 const old=stages.get(entry.stage_id);
 // Prefer a proven shortest witness, and then an accepted generation record.
 const rank=e=>Number(e.shortest!==null)*2+Number(e.sourceType==='accepted-generation-result');
 if(!old||rank(entry)>rank(old))stages.set(entry.stage_id,entry);
}
console.log(JSON.stringify({format:'candidate-quality-review-v1',calibration:'uncalibrated-human-quality',
 recordsRead:paths.length,uniqueStages:stages.size,stages:[...stages.values()]},null,2));

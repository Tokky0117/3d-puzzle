// Quality assessment is separate from the Python production engine.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {profile} from './natural-difficulty.mjs';
import {scaledLevel} from './vendor/gamefactory/quality.mjs';

const [file]=process.argv.slice(2);
if(!file)throw Error('Usage: node tools/pc-solver/evaluate-generated.mjs stage-0001.json');
const report=JSON.parse(readFileSync(file,'utf8'));
const calibration=JSON.parse(readFileSync(new URL('./natural-difficulty-v1.json',import.meta.url),'utf8'));
const {stage,path,shortest,proofs,search,conditions}=report;
assert.ok(search.status==='solved'&&path.length===shortest);
assert.deepEqual(proofs.map(p=>p.event),conditions.required_events);
const game=createNaturalGame();
let s=game.initial(stage);
const events=new Set();
for(const a of path){
 const next=game.apply(s,a);
 assert.ok(next&&!next.state.failed);
 for(const e of next.events)events.add(e.kind);
 for(const e of next.proofEvents)events.add(e);
 s=next.state;
}
assert.ok(s.clear);
for(const p of proofs){
 assert.ok(events.has(p.event));
 assert.equal(p.maxMoves,shortest);
 assert.equal(p.without.status,'no-solution-within-depth');
}
const metrics=profile(stage,path);
console.log(JSON.stringify({
 source:file,stage_id:report.stage_id,geometry:{n:stage.n,layers:stage.layers.length},
 witness:'verified-by-existing-js',optimality:'python-certificate-not-independently-rerun',
 requiredEvents:proofs.map(p=>p.event),...metrics,
 draftLevel:scaledLevel(metrics.score,calibration.referenceScore),
 humanQuality:'not-evaluated'
},null,2));

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {interactionAudit} from './interaction-audit.mjs';
const read=n=>JSON.parse(readFileSync(new URL('./joint-trials/'+n,import.meta.url),'utf8'));
const selected=read('4x4-b3-selected.json').selected;
const expected=read('4x4-b3-interaction-v1.json').rows;
assert.equal(selected.length,9);
for(const [i,p] of selected.entries()){
 const depth=p.proof.normal.path.length;
 const r=interactionAudit(p.stage,depth,p.required);
 assert.deepEqual({id:p.id,group:p.group,...r},expected[i]);
 assert.equal(r.depth,depth);
 assert(r.effects.every(e=>e.mandatory));
 assert(r.exits.every(e=>e.mandatory));
 assert.equal(interactionAudit(p.stage,depth,p.required,1).status,'incomplete');
}
assert.equal(interactionAudit(selected[1].stage,12,selected[1].required).depth,9);
assert.equal(expected[4].effects[0].firstStep,13);
assert.equal(expected[4].effects[0].lastFirstStep,13);
assert.equal(expected[7].exits[1].minSlidesThroughFirst,1);
console.log('Interaction audit: all nine shortest-path graphs, mandatory milestones and bounded outcomes verified');

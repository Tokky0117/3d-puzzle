// Same exact states, same successor set, no different search-budget units.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {generateLayout} from './ordinary-assets.mjs';
import {ordinaryBinaryKey} from './ordinary-cache.mjs';
import {successors,stageFromKey,actionCode} from './ordinary-search-kernel.mjs';
const game=createNaturalGame(),n=Number(process.argv[2]??12),ranges={4:[3,5],6:[5,9],9:[13,20],12:[23,36]};
assert.ok(ranges[n]);
const [minPieces,maxPieces]=ranges[n],roots=[];
for(let i=0;i<4;i++)generateLayout(i,{n,seed:34123,minPieces,maxPieces,pairs:2,qualityCap:0},s=>{roots.push(ordinaryBinaryKey(s));return {status:'limit',path:[],visited:0};});
const keys=[],seen=new Set();
for(const root of roots){const q=[root];if(seen.has(root))continue;seen.add(root);
 for(let i=0;i<q.length&&i<32;i++){
  keys.push(q[i]);for(const t of successors(q[i]))if(!t.clear&&!seen.has(t.k)&&q.length<32){seen.add(t.k);q.push(t.k);}
 }
}
const states=keys.map(k=>game.initial(stageFromKey(k)));
const official=s=>game.actions(s).map(a=>{const t=game.apply(s,a).state;return {action:actionCode(s,a),k:ordinaryBinaryKey(t),clear:t.clear};});
const canon=a=>a.sort((x,y)=>x.action-y.action);
let edges=0;
for(let i=0;i<keys.length;i++){const a=canon(official(states[i])),b=canon(successors(keys[i]));assert.deepEqual(b,a);edges+=a.length;}
function time(mode){const t=performance.now();let count=0,check=0;
 if(mode==='official')for(const s of states)for(const x of official(s)){count++;check+=x.k.length+x.action;}
 else for(const k of keys)for(const x of successors(k)){count++;check+=x.k.length+x.action;}
 assert.equal(count,edges);return {ms:performance.now()-t,count,check};
}
const rows=[];
for(let r=0;r<3;r++){const order=r%2?['compact','official']:['official','compact'],v={};for(const mode of order)v[mode]=time(mode);assert.equal(v.official.check,v.compact.check);rows.push(v);}
const med=mode=>rows.map(r=>r[mode].ms).sort((a,b)=>a-b)[1];
const result={n,states:keys.length,edges,officialMs:med('official'),compactMs:med('compact'),speedup:med('official')/med('compact'),rows};
console.log(JSON.stringify(result));if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify(result,null,2)+'\n');

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {solveOrdinaryLayers,transferProfile} from './ordinary-layer-compose.mjs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const game=createNaturalGame();
const read=name=>JSON.parse(readFileSync(new URL('./joint-trials/'+name,import.meta.url),'utf8'));
const two=read('ordinary-layer-compose-smoke-v1.json'),three=read('ordinary-layer-three-smoke-v1.json'),trade=read('ordinary-layer-tradeoff-v1.json');
function check(row,settings){
 const split=solveOrdinaryLayers(row.stage,{cap:settings.splitCap,maxMoves:settings.maxMoves});
 assert.deepEqual(split,row.split);
 const full=game.solve(game.initial(row.stage),settings.fullCap,{maxMoves:settings.fullDepth??settings.maxMoves});
 assert.deepEqual(full,row.full);
 if(full.status==='solved'){assert.equal(split.status,'solved');assert.equal(full.path.length,split.best.shortest);}
 if(full.status==='no-solution-within-depth')assert.equal(split.status,full.status);
}
for(const data of [two,three])for(const row of data.rows)check(row,data.settings);
for(const row of trade.selected){
 check(row,{splitCap:6000,fullCap:18000,maxMoves:24,fullDepth:row.split.best.shortest});
 const choices=row.split.profiles.find(p=>p.z===0).choices.filter(c=>c.total!==null);
 assert.ok(row.split.best.entries[0].moves>Math.min(...choices.map(c=>c.local)));
 assert.ok(choices.filter(c=>c.local<row.split.best.entries[0].moves).every(c=>c.total>row.split.best.shortest));
}
const tiny=solveOrdinaryLayers(two.rows[2].stage,{cap:1,maxMoves:18});assert.equal(tiny.status,'limit');
const layer={holes:[[0,0]],blocks:[],caves:[]};
assert.equal(transferProfile(4,layer,[0,0],{last:true}).exits[0].shortest,0);
assert.equal(transferProfile(4,layer,[0,0],{blocked:[[0,0]]}).settled[1],3);
assert.deepEqual(transferProfile(4,layer,[0,0],{blocked:[]}).exits[0].p,[0,0]);
assert.equal(transferProfile(4,{...layer,blocks:[{fixed:false,cells:[[0,0]]}]},[0,0],{last:true}).status,'blocked-entry');
console.log('ordinary layer composition: 13 comparisons; blocked/forced entry and limits');

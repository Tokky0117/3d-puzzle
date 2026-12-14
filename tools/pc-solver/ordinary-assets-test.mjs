import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assetSettings,generateLayout,replayAsset,stageKey} from './ordinary-assets.mjs';
const sample=JSON.parse(readFileSync(new URL('./joint-trials/ordinary-assets-smoke-v1.json',import.meta.url),'utf8'));
const keys=new Set();let solved=0,accepted=0;
for(const expected of sample.rows){
 const actual=generateLayout(expected.index,sample.settings);assert.deepEqual(actual,expected);
 for(const a of actual.assets){
  assert.equal(a.stage.layers.length,1);assert.equal(a.stage.waters.length+a.stage.stones.length+a.stage.winds.length+a.stage.layers[0].caves.length,0);
  assert.ok(a.stage.layers[0].blocks.every(b=>!b.fixed&&!b.ice&&!b.cells.some(p=>String(p)===String(a.stage.layers[0].holes[0]))));
  assert.notEqual(String(a.stage.ball.p),String(a.stage.layers[0].holes[0]));
  assert.equal(a.shortest,a.proof.path.length);assert.deepEqual(replayAsset(a.stage,a.proof.path),a.replay);assert.equal(stageKey(a.stage),a.key);assert.ok(!keys.has(a.key));keys.add(a.key);
  solved++;if(a.quality.status==='accepted')accepted++;
 }
}
assert.equal(solved,18);assert.equal(accepted,3);
assert.throws(()=>assetSettings({n:13}));assert.throws(()=>assetSettings({pairs:0}));
const tiny=generateLayout(0,{pairs:2,cap:1,qualityCap:0});assert.equal(tiny.assets.length,0);assert.equal(tiny.counts.limit,2);
console.log('ordinary assets smoke replay and deterministic generation passed');

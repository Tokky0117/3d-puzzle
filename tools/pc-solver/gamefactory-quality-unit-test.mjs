import assert from 'node:assert/strict';
import {choiceMetrics,weightedScore,scaledLevel,ratioCeiling} from './vendor/gamefactory/quality.mjs';
assert.deepEqual(choiceMetrics([]),{meanDistinctChoices:0,meanLog2Choices:0});
assert.deepEqual(choiceMetrics([0,1,2,4]),{meanDistinctChoices:1.75,meanLog2Choices:.75});
assert.throws(()=>choiceMetrics([-1]));assert.equal(weightedScore([[10,1],[4,.5],[3,2]]),18);
assert.equal(scaledLevel(18,9),200);assert.equal(scaledLevel(0,9),1);assert.throws(()=>scaledLevel(1,0));
assert.equal(ratioCeiling(11,13,10),15);assert.throws(()=>ratioCeiling(1,1,0));
console.log('GameFactory quality metrics: pass');

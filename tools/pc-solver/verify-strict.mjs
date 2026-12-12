import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import {generator} from '../layered-test/generator.mjs';
const src=JSON.parse(readFileSync(process.argv[2],'utf8'));
const result=JSON.parse(readFileSync(process.argv[3],'utf8'));
assert.equal(result.shortest,src.shortest);
const a=result.audit;
if(a.status==='counterexample'||a.status==='shorter-than-expected'){
  const detail=generator.audit(src.stage,a.counterexample);
  assert.equal(detail.clear,true);
  if(a.status==='counterexample'){
    assert.equal(a.counterexample.length,src.shortest);
    assert.ok(!detail.allHolesUsed||detail.supportedHoles.length>1);
  }else{assert.ok(a.counterexample.length<src.shortest);throw Error('stored shortest contradicted');}
  console.log('JS confirmed counterexample',JSON.stringify({unusedByBall:detail.unusedByBall,supportedHoles:detail.supportedHoles}));
}else if(a.status==='pass'){
  assert.ok(a.goals>0);
  console.log('Strict criterion verified by complete bounded Rust audit');
}else{
  assert.ok(['limit','shortest-unverified','no-optimal-goal'].includes(a.status));
  console.log('Strict criterion unknown',a.status);
}

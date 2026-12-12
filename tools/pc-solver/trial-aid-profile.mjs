// PC-only analysis of reachable stopping cells. No reward is assigned yet.
import {readFileSync} from 'node:fs';
import {makeEngine} from '../layered-test/engine.mjs';
import {trialStages} from '../layered-test/trial-stages.mjs';
import {floorPoint} from '../layered-test/hole-discovery.mjs';
const E=makeEngine(),rows=[];
for(const stage of trialStages){
 const report=JSON.parse(readFileSync(new URL('./'+stage.id+'.json',import.meta.url),'utf8'));
 let s=E.initialFormal(stage);const turns=Array(stage.layers.length).fill(0),stops=new Map(),transitions=[];
 const initial='0:'+stage.start.join(',');
 for(const [i,a] of report.witness.entries()){
  const r=E.tryAct(s,a);if(r.status!=='ok')throw Error('illegal witness '+stage.id);
  if(a.kind==='rotate')turns[a.z]=(turns[a.z]+a.d+4)%4;
  for(const f of r.frames)if(f.kind==='fall'||f.kind==='rise')transitions.push({afterMove:i+1,direction:f.kind==='fall'?'down':'up'});
  s=r.state;if(s.clear)continue;
  const z=s.ball.z,p=floorPoint(s.n,s.ball.p,turns[z]),key=z+':'+p.join(',');
  if(key!==initial&&!stops.has(key))stops.set(key,{z,p,firstStopMove:i+1});
 }
 if(!s.clear||s.moves!==report.shortest)throw Error('invalid certificate replay');
 rows.push({id:stage.id,shortest:report.shortest,stopCandidates:[...stops.values()],transitions,
  witnessWaterInserts:report.witness.filter(a=>a.kind==='insert').length});
}
console.log(JSON.stringify({status:'pass',scope:'one certified shortest witness per stage; no claims about all optimal paths or off-route cells',rows},null,2));

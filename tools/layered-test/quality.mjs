import {makeEngine} from './engine.mjs';
import {makeGenerator} from './generator.mjs';
import {makeAnalyzer} from './analyzer.mjs';
function makeQuality(makeEngine,makeGenerator,makeAnalyzer){
 const G=makeGenerator(makeEngine),A=makeAnalyzer(makeEngine,makeGenerator);
 // Tentative transparent rubric, not a calibrated human difficulty predictor.
 function difficulty(r,stage){
  if(!r.shortestExact||r.shortest===null)return null;
  const required=r.mandatoryShortest||[],components={moves:2*r.shortest,choicePressure:Math.round(4*(1-r.optimalFirstActions/Math.max(1,r.initialActions))),layers:2*(stage.layers.length-1),block:required.includes('move')?2:0,water:required.includes('insert')?3:0,rise:required.includes('rise')?3:0,multipleHoles:stage.layers.some(l=>l.holes.length>1)?2:0};
  const score=Object.values(components).reduce((a,b)=>a+b,0);
  return {score,components,tier:score<=8?'導入':score<=15?'初級':score<=23?'中級':'上級'};
 }
 function evaluate(stage,{cap=6000,pathCap=2000,requiredShortest=[],requireAllPaths=true,requireCompleteGraph=false,maxDeadRate=1}={}){
  if(!Number.isFinite(maxDeadRate)||maxDeadRate<0||maxDeadRate>1)throw Error('bad maxDeadRate');
  const r=A.analyze(stage,{cap,pathCap}),reasons=[];
  if(!r.shortestExact)reasons.push('shortest-unconfirmed');
  if(requireAllPaths&&(!r.pathAuditComplete||r.auditCounts.strict!==r.auditedPaths||r.auditedPaths===0))reasons.push('all-shortest-hole-audit');
  if(!requireAllPaths&&!r.strictExample)reasons.push('no-audited-valid-path');
  if(requiredShortest.some(k=>!r.mandatoryShortest?.includes(k)))reasons.push('mechanic-not-required-on-shortest');
  if(requireCompleteGraph&&!r.complete)reasons.push('incomplete-graph');
  // If a user requests a maximum <100%, do not accept an unknown rate.
  if(maxDeadRate<1&&(r.deadRate===null||r.deadRate>maxDeadRate))reasons.push('dead-rate-unconfirmed-or-exceeds');
  return {accepted:reasons.length===0,reasons,analysis:r,difficulty:difficulty(r,stage)};
 }
 function generate({generatorOptions={},qualityOptions={},count=1}={}){
  if(!Number.isInteger(count)||count<1)throw Error('invalid count');
  const batch=G.generate(generatorOptions),evaluated=batch.accepted.map(c=>({candidate:c,...evaluate(c.stage,qualityOptions)}));
  const accepted=evaluated.filter(x=>x.accepted).sort((a,b)=>(b.difficulty?.score??-1)-(a.difficulty?.score??-1)).slice(0,count);
  return {stats:batch.stats,evaluated,accepted};
 }
 return {difficulty,evaluate,generate};
}
const quality=makeQuality(makeEngine,makeGenerator,makeAnalyzer);
export {makeQuality,quality};

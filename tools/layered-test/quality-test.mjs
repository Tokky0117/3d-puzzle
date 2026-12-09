import {makeEngine,stages} from './engine.mjs';
import {makeGenerator} from './generator.mjs';
import {makeAnalyzer} from './analyzer.mjs';
import {makeQuality} from './quality.mjs';
import {readFileSync} from 'node:fs';
function test(makeEngine,makeGenerator,makeAnalyzer,makeQuality,stages,results){
 const E=makeEngine(),A=makeAnalyzer(makeEngine,makeGenerator),G=makeGenerator(makeEngine),Q=makeQuality(makeEngine,makeGenerator,makeAnalyzer);let count=0;const ok=(v,m)=>{if(!v)throw Error(m);count++;};
 // Independent enumerate all action sequences of the known shortest length (small cases).
 function brute(st,depth){let found=0,strict=0,featureSets=[];function rec(s,path,flags){if(s.clear){if(path.length===depth){found++;const a=G.audit(st,path);if(a.allHolesUsed&&a.supportedHoles.length<=1)strict++;featureSets.push(flags);}return;}if(path.length===depth)return;for(const a of E.actions(s)){const q=E.act(s,a);if(q)rec(q.state,[...path,a],new Set([...flags,a.kind,...q.frames.map(f=>f.kind==='goal'?'fall':f.kind)]));}}rec(E.initial(st),[],new Set());return {found,strict,mandatory:['rotate','move','insert','rise','fall'].filter(f=>featureSets.length&&featureSets.every(s=>s.has(f)))};}
 for(const i of [0,1,5,8,9]){const st=stages[i],r=results[i],b=brute(st,r.shortest);ok(String(b.found)===r.shortestPaths,'path count '+i);ok(b.strict===r.auditCounts.strict,'coverage '+i);ok(JSON.stringify(b.mandatory)===JSON.stringify(r.mandatoryShortest),'necessary '+i);}
 for(let i=0;i<stages.length;i++){const r=results[i];ok(r.solvable+r.dead+r.unknown===r.nonterminal,'state partition');ok(r.complete?r.unknown===0&&r.deadRate!==null:r.deadRate===null,'unknown rate');ok(r.difficulty.score===Object.values(r.difficulty.components).reduce((a,b)=>a+b,0),'difficulty arithmetic');const b=E.solve(E.initial(stages[i]));ok(b.status==='solved'&&b.path.length===r.shortest,'BFS consistency');}
 const cut=A.analyze(stages[9],{cap:1,pathCap:1});ok(!cut.shortestExact&&!cut.complete&&cut.deadRate===null&&cut.unknown===1,'cutoff correctly unknown');
 const partial=A.analyze(stages[1],{cap:1000,pathCap:1});ok(partial.shortestPaths==='6'&&!partial.pathAuditComplete&&partial.auditedPaths===1,'audit cap');
 ok(!Q.evaluate(stages[0],{requiredShortest:['insert']}).accepted,'reject absent mechanic');
 ok(!Q.evaluate(stages[9],{cap:100,maxDeadRate:0}).accepted,'reject unknown dead rate');
 const q=Q.evaluate(stages[0],{cap:100,requiredShortest:['rotate'],requireCompleteGraph:true,maxDeadRate:0});ok(q.accepted,'positive gate');
 return count;
}
const results=JSON.parse(readFileSync(new URL('./analysis-results.json',import.meta.url),'utf8'));
console.log('Quality assertions passed:',test(makeEngine,makeGenerator,makeAnalyzer,makeQuality,stages,results));

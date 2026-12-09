import {makeEngine} from './engine.mjs';
import {makeGenerator} from './generator.mjs';
function makeAnalyzer(makeEngine,makeGenerator){
 const E=makeEngine(),G=makeGenerator(makeEngine),features=['rotate','move','insert','rise','fall'];
 function analyze(stage,{cap=6000,pathCap=2000}={}){
  if(!Number.isInteger(cap)||cap<1||!Number.isInteger(pathCap)||pathCap<1)throw Error('invalid analysis limits');
  const root=E.initial(stage),nodes=[{s:root,d:0,edges:[],rev:[],open:false}],ids=new Map([[E.key(root),0]]);
  let shortest=null,edges=0,cycles=0,truncated=false;
  for(let i=0;i<nodes.length;i++){
   const n=nodes[i];if(n.s.clear){if(shortest===null)shortest=n.d;continue;}
   for(const a of E.actions(n.s)){
    const r=E.tryAct(n.s,a);if(r.status==='cycle'){cycles++;continue;}if(r.status!=='ok')continue;
    const k=E.key(r.state);let j=ids.get(k);
    if(j===undefined){if(nodes.length>=cap){n.open=true;truncated=true;continue;}j=nodes.length;ids.set(k,j);nodes.push({s:r.state,d:n.d+1,edges:[],rev:[],open:false});}
    const flags=features.filter(f=>a.kind===f||r.frames.some(x=>x.kind===f||(f==='fall'&&x.kind==='goal')));
    n.edges.push({j,a,flags});nodes[j].rev.push(i);edges++;
   }
  }
  const goals=nodes.map((n,i)=>n.s.clear?i:-1).filter(i=>i>=0),frontier=nodes.map((n,i)=>n.open?i:-1).filter(i=>i>=0);
  function backwards(seeds){const dist=new Map(seeds.map(i=>[i,0])),q=seeds.slice();for(let k=0;k<q.length;k++){const i=q[k];for(const p of nodes[i].rev)if(!dist.has(p)){dist.set(p,dist.get(i)+1);q.push(p);}}return dist;}
  const good=backwards(goals),maybe=backwards(frontier);
  const live=nodes.map((n,i)=>!n.s.clear?i:-1).filter(i=>i>=0);
  const dead=live.filter(i=>!good.has(i)&&!maybe.has(i)),unknown=live.filter(i=>!good.has(i)&&maybe.has(i)),solvable=live.length-dead.length-unknown.length;
  const complete=!truncated,firstOpen=frontier.reduce((m,i)=>Math.min(m,nodes[i].d),Infinity);
  // A missing successor at depth d cannot contribute to a solution of length <= d.
  const shortestExact=shortest!==null&&firstOpen>=shortest;
  const target=shortest===null?[]:goals.filter(i=>nodes[i].d===shortest);
  const on=new Set(target);
  for(let i=nodes.length-1;i>=0;i--)if(nodes[i].edges.some(e=>nodes[e.j].d===nodes[i].d+1&&on.has(e.j)))on.add(i);
  const next=i=>nodes[i].edges.filter(e=>on.has(e.j)&&nodes[e.j].d===nodes[i].d+1);
  let ways=Array(nodes.length).fill(0n);for(const i of target)ways[i]=1n;
  for(let i=nodes.length-1;i>=0;i--)if(!nodes[i].s.clear)for(const e of next(i))ways[i]+=ways[e.j];
  const mandatory=features.filter(f=>{const can=new Set(target);for(let i=nodes.length-1;i>=0;i--)if(next(i).some(e=>!e.flags.includes(f)&&can.has(e.j)))can.add(i);return ways[0]>0n&&!can.has(0);});
  const paths=[],auditCounts={allHoles:0,supportedLimit:0,strict:0};let example=null;
  function walk(i,path){if(paths.length>=pathCap)return;if(nodes[i].s.clear){const audit=G.audit(stage,path);paths.push(1);if(audit.allHolesUsed)auditCounts.allHoles++;if(audit.supportedHoles.length<=1)auditCounts.supportedLimit++;if(audit.allHolesUsed&&audit.supportedHoles.length<=1){auditCounts.strict++;if(!example)example=path.slice();}return;}for(const e of next(i)){walk(e.j,[...path,e.a]);if(paths.length>=pathCap)break;}}
  if(ways[0]>0n)walk(0,[]);
  const pathAuditComplete=shortestExact&&BigInt(paths.length)===ways[0];
  const best=next(0),initialActions=nodes[0].edges.length;
  // Complete graph: feature necessary for every solution, not merely shortest.
  function reachableWithout(f){let visited=new Set([0]),q=[0];for(let k=0;k<q.length;k++){const i=q[k];if(nodes[i].s.clear)return true;for(const e of nodes[i].edges)if(!e.flags.includes(f)&&!visited.has(e.j)){visited.add(e.j);q.push(e.j);}}return false;}
  const necessity=Object.fromEntries(features.map(f=>[f,reachableWithout(f)?'not-required':complete&&goals.length?'required':'unknown']));
  let branchSum=0,choices=0,forced=0;for(const i of on)if(!nodes[i].s.clear){const n=next(i).length;branchSum+=n;choices++;if(n===1)forced++;}
  return {name:stage.name,states:nodes.length,edges,complete,cycles,shortest,shortestExact,shortestPaths:ways[0].toString(),optimalFirstActions:best.length,initialActions,optimalDecisionStates:choices,forcedOptimalStates:forced,averageOptimalBranch:choices?branchSum/choices:null,mandatoryShortest:shortestExact?mandatory:null,necessity,nonterminal:live.length,solvable,dead:dead.length,unknown:unknown.length,deadRate:complete&&live.length?dead.length/live.length:null,auditedPaths:paths.length,pathAuditComplete,auditCounts,strictExample:example};
 }
 return {analyze};
}
const analyzer=makeAnalyzer(makeEngine,makeGenerator);
export {makeAnalyzer,analyzer};

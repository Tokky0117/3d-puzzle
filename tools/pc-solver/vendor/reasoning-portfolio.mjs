// Game-independent planning/portfolio utilities. Limits are unknown, not UNSAT.
export function boundedSearch(root,{key,goal,successors,cap=10000,maxDepth=Infinity}){
 const nodes=[{state:root,parent:-1,action:null,depth:0}],seen=new Set([key(root)]);
 let expanded=0,limited=false;
 for(let i=0;i<nodes.length;i++){
  const n=nodes[i];
  if(goal(n.state)){const path=[];let j=i;while(nodes[j].parent>=0){path.push(nodes[j].action);j=nodes[j].parent;}return {status:'solved',path:path.reverse(),depth:n.depth,visited:seen.size,expanded};}
  if(n.depth>=maxDepth)continue;
  expanded++;
  for(const {action,state} of successors(n.state)){
   const k=key(state);if(seen.has(k))continue;
   if(seen.size>=cap){limited=true;continue;}
   seen.add(k);nodes.push({state,parent:i,action,depth:n.depth+1});
  }
  if(limited)return {status:'incomplete',visited:seen.size,expanded};
 }
 return {status:Number.isFinite(maxDepth)?'no-solution-within-depth':'unsolvable',visited:seen.size,expanded};
}
// Each frame is an atomic observation, with occupied cell keys and owner IDs.
// Only a later frame may consume a vacancy; no inferred within-frame order.
export function vacancyDependencies(frames){
 const open=new Map(),edges=[];
 for(let i=1;i<frames.length;i++){
  const before=frames[i-1],after=frames[i];
  for(const [cell,owners] of Object.entries(after.cells)){
   if(Object.hasOwn(before.cells,cell))continue;
   if(open.has(cell)){const from=open.get(cell);
    edges.push({from:from.index,to:i,cell,removed:from.owners,entered:owners,
                evidence:'observed-vacancy-reuse'});
    open.delete(cell);
   }
  }
  for(const [cell,owners] of Object.entries(before.cells)){
   if(!Object.hasOwn(after.cells,cell))open.set(cell,{index:i,owners});
  }
 }
 return edges;
}
const distance=(a,b)=>{const A=new Set(a),B=new Set(b),u=new Set([...A,...B]);return u.size?1-[...A].filter(x=>B.has(x)).length/u.size:0;};
export function selectDiverse(items,count,{features,metrics,group}){
 // Prefer underrepresented groups, then Pareto-nondominated candidates,
 // then distance from already selected feature signatures. No learned weights.
 const selected=[],remaining=items.slice(),groups=new Map();
 const dominates=(a,b)=>{const x=metrics(a),y=metrics(b);return x.every((v,i)=>v>=y[i])&&x.some((v,i)=>v>y[i]);};
 while(remaining.length&&selected.length<count){
  const min=Math.min(...remaining.map(x=>groups.get(group(x))??0));
  const eligible=remaining.filter(x=>(groups.get(group(x))??0)===min);
  const front=eligible.filter(x=>!eligible.some(y=>x!==y&&dominates(y,x)));
  const novelty=x=>selected.length?Math.min(...selected.map(y=>distance(features(x),features(y)))):1;
  front.sort((a,b)=>novelty(b)-novelty(a)||metrics(b)[0]-metrics(a)[0]);
  const x=front[0];selected.push(x);remaining.splice(remaining.indexOf(x),1);
  groups.set(group(x),(groups.get(group(x))??0)+1);
 }
 return selected;
}

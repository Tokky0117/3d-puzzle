// Fast in-memory kernel for comparison; a limit is incomplete, never no-solution.
import {successors,lowerBound,officialWitness} from './ordinary-search-kernel.mjs';
export function solveCompact(root,{budget=Infinity,heuristic=true}={}){
 const nodes=new Map(),heap=[],h=k=>heuristic?lowerBound(k):0;
 const less=(a,b)=>a.f<b.f||a.f===b.f&&a.g>b.g;
 function push(x){let i=heap.length;heap.push(x);while(i){const p=(i-1)>>1;if(!less(x,heap[p]))break;heap[i]=heap[p];i=p;}heap[i]=x;}
 function pop(){const a=heap[0],v=heap.pop();if(heap.length){let i=0;while(i*2+1<heap.length){let j=i*2+1;if(j+1<heap.length&&less(heap[j+1],heap[j]))j++;if(!less(heap[j],v))break;heap[i]=heap[j];i=j;}heap[i]=v;}return a;}
 const start={k:root,g:0,f:h(root),parent:null,action:null};nodes.set(root,start);push(start);
 let expanded=0,best=null;
 function path(node,a){const out=[a];while(node.parent){out.push(node.action);node=node.parent;}return out.reverse();}
 while(heap.length){
  const x=pop();if(nodes.get(x.k)!==x)continue;
  if(best&&x.f>=best.length)break;
  if(expanded>=budget)return {status:'incomplete',expanded,visited:nodes.size,best:best?.length??null};
  expanded++;
  for(const t of successors(x.k)){
   if(t.clear){if(!best||x.g+1<best.length)best=path(x,t.action);continue;}
   const g=x.g+1,f=g+h(t.k);if(best&&f>=best.length||nodes.has(t.k)&&nodes.get(t.k).g<=g)continue;
   const y={k:t.k,g,f,parent:x,action:t.action};nodes.set(t.k,y);push(y);
  }
 }
 if(best){officialWitness(root,best);return {status:'solved',expanded,visited:nodes.size,shortest:best.length,codes:best};}
 return {status:'unsolvable',expanded,visited:nodes.size};
}

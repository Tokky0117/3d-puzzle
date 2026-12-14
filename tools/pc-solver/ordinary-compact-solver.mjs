// Fast in-memory kernel for comparison; a limit is incomplete, never no-solution.
import {successors,supportBound,lowerBound,officialWitness} from './ordinary-search-kernel.mjs';
export function solveCompact(root,{budget=Infinity,heuristic=true,resident=null,restore=null,checkpoint=null,capacity=Infinity,lookup=null,initialBest=null,trace=null}={}){
 const nodes=resident?.nodes??new Map(),heap=resident?.heap??[],h=k=>heuristic==='support'?supportBound(k):heuristic?lowerBound(k):0;
 const less=(a,b)=>a.f<b.f||a.f===b.f&&(a.g>b.g||a.g===b.g&&a.k<b.k);
 function push(x){let i=heap.length;heap.push(x);while(i){const p=(i-1)>>1;if(!less(x,heap[p]))break;heap[i]=heap[p];i=p;}heap[i]=x;}
 function pop(){const a=heap[0],v=heap.pop();if(heap.length){let i=0;while(i*2+1<heap.length){let j=i*2+1;if(j+1<heap.length&&less(heap[j+1],heap[j]))j++;if(!less(heap[j],v))break;heap[i]=heap[j];i=j;}heap[i]=v;}return a;}
 const dirty=new Set();
 let expanded=0,best=initialBest;
 if(!resident&&restore){
  for(const x of restore){nodes.set(x.k,x);if(!x.closed)push(x);}
 }else if(!resident){
  const start={k:root,g:0,f:h(root),parent:null,action:null};nodes.set(root,start);push(start);
 }
 function pause(){
  checkpoint?.(nodes,dirty,best,heap);
  return {status:'incomplete',expanded,visited:nodes.size,best:best?.length??null};
 }
 function path(node,a){const out=[a];while(node.parent!==null){out.push(node.action);node=nodes.get(node.parent);}return out.reverse();}
 while(heap.length){
  const x=pop();if(nodes.get(x.k)!==x)continue;
  if(best&&x.f>=best.length)break;
  if(expanded>=budget||nodes.size>=capacity){push(x);return pause();}
  expanded++;trace?.(x.k);
  if(checkpoint){x.closed=true;dirty.add(x.k);}
  const suffix=lookup?.(x.k);
  if(suffix){if(!best||x.g+suffix.length<best.length)best=path(x,suffix[0]).concat(suffix.slice(1));continue;}
  for(const t of successors(x.k)){
   if(t.clear){if(!best||x.g+1<best.length)best=path(x,t.action);continue;}
   const g=x.g+1;
   if(nodes.get(t.k)?.g<=g)continue;
   const f=g+h(t.k);if(best&&f>=best.length)continue;
   const y={k:t.k,g,f,parent:x.k,action:t.action};nodes.set(t.k,y);push(y);if(checkpoint)dirty.add(t.k);
  }
 }
 if(best){officialWitness(root,best);return {status:'solved',expanded,visited:nodes.size,shortest:best.length,codes:best};}
 return {status:'unsolvable',expanded,visited:nodes.size};
}

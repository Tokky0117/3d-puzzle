import {denseCandidatePool,evaluateDenseCandidate} from './dense-goal.mjs';
import {rankDensePool} from './candidate-knowledge.mjs';
// All candidates evaluated once, then compare fixed prefixes in each ordering.
// Time is a cost reconstruction, not two separately timed end-to-end runs.
export function compareKnowledge(settings,{budget=8,cap=2400,minimum=8,maximum=22,screen={},required=[]}={}){
 let start=Date.now();const pool=denseCandidatePool(settings),poolMs=Date.now()-start;
 start=Date.now();const ranked=rankDensePool(pool),rankMs=Date.now()-start;
 const records=[];
 for(const entry of ranked.slice().sort((a,b)=>a.index-b.index)){
  start=Date.now();const result=evaluateDenseCandidate(entry.candidate,{cap,minimum,maximum,screen,required,causal:true});
  records.push({id:entry.candidate.id,index:entry.index,knowledge:entry.knowledge,result,elapsedMs:Date.now()-start});
 }
 const byId=new Map(records.map(r=>[r.id,r]));
 const orderings={baseline:records.map(r=>r.id),knowledge:ranked.map(r=>r.candidate.id)};
 function summarize(order,extra){
  const prefix=order.slice(0,budget).map(id=>byId.get(id)),accepted=prefix.filter(r=>r.result.status==='accepted');
  const first=prefix.findIndex(r=>r.result.status==='accepted');
  const count={};for(const r of prefix)count[r.result.status]=(count[r.result.status]??0)+1;
  return {tested:prefix.length,accepted:accepted.length,firstAccepted:first<0?null:first+1,counts:count,
   acceptedIds:accepted.map(r=>r.id),shortest:accepted.map(r=>r.result.proof.path.length),
   primaryVisited:prefix.reduce((s,r)=>s+(r.result.proof?.visited??0),0),
   estimatedMs:poolMs+extra+prefix.reduce((s,r)=>s+r.elapsedMs,0),
   estimatedMsToFirst:first<0?null:poolMs+extra+prefix.slice(0,first+1).reduce((s,r)=>s+r.elapsedMs,0)};
 }
 return {version:'matched-pool-v1',settings:pool.settings,proofSettings:{budget,cap,minimum,maximum,screen,required},poolMs,rankMs,failures:pool.failures,orderings,
  baseline:summarize(orderings.baseline,0),knowledge:summarize(orderings.knowledge,rankMs),records};
}

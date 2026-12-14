import {denseCandidatePool,evaluateDenseCandidate} from './dense-goal.mjs';
import {proposeLayerOpenings} from './layer-openings.mjs';
import {openingDomains,stageOpeningCertificate} from './opening-bounds.mjs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const game=createNaturalGame();
export function compareOpeningDomains(settings,{budget=6000,minimum=settings.depth?Array(settings.depth).fill(2):[2],proofCap=8000,horizon=26,beam=4,maxGoals=1,required=[],allowOpenCells=false,waterPairs=false}={}){
 const pool=denseCandidatePool(settings),rows=[];
 const opts={horizon,beam,maxGoals,minimum:8,required,allowOpenCells,waterPairs};
 for(const c of pool.candidates){
  let t=Date.now();const domain=openingDomains(c.stage,{minimum,cap:1200}),domainMs=Date.now()-t;
  function arm(guided){
   const start=Date.now(),remaining=budget-(guided?domain.visited:0);
   const noDomain=guided&&domain.domains.some(x=>!x.length);
   const probe=remaining<1||noDomain?{status:noDomain?'empty-domain':'budget-exhausted',visited:0,proposals:[],levels:[]}:proposeLayerOpenings(c.stage,{...opts,cap:remaining,...(guided?{holeDomains:domain.domains}:{})});
   const probeMs=Date.now()-start,results=[];
   for(const [i,p] of probe.proposals.entries()){
    const t=Date.now(),proof=evaluateDenseCandidate({id:c.id+':'+(guided?'guided':'baseline')+':'+i,stage:p.stage},{cap:proofCap,minimum:8,maximum:horizon,required});
    const certificate=stageOpeningCertificate(p.stage);
    const route=proof.audit?.route??proof.route;
    if(route?.status==='solved'&&route.layerSlides?.some((v,z)=>v.minimum<certificate.layers[z].minimum))throw Error('opening lower bound contradicted');
    if(guided&&certificate.layers.some((v,z)=>v.minimum<minimum[z]))throw Error('domain certificate mismatch');
    results.push({proof,certificate,layerPass:proof.status==='accepted'&&route.layerSlides.every((v,z)=>v.minimum>=minimum[z]),elapsedMs:Date.now()-t});
   }
   return {probe,results,proposalVisited:probe.visited+(guided?domain.visited:0),elapsedMs:probeMs+(guided?domainMs:0)+results.reduce((n,r)=>n+r.elapsedMs,0)};
  }
  rows.push({id:c.id,stage:c.stage,domain,domainMs,baseline:arm(false),guided:arm(true)});
 }
 function summarize(k){const arms=rows.map(r=>r[k]),results=arms.flatMap(a=>a.results);return {proposals:results.length,accepted:results.filter(r=>r.proof.status==='accepted').length,layerPass:results.filter(r=>r.layerPass).length,proposalVisited:arms.reduce((n,r)=>n+r.proposalVisited,0),primaryVisited:results.reduce((n,r)=>n+r.proof.proof.visited,0),elapsedMs:arms.reduce((n,r)=>n+r.elapsedMs,0)};}
 return {version:'opening-domains-v1',settings,options:{budget,minimum,proofCap,horizon,beam,maxGoals,required,allowOpenCells,waterPairs},failures:pool.failures,rows,baseline:summarize('baseline'),guided:summarize('guided')};
}

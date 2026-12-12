// PC-only difficulty measurement. No calibrated level until a reference and weights are approved.
import {readFileSync} from 'node:fs';
import {makeEngine} from '../layered-test/engine.mjs';
import {trialStages} from '../layered-test/trial-stages.mjs';
const E=makeEngine();
const read=p=>JSON.parse(readFileSync(p,'utf8'));
// Experimental calibration only. Freeze this constant until the reference is reviewed.
const draftReferenceScore=59+0.5*45+2*2.6383200940430305+3*2;
function draftEvaluation(m){
  if(!m.shortestVerified)return {draftRawScore:null,draftLevel:null,draftStar2Moves:null};
  const score=m.shortest+0.5*m.preparationMoves+2*m.meanLog2Choices+3*m.layerFalls+3*m.waterInserts+5*m.layerRises;
  return {draftRawScore:score,draftLevel:Math.max(1,Math.round(100*score/draftReferenceScore)),draftStar2Moves:Math.ceil(13*m.shortest/10)};
}

function profile(stage,path,shortestVerified=false){
  let s=E.initial(stage),previous=null;
  let branchSum=0,branchLogSum=0,prepare=0,streak=0,maxPrepare=0,falls=0,rises=0,water=0,rotates=0,moves=0;
  const branches=[];
  for(const [index,a] of path.entries()){
    if(s.clear)throw Error('action after clear at '+index);
    const k=E.key(s), choices=new Set();
    for(const alt of E.actions(s)){
      // In a dry puzzle, past layers cannot affect the ball or future clear.
      if(!s.waterEnabled&&alt.z!==s.ball.z)continue;
      const r=E.tryAct(s,alt);
      if(r.status!=='ok')continue;
      const nk=E.key(r.state);
      if(nk!==k&&nk!==previous)choices.add(nk);
    }
    branches.push(choices.size);
    branchSum+=choices.size;
    branchLogSum+=Math.log2(Math.max(1,choices.size));
    const r=E.tryAct(s,a);
    if(r.status!=='ok')throw Error('illegal solution action at '+index);
    if(a.kind==='insert')water++;
    if(a.kind==='rotate')rotates++;
    if(a.kind==='move')moves++;
    const automatic=r.frames.filter(f=>f.ballMove);
    for(const f of automatic){
      if(f.kind==='fall')falls++;
      if(f.kind==='rise')rises++;
    }
    if(!automatic.length){prepare++;streak++;maxPrepare=Math.max(maxPrepare,streak);}
    else streak=0;
    previous=k;s=r.state;
  }
  if(!s.clear)throw Error('solution did not clear');
  const n=path.length;
  const metrics={
    name:stage.name,n:stage.n,layers:stage.layers.length,shortestVerified,
    shortest:shortestVerified?n:null,verifiedMoves:n,
    blockMoves:moves,rotations:rotates,waterInserts:water,
    layerFalls:falls,layerRises:rises,layerTransitions:falls+rises,
    preparationMoves:prepare,maxPreparationRun:maxPrepare,
    meanDistinctChoices:n?branchSum/n:0,
    meanLog2Choices:n?branchLogSum/n:0,
    distinctChoicesByMove:branches,
    occupiedRatio:stage.layers.map(l=>l.blocks.reduce((sum,b)=>sum+b.cells.length,0)/(stage.n*stage.n)),
    level:null
  };
  return {...metrics,...draftEvaluation(metrics)};
}

// Cross-check structural conditions and stable entrances of Rust's local-shortest certificate.
// Local optimality is supplied by the Rust generator, not inferred from replay alone.
function verifyCertificate(c){
  if(c.proof!=='dry-unique-entry-v1')return false;
  const stage=c.stage,n=stage.n;
  if(stage.waterEnabled||c.layers.length!==stage.layers.length||c.shortest!==c.witness.length)throw Error('invalid certificate');
  let state=E.initial(stage),i=0;
  for(const [z,report] of c.layers.entries()){
    const layer=stage.layers[z];
    if(layer.holes.length!==1||state.ball.z!==z||state.clear||String(state.ball.p)!==String(report.entrance))throw Error('invalid entrance');
    E.initial({n,start:report.entrance,layers:[layer],waterEnabled:false});
    if(z>0){
      const available=new Set();
      for(let p of stage.layers[z-1].holes){
        for(let t=0;t<4;t++){
          if(!E.occupied(layer,p))available.add(String(p));
          p=[n-1-p[1],p[0]];
        }
      }
      if(available.size!==1||!available.has(String(report.entrance)))throw Error('nonunique entrance');
    }
    if(!Number.isInteger(report.local_shortest)||report.local_shortest<1)throw Error('invalid local length');
    for(let j=0;j<report.local_shortest;j++){
      const a=c.witness[i++];
      if(!a||a.z!==z||state.ball.z!==z||state.clear)throw Error('invalid local witness');
      const r=E.act(state,a);
      if(!r)throw Error('illegal local witness');
      state=r.state;
    }
    if(String(state.ball.p)!==String(report.exit))throw Error('wrong exit');
  }
  if(!state.clear||i!==c.shortest)throw Error('certificate replay mismatch');
  return true;
}

const [mode,input,solution]=process.argv.slice(2);
if(mode==='fixtures'){
  const {cases}=read(input);
  const rows=[];
  for(const c of cases){
    if(c.shortest==null)continue;
    const sol=E.solve(E.initial(c.stage),50000);
    if(sol.status!=='solved'||sol.path.length!==c.shortest)throw Error('reference shortest mismatch: '+c.name);
    rows.push(profile(c.stage,sol.path,true));
  }
  console.log(JSON.stringify({metricVersion:1,rows},null,2));
}else if(mode==='catalogue'){
  const rows=[];
  for(const stage of trialStages){
    const c=JSON.parse(readFileSync(new URL('./'+stage.id+'.json',import.meta.url),'utf8'));
    const {id,name,...geometry}=stage,{name:sourceName,...sourceGeometry}=c.stage;
    if(JSON.stringify(geometry)!==JSON.stringify(sourceGeometry))throw Error('trial stage mismatch '+id);
    if(c.status!=='candidate'||c.shortest!==c.witness.length)throw Error('missing certificate '+id);
    const certified=stage.waterEnabled?c.normal?.status==='solved'&&c.normal?.shortest===c.shortest&&c.water_necessity==='all_solutions'&&c.rise_necessity==='all_solutions'&&c.strict_audit?.status==='pass':verifyCertificate(c);
    if(!certified)throw Error('unverified stage '+id);
    rows.push({id,...profile(c.stage,c.witness,true)});
  }
  console.log(JSON.stringify({metricVersion:1,calibration:'draft',rows},null,2));
}else if(mode==='candidate'){
  const c=read(input);
  if(c.status!=='candidate'){
    console.log(JSON.stringify({metricVersion:1,status:c.status,report:c},null,2));
  }else{
    const exact=solution?read(solution).result:null;
    // The caller must supply an A* result for this very stage, generated by this workflow.
    if(exact?.status==='solved'&&exact.path.length>c.witness.length)throw Error('shortest longer than witness');
    const certified=verifyCertificate(c);
    if(certified&&exact?.status==='solved'&&exact.path.length!==c.shortest)throw Error('certificate disagrees with global search');
    const metrics=profile(c.stage,exact?.status==='solved'?exact.path:c.witness,certified||exact?.status==='solved');
    const witnessMetrics=profile(c.stage,c.witness,false);
    console.log(JSON.stringify({metricVersion:1,status:'candidate',solverStatus:exact?.status??'not-run',proof:certified?c.proof:exact?.status==='solved'?'global-astar':null,metrics,witnessMetrics},null,2));
  }
}else{
  throw Error('Usage: difficulty-profile.mjs fixtures FIXTURES.json | candidate MULTI.json [ASTAR.json] | catalogue');
}

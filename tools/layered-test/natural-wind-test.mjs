import {createNaturalPhysics} from './natural-physics.mjs';
function windTests(create){
 const {settle,settleForSearch,windField,windChoice,rotateLayer,validateWinds}=create(),opt={nonTreasureExit:"drain",heldExit:"clear"};
 const uncached=createNaturalPhysics({windCache:false});
 const N=[0,-1],S=[0,1],E=[1,0],W=[-1,0];
 const w=(x,y,d)=>({p:[x,y],d});
 const o=(x,y,id,z=0)=>({p:[x,y],z,...(id===undefined?{}:{id})});
 const b=(x,y,ice=false)=>({fixed:!ice,cells:[[x,y]],...(ice?{ice:true}:{})});
 const cave=(x,y,...openings)=>({cells:[{p:[x,y],openings}]});
 const layer=(winds=[],blocks=[],caves=[],holes=[[2,4]])=>({winds,blocks,caves,holes});
 const st=(ball,winds=[],blocks=[],caves=[],waters=[],stones=[],holes=[[2,4]],n=5)=>({n,ball,waters,stones,layers:[layer(winds,blocks,caves,holes)]});
 let count=0;
 const eq=(a,b,label)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(label+": "+JSON.stringify(a)+" != "+JSON.stringify(b));count++;};
 const yes=(a,label)=>eq(!!a,true,label);
 const rejects=(fn,label)=>{let rejected=false;try{fn();}catch{rejected=true;}yes(rejected,label);};
 const hit=(s,x,y)=>windField(s).get(`0:${x},${y}`);
 const choice=(s,x,y)=>windChoice(hit(s,x,y)).d;
 const clone=s=>JSON.parse(JSON.stringify(s));
 const run=s=>{
  const result=settle(s,opt);
  for(const avoidEvent of [undefined,'wind','freeze','ice-break','stone-break','cave-exit','rise']){
   const expected=uncached.settleForSearch(clone(s),avoidEvent);
   eq(settleForSearch(clone(s),avoidEvent),expected,'cached vs uncached search '+avoidEvent);
   if(!avoidEvent)eq(expected,result.state,'search vs full settlement');
  }
  return result;
 };
 let s=st(o(0,2),[w(0,2,E)],[],[],[],[],[[4,4]]);
 eq(hit(s,3,2),[{d:E,distance:4}],"distance");
 eq(run(s).state.ball.p,[4,4],"wind then ordinary gravity");
 eq(run(s).state.failed,false,"single wind no cycle");
 const rot=rotateLayer(s,0,1);eq(rot.layers[0].winds,s.layers[0].winds,"source fixed in world coordinates");
 eq(choice(rot,3,2),E,"fixed direction");
 s=st(o(0,2),[w(0,2,E)],[b(2,2)],[],[],[],[[4,4]]);
 eq(hit(s,3,2),undefined,"block shadows");eq(run(s).state.ball.p,[1,4],"blocked wind falls back to ordinary gravity");
 s=st(o(0,2),[w(0,2,E)],[],[cave(2,2,W,S)],[],[],[[4,4]]);
 eq(hit(s,2,3),[{d:S,distance:4}],"bend path length");
 eq(hit(s,3,2),undefined,"no wind through closed wall");
 eq(run(s).state.ball.p,[2,4],"treasure follows bend");
 s=st(o(0,2),[w(0,2,E)],[],[cave(2,2,W)],[],[],[[4,4]]);
 eq(hit(s,2,2),[{d:null,distance:3}],"dead end airflow stops");
 eq(hit(s,3,2),undefined,"no reverse or onward airflow");
 eq(run(s).state.ball.p,[2,2],"dead end treasure stops");
 s=st(o(0,2),[w(0,2,E)],[],[cave(2,2,N,S)],[],[],[[4,4]]);
 eq(hit(s,2,2),undefined,"closed entry stops wind");
 s=st(o(0,2),[w(0,2,E),w(4,2,W)],[],[],[],[],[[4,4]]);
 eq(choice(s,1,2),E,"nearer east wind");eq(choice(s,3,2),W,"nearer west wind");
 eq(choice(s,2,2),null,"opposite wind cancels before gravity stage");
 eq(run(s).state.ball.p,[2,4],"balance escapes along gravity");
 s=st(o(0,2),[w(0,2,E),w(4,2,W)],[b(2,3)],[],[],[],[[4,4]]);
 eq(run(s).state.ball.p,[2,2],"balance remains when gravity blocked");
 s=st(o(2,0),[w(2,0,S),w(2,4,N)],[],[],[],[],[[4,4]]);
 eq(choice(s,2,2),null,"vertical opposing wind cancels gravity");eq(run(s).state.ball.p,[2,3],"vertical balance may cycle with gravity fallback");eq(run(s).state.failed,true,"fallback cycle is a dead end");
 s=st(o(0,1),[w(0,1,E),w(3,0,S)],[],[],[],[],[[4,4]]);
 eq(choice(s,3,1),S,"distance beats alignment on crossing");
 eq(windChoice([{d:E,distance:1},{d:S,distance:3}]).d,E,"nearer perpendicular beats aligned");
 eq(windChoice([{d:E,distance:3},{d:S,distance:3}]).d,S,"same-distance aligned priority");
 eq(windChoice([{d:E,distance:3},{d:N,distance:3}]).d,E,"same-distance perpendicular priority");
 s=st(o(0,3),[w(0,3,E),w(1,0,S)],[],[],[],[o(1,2,1)],[[4,4]]);
 let first=run(s).events.find(e=>e.kind==="wind");
 yes(first.motions.some(m=>m.actor==="ball"&&m.to.p.join(",")==="1,3"),"nearer wind wins same target");
 eq(first.motions.some(m=>m.actor==="s:1"),false,"losing stone waits");
 s=st(o(1,2),[w(0,2,E),w(2,0,S)],[],[],[],[o(2,1,1)],[[4,4]]);
 first=run(s).events.find(e=>e.kind==="wind");
 yes(first.motions.some(m=>m.actor==="s:1"&&m.to.p.join(",")==="2,2"),"alignment wins tied target");
 eq(first.motions.some(m=>m.actor==="ball"),false,"losing treasure waits");
 // Equal horizontal approach at a cell which cannot escape.
 s=st(o(1,2),[w(0,2,E),w(4,2,W)],[b(2,3)],[],[],[o(3,2,1)],[[4,4]]);
 eq(run(s).state.ball.p,[1,4],"equal contested destination falls back to gravity");
 eq(run(s).state.stones[0].p,[3,4],"equal claimant falls back to gravity");
 s=st(o(0,2),[w(0,2,E)],[],[cave(2,2,W,S)],[],[o(1,2,1)],[[4,4]]);
 eq(run(s).state.stones[0].p,[1,4],"stone cannot follow airflow into cave and falls back");
 eq(run(s).state.ball.p,[0,4],"blocked chain falls back to gravity");
 s=st(o(4,4),[w(0,2,E)],[b(2,2,true)],[],[],[o(0,2,1)],[[3,4]]);
 eq(run(s).state.layers[0].blocks.length,0,"wind same-direction ice impact");
 eq(run(s).state.stones[0].p,[4,3],"wind extends after ice breaks then ordinary gravity");
 // Freezing inserts a blocker during settlement. Warm caches from other
 // boards and prior searches must not preserve obsolete wind geometry.
 s=st(o(0,2),[w(0,2,E)],[b(2,2,true)],[],[o(1,2,1)],[],[[4,4]]);
 const frozen=run(s);
 yes(frozen.events.some(e=>e.kind==='freeze'),'water freezes against wind-facing ice');
 eq(frozen.state.layers[0].blocks.length,2,'freeze adds blocker');
 eq(run(s),frozen,'warm cache preserves freezing');
 // A source shared by several layers can have different terrain on each.
 const multi={n:5,ball:o(0,2),waters:[],stones:[o(0,2,1,1)],
  winds:[w(0,2,E)],layers:[layer([],[],[],[[4,4]]),layer([],[b(2,2)],[],[[3,4]])]};
 const multiResult=run(multi);
 eq(multiResult.state.stones[0].p,[1,4],'layer-specific wind shadow');
 eq(run(rotateLayer(multi,1,1)),settle(rotateLayer(multi,1,1),opt),'rotated layer cache');
 // Direction changes at the junction must not grant same-direction momentum.
 s=st(o(1,2),[w(0,2,E)], [b(2,3,true)], [cave(2,2,W,S)],[],[],[[4,4]]);
 eq(run(s).state.layers[0].blocks.length,1,"bend is not same-direction impact");
 eq(run(s).state.ball.p,[2,2],"stop at ice after bend");
 s=st(o(0,0),[w(0,0,E),w(4,0,S),w(4,4,W),w(0,4,N)],[],[],[],[],[[2,2]]);
 const cycle=run(s);eq(cycle.state.failed,true,"closed wind route fails");eq(cycle.state.clear,false,"failure is not clear");
 eq(cycle.events.at(-1).kind,"cycle","cycle event");yes(cycle.events.length>16,"full loop detected");
 eq(settle(cycle.state,opt).events.length,0,"failure terminal");
 eq(run(s),cycle,"cycle deterministic");
 rejects(()=>validateWinds(st(o(0,0),[w(0,0,E),w(4,1,W)])),"mixed source parity");
 rejects(()=>validateWinds(st(o(0,0),[w(2,2,E)])),"interior source invalid");
 rejects(()=>validateWinds(st(o(0,0),[w(0,0,E),w(0,0,E)])),"duplicate source");
 s=st(o(0,0),[w(0,0,E),w(3,1,W)],[],[],[],[],[[2,3]],4);validateWinds(s);count++;
 return count;
}
console.log('natural wind assertions:',windTests(createNaturalPhysics));

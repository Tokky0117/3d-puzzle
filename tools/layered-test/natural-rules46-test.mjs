import {createNaturalPhysics} from './natural-physics.mjs';
export function ruleFixtures(){
 const P=(z,x,y,id)=>({z,p:[x,y],...(id===undefined?{}:{id})});
 const B=(x,y,ice=false)=>({fixed:true,cells:[[x,y]],ice});
 const L=(holes=[[4,4]],blocks=[])=>({holes,blocks,caves:[],winds:[]});
 const W=(x,y,d)=>({p:[x,y],d});
 const S=(ball,waters=[],stones=[],layers=[L()],winds=[])=>({n:5,ball,waters,stones,layers,winds});
 const E=[1,0],Wst=[-1,0];
 return [
  {name:"horizontal freeze",state:S(P(0,4,0),[P(0,1,1,1)],[],[L([[0,0]],[B(1,2,true)])])},
  {name:"vertical freeze",state:S(P(0,4,4),[P(0,1,1,1)],[],[L([[1,1]]),L([[0,0]],[B(1,1,true)])])},
  {name:"wind freeze",state:S(P(0,4,4),[P(0,0,2,1)],[],[L([[0,0]],[B(1,2,true)])],[W(0,2,E)])},
  {name:"chain freezing",state:S(P(0,4,4),[P(0,1,1,1),P(0,1,2,2)],[],[L([[0,0]],[B(1,3,true)])])},
  {name:"held freezing",state:S(P(0,1,1),[P(0,1,1,1)],[],[L([[0,0]],[B(1,2,true)])])},
  {name:"break before freeze",state:S(P(0,4,4),[P(0,4,2,1)],[P(0,0,2,1)],[L([[0,0]],[B(2,2,true)])],[W(0,2,E),W(4,2,Wst)])},
  {name:"break opens wind lane",state:S(P(0,3,4),[],[P(0,0,2,1)],[L([[0,0]],[B(2,2,true)])],[W(0,2,E)])},
  {name:"freeze shadows wind lane",state:{
   ...S(P(0,0,6),[P(0,1,2,1)],[P(0,3,2,1)],[L([[2,2]]),L([[6,0]],[B(2,2,true)])],[W(0,2,E)]),n:7
  }},
  {name:"fall before wind",state:S(P(0,0,2),[],[],[L([[0,2]]),L([[0,0]])],[W(0,2,E)])},
  {name:"global wind with local shadow",state:S(P(0,0,2),[],[P(1,0,2,1)],[L([[0,0]],[B(2,2)]),L([[0,0]])],[W(0,2,E)])},
  {name:"rise support",state:S(P(1,1,4),[P(1,1,4,1)],[],[L([[1,4]]),L([[0,0]])])},
  {name:"freeze before rise",state:S(P(1,1,2),[P(1,1,2,1)],[],[L([[1,2]]),L([[0,0]],[B(1,3,true)])])},
  {name:"adjacency not in direction",state:S(P(0,4,4),[P(0,1,4,1)],[],[L([[0,0]],[B(2,4,true)])])},
  {name:"stone shatters only one",state:S(P(0,4,4),[],[P(0,1,0,1)],[L([[0,0]],[B(1,2,true),B(2,2,true)])])},
  {name:"rise support falls when alignment lost",state:{...S(P(0,1,4),[P(1,1,4,1)],[],[L([[1,4]]),L([[0,0]])]),riseSupport:1}},
  {name:"goal drains held",state:S(P(0,1,4),[P(0,1,4,1)],[],[L([[1,4]])])}
 ];
}
function ruleTests(create,fixtures){
 const {settle,windField,rotateLayer}=create(),results=Object.fromEntries(fixtures().map(f=>[f.name,settle(f.state)]));
 let count=0;
 const eq=(a,b,label)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(label+": "+JSON.stringify(a)+" != "+JSON.stringify(b));count++;};
 const ice=r=>r.state.layers.map(l=>l.blocks.filter(b=>b.ice).map(b=>b.cells[0]));
 for(const name of ["horizontal freeze","vertical freeze","wind freeze"]){
  const r=results[name];eq(r.state.waters.length,0,name+" consumed");eq(r.events.some(e=>e.kind==="freeze"),true,name+" event");eq(r.state.layers.flatMap(l=>l.blocks).filter(b=>b.ice).every(b=>b.fixed&&b.cells.length===1),true,name+" fixed independent");
 }
 eq(ice(results["vertical freeze"]),[[[1,1]],[[1,1]]],"cross-layer independent");
 eq(ice(results["chain freezing"]),[[[1,3],[1,2],[1,1]]],"chain independent");
 eq(results["held freezing"].state.failed,true,"held freeze dead end");
 eq(results["held freezing"].state.heldBy,null,"carrier consumed");
 eq(results["held freezing"].state.clear,false,"freeze not clear");
 eq(results["break before freeze"].state.waters.length,1,"break saves water");
 eq(results["break before freeze"].events.some(e=>e.kind==="freeze"),false,"no freeze on broken ice");
 eq(results["break before freeze"].events.some(e=>e.kind==="ice-break"),true,"break happened");
 eq(results["break opens wind lane"].state.stones[0].p,[4,4],"wind extends past broken ice");
 eq(results["freeze shadows wind lane"].state.stones[0].p,[4,6],"new ice blocks wind in the same settlement");
 eq(results["fall before wind"].events[0].kind,"fall","main gravity first");
 const f=fixtures().find(f=>f.name==="global wind with local shadow").state;
 eq(windField(f).has("0:3,2"),false,"upper shadow");eq(windField(f).has("1:3,2"),true,"lower wind");
 eq(rotateLayer(f,0,1).winds,f.winds,"global wind rotation invariant");
 const r=results["rise support"];eq(r.state.ball.z,0,"emerges");eq(r.state.riseSupport,1,"supported");eq(r.state.failed,false,"no artificial fall-rise loop");eq(settle(r.state).events.length,0,"stable supported state");
 eq(results["freeze before rise"].state.failed,true,"freeze before rise");
 eq(results["freeze before rise"].events.some(e=>e.kind==="rise"),false,"no rise after freeze");
 eq(results["adjacency not in direction"].state.waters.length,1,"side contact not freeze");
 eq(ice(results["stone shatters only one"]),[[[2,2]]],"individual break");
 eq(results["goal drains held"].state.clear,true,"held goal default");
 return count;
}
console.log('rules 0.46 assertions:',ruleTests(createNaturalPhysics,ruleFixtures));

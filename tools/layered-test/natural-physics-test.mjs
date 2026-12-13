import {createNaturalPhysics} from './natural-physics.mjs';
function runTests(create){
 const {settle}=create(),opt={nonTreasureExit:"drain",heldExit:"clear"};
 const L=(holes=[],blocks=[])=>({holes,blocks});
 const o=(z,x,y,id)=>({z,p:[x,y],...(id===undefined?{}:{id})});
 const fixed=(x,y)=>({fixed:true,cells:[[x,y]]});
 const ice=(x,y)=>({fixed:false,ice:true,cells:[[x,y]]});
 const S=(ball,waters=[],stones=[],layers=[L([[3,0]])])=>({n:4,ball,waters,stones,layers});
 let count=0;
 const eq=(actual,expected,label)=>{if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error(label+": "+JSON.stringify(actual)+" != "+JSON.stringify(expected));count++;};
 let r=settle(S(o(0,0,0),[o(0,0,3,1)]),opt);eq(r.state.ball.p,[0,3],"capture");eq(r.state.heldBy,1,"held");
 r=settle(S(o(0,0,1),[o(0,0,1,1)],[o(0,0,3,1)]),opt);eq(r.state.ball.p,[0,2],"held slide");eq(r.state.waters[0].p,[0,2],"held together");eq(r.state.stones[0].p,[0,3],"stone blocks");
 r=settle(S(o(0,3,3),[o(0,1,3,1)],[o(0,1,1,1)]),opt);eq(r.state.stones[0].p,[1,2],"water blocks stone");
 r=settle(S(o(0,3,3),[o(0,1,1,1)],[o(0,1,3,1)]),opt);eq(r.state.waters[0].p,[1,2],"stone blocks water");
 r=settle(S(o(0,3,3),[],[o(0,1,0,1)],[L([[3,0]],[ice(1,2)])]),opt);eq(r.state.layers[0].blocks.length,0,"stone breaks ice");eq(r.state.stones[0].p,[1,3],"stone continues");
 r=settle(S(o(0,3,3),[],[o(0,1,1,1)],[L([[3,0]],[ice(1,2)])]),opt);eq(r.state.layers[0].blocks.length,1,"no static impact");
 r=settle(S(o(0,3,3),[],[o(0,1,0,1)],[L([[1,0]]),L([[1,0]]),L([[3,0]],[ice(1,0)])]),opt);eq(r.state.layers[2].blocks.length,0,"vertical impact");eq(r.state.stones[0].z,2,"fall continues");
 r=settle(S(o(1,1,3),[o(1,1,3,1)],[],[L([[1,3]]),L([[3,0]])]),opt);eq(r.state.ball.z,0,"rise");eq(r.state.heldBy,null,"detach");
 r=settle(S(o(0,3,3),[o(1,1,3,1)],[o(0,1,3,1)],[L([[1,3]]),L([[3,0]])]),opt);eq(r.state.stones[0].z,0,"vertical support");
 r=settle(S(o(0,3,3),[o(0,1,3,1)],[],[L([[1,3]])]),opt);eq(r.state.waters.length,0,"drain water");
 r=settle(S(o(0,1,3),[o(0,1,3,1)],[],[L([[1,3]])]),opt);eq(r.state.clear,true,"recover held treasure");
 r=settle(S(o(0,1,3),[o(0,1,3,1)],[],[L([[1,3]])]),{nonTreasureExit:"block",heldExit:"block"});eq(r.state.clear,false,"block held exit");eq(r.state.heldBy,1,"retain at blocked exit");
 const start=S(o(0,0,0),[o(0,0,3,1)]);const copy=JSON.stringify(start);eq(settle(start,opt),settle(start,opt),"determinism");eq(JSON.stringify(start),copy,"input unchanged");
 const chain={n:5,ball:o(0,1,1),waters:[o(0,1,2,1)],stones:[o(0,1,3,1)],layers:[L([[4,4]],[fixed(1,4)])]};
 r=settle(chain,opt);eq(r.state.heldBy,1,"capture behind blocked chain");eq(r.state.ball.p,[1,2],"capture without exchanging positions");
 return count;
}
console.log('natural physics assertions:',runTests(createNaturalPhysics));

import assert from 'node:assert/strict';
import {makeEngine} from './engine.mjs';
import {iceStages} from './ice-stages.mjs';
const E=makeEngine(),rotate=d=>({kind:'rotate',z:0,d});
const iceCount=s=>s.layers.reduce((n,l)=>n+l.blocks.filter(b=>b.ice).length,0);
const broken=r=>r.frames.filter(f=>f.kind==='ice-break');
const [a,b,c]=iceStages;
const initial=E.initialFormal(a);
assert.equal(iceCount(initial),1);
assert.equal(E.legal(initial,{kind:'move',z:0,i:1,d:0}),false);
assert.equal(E.legal(initial,{kind:'move',z:0,i:1,d:1}),true);
const moved=E.act(initial,{kind:'move',z:0,i:1,d:1});
assert.deepEqual(moved.state.layers[0].blocks[1].cells,[[3,3]]);
assert.equal(iceCount(moved.state),1);assert.equal(moved.state.moves,1);
assert.equal(E.legal(E.initialFormal(b),{kind:'move',z:0,i:1,d:3}),false);
const clear=E.act(initial,rotate(1));
assert.ok(clear.state.clear);assert.equal(clear.state.moves,1);assert.equal(iceCount(clear.state),0);
assert.equal(iceCount(initial),1);assert.equal(iceCount(E.initialFormal(a)),1);
assert.deepEqual(clear.frames.map(f=>f.kind),['rotate','slide','ice-break','slide','slide','goal']);
assert.deepEqual(broken(clear)[0].iceBreak,{z:0,p:[0,2]});
assert.equal(broken(clear)[0].ballMove,null);
assert.equal(iceCount(broken(clear)[0].state),0);
const contact=E.act(E.initialFormal(b),rotate(1));
assert.ok(!contact.state.clear);assert.equal(iceCount(contact.state),1);assert.equal(broken(contact).length,0);
assert.equal(contact.frames.length,1);
let s=E.initialFormal(b);
for(const d of [-1,1,1])s=E.act(s,rotate(d)).state;
assert.ok(s.clear);assert.equal(s.moves,3);
const down=E.act(E.initialFormal(c),rotate(1));
assert.ok(down.state.clear);assert.equal(down.state.moves,1);
assert.deepEqual(down.frames.map(f=>f.kind),['rotate','slide','fall','ice-break','fall','goal']);
assert.deepEqual(broken(down)[0].iceBreak,{z:2,p:[0,1]});
assert.equal(E.legal(E.initialFormal(c),{kind:'move',z:2,i:0,d:1}),false);
for(const [st,length] of [[a,1],[b,null],[c,1]]){
 const sol=E.solve(E.initialFormal(st),10000);
 assert.equal(sol.status,'solved');if(length!==null)assert.equal(sol.path.length,length);
 let p=E.initialFormal(st),history=[];
 for(const action of sol.path){history.push(E.clone(p));p=E.act(p,action).state;}
 assert.ok(p.clear);
 assert.equal(iceCount(E.initialFormal(st)),1);
 if(st!==b)assert.equal(iceCount(p),0);
 assert.ok(history.length>0);
 assert.equal(iceCount(history[0]),1);
 const noBreak=E.clone(st);
 for(const l of noBreak.layers)for(const block of l.blocks)if(block.ice){delete block.ice;block.fixed=true;}
 assert.equal(E.solve(E.initialFormal(noBreak),10000).status,'unsolvable');
}
const waterStage={name:'water alone',n:4,start:[3,3],waterEnabled:true,layers:[{holes:[[0,0]],blocks:[{ice:true,fixed:false,cells:[[1,2]]}]}]};
s=E.initialFormal(waterStage);s.waters=[{id:1,z:0,p:[1,0]}];
const events=E.settle(s);assert.equal(iceCount(s),1);assert.deepEqual(s.waters[0].p,[1,1]);assert.ok(!events.some(f=>f.kind==='ice-break'));
const fallStage={name:'vertical contact',n:4,start:[1,3],layers:[{holes:[[1,3]],blocks:[]},{holes:[[0,0]],blocks:[{ice:true,fixed:false,cells:[[1,3]]}]}]};
s=E.initialFormal(fallStage);assert.equal(E.settle(s).length,0);assert.equal(iceCount(s),1);
// A horizontal run ending at a hole does not supply downward momentum.
const turnDown={...E.clone(c),layers:[E.clone(c.layers[0]),E.clone(c.layers[2])]};
const horizontalThenContact=E.act(E.initialFormal(turnDown),rotate(1));
assert.equal(iceCount(horizontalThenContact.state),1);assert.equal(broken(horizontalThenContact).length,0);
// A downward run ending beside ice does not supply horizontal momentum.
const turnSide={...E.clone(c),layers:[E.clone(c.layers[0]),{holes:[[3,3]],blocks:[{ice:true,fixed:false,cells:[[0,2]]}]}]};
const downThenContact=E.act(E.initialFormal(turnSide),rotate(1));
assert.equal(downThenContact.state.ball.z,1);assert.deepEqual(downThenContact.state.ball.p,[0,1]);
assert.equal(iceCount(downThenContact.state),1);assert.equal(broken(downThenContact).length,0);
// Even with a prior falling step, solid floor stops the downward run.
const solidFloor=E.clone(c);solidFloor.layers[1].holes=[[3,3]];
const noHole=E.act(E.initialFormal(solidFloor),rotate(1));
assert.equal(iceCount(noHole.state),1);assert.equal(broken(noHole).length,0);
const riseStage={name:'upward contact',n:4,start:[3,3],waterEnabled:true,layers:[{holes:[[1,3]],blocks:[{ice:true,fixed:false,cells:[[1,3]]}]},{holes:[[0,0]],blocks:[]}]};
s=E.initialFormal(riseStage);s.ball={z:1,p:[1,3]};s.reached=1;s.waters=[{id:1,z:1,p:[1,3]}];
assert.equal(E.settle(s).length,0);assert.equal(s.ball.z,1);assert.equal(iceCount(s),1);
const chain={name:'chain',n:5,start:[0,4],layers:[{holes:[[4,4]],blocks:[{fixed:false,ice:true,cells:[[2,4]]},{fixed:false,ice:true,cells:[[3,4]]}]}]};
const chainResult=E.act(E.initialFormal(chain),rotate(1));
assert.ok(chainResult.state.clear);assert.equal(broken(chainResult).length,2);assert.equal(chainResult.state.moves,1);
const invalid=E.clone(a);invalid.layers[0].blocks[1].fixed=true;assert.throws(()=>E.initialFormal(invalid),/ice/);
const multi=E.clone(a);multi.layers[0].blocks[1].cells.push([1,3]);assert.throws(()=>E.initialFormal(multi),/ice/);
const ordinary=E.clone(initial);delete ordinary.layers[0].blocks[1].ice;
assert.notEqual(E.key(initial),E.key(ordinary));
console.log('Ice trials: movable ice, horizontal/downward impact, stationary and perpendicular contact, chain, water/rise, undo/reset, shortest BFS: pass');

import {makeEngine,stages} from './engine.mjs';
import {stageWitness} from './test-stage-witness.mjs';
function waterTests(makeEngine,stages){
 const E=makeEngine(),assert=(v,m)=>{if(!v)throw Error(m);count++;};let count=0;
 const b=(cells,fixed=true)=>({cells,fixed}),l=(holes,blocks=[])=>({holes,blocks}),w=(id,z,p)=>({id,z,p});
 const state=(layers,ball,waters=[],n=3)=>({n,layers,ball,waters,waterEnabled:true,reached:ball.z,moves:0,clear:false});
 let s=state([l([[1,1]]),l([[1,1]]),l([[0,0]])],{z:0,p:[1,1]},[w(1,0,[1,1]),w(2,1,[1,1])]);
 let p=E.plan(s,"fall");assert(p.ball&&p.water.length===2,"simultaneous fall chain");
 s=state([l([[1,1]]),l([[0,0]])],{z:0,p:[1,1]},[w(1,1,[1,1])]);assert(!E.plan(s,"fall").ball,"support from below");
 s.waters.push(w(2,0,[1,1]));p=E.plan(s,"fall");assert(!p.ball&&!p.water.length,"same-cell support");
 s=state([l([[1,1]]),l([[0,0]],[b([[1,1]])])],{z:0,p:[1,1]},[w(1,0,[1,1])]);assert(!E.plan(s,"fall").ball&&E.plan(s,"slide").ball,"blocked below still slides");
 s=state([l([[0,0]])],{z:0,p:[1,0]},[w(1,0,[1,0]),w(2,0,[1,1])]);p=E.plan(s,"slide");assert(p.ball&&p.water.length===2,"horizontal chain");
 s.waters.push(w(3,0,[1,2]));p=E.plan(s,"slide");assert(p.ball&&p.water.length===0,"ball alone enters stationary water");
 s=state([l([[1,2]]),l([[1,2]]),l([[0,0]])],{z:2,p:[1,2]},[w(1,2,[1,2]),w(2,1,[1,2])]);let f=E.settle(s);assert(f.map(x=>x.kind).join(",")==="rise,rise"&&s.ball.z===0,"continuous rise");assert(!E.legal(s,{kind:"rotate",z:1,d:1})&&!E.legal(s,{kind:"rotate",z:2,d:1}),"actual rise relocks lower floors");
 s=state([l([[0,0]]),l([[1,2]]),l([[0,0]])],{z:2,p:[1,2]},[w(1,2,[1,2])]);f=E.settle(s);assert(s.ball.z===1&&f.some(x=>x.kind==="rise"),"supported after rise");
 s=state([l([[1,2]],[b([[1,2]])]),l([[0,0]])],{z:1,p:[1,2]},[w(1,1,[1,2])]);assert(!E.canRise(s),"covered upper hole");
 s=state([l([[1,1]])],{z:0,p:[0,2]},[w(1,0,[1,1])]);f=E.settle(s);assert(!s.clear&&s.waters.length===0&&f[0].kind==="water-fall","water exit not clear");
 s=state([l([[1,1]])],{z:0,p:[1,1]},[w(1,0,[1,1])]);f=E.settle(s);assert(s.clear&&s.waters.length===0,"simultaneous goal");
 s=state([l([[0,0]],[b([[0,1]],false)])],{z:0,p:[2,2]},[w(1,0,[1,1])]);assert(!E.legal(s,{kind:"move",z:0,i:0,d:1}),"water blocks piece");
 s=state([l([[0,2]])],{z:0,p:[2,2]},[w(1,0,[0,2])]);assert(!E.legal(s,{kind:"insert",z:0,p:[0,2]}),"occupied insertion");
 s.layers[0].blocks=[b([[0,2]])];s.waters=[];assert(!E.legal(s,{kind:"insert",z:0,p:[0,2]}),"covered insertion");
 s=state([l([[0,0]]),l([[0,0]])],{z:0,p:[2,2]},[w(5,1,[0,0]),w(7,0,[0,0])]);let q=E.clone(s);q.waters.reverse();E.settle(s);E.settle(q);assert(E.key(s)===E.key(q),"order independent");
 let results=[];for(const st of stages){let s=E.initial(st),sol=stageWitness(E,st);assert(sol.status==="solved",st.name);let trace=[],t=s;for(const a of sol.path){let x=E.act(t,a);assert(!!x,"replay");trace.push(...x.frames.map(f=>f.kind));t=x.state;}assert(t.clear&&t.moves===sol.path.length,"clear and count");assert(E.key(s)===E.key(E.initial(st)),"initial immutable");results.push([st.name,sol.path.length,sol.visited,trace]);}
 assert(results[5][3].includes("rise"),"water fixture actual rise");assert(E.solve(E.initial({...stages[5],waterEnabled:false})).status!=="solved"||E.solve(E.initial({...stages[5],waterEnabled:false})).path.length>=results[5][1],"water fixture comparison");
 return {count,results};
}
console.log(JSON.stringify(waterTests(makeEngine,stages),null,2));

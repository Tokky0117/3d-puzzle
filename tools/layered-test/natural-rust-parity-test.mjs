import {spawnSync} from 'node:child_process';
import {createNaturalPhysics} from './natural-physics.mjs';
import {ruleFixtures} from './natural-rules46-test.mjs';
const {settle,rotateLayer}=createNaturalPhysics();
const binary=process.argv[2];
if(!binary)throw Error('pass compiled Rust natural_physics binary');
const requests=[];
const opts=[{nonTreasureExit:'drain',heldExit:'clear'},{nonTreasureExit:'block',heldExit:'block'}];
const P=(z,x,y,id)=>({z,p:[x,y],...(id===undefined?{}:{id})});
const L=(holes,blocks=[],caves=[],winds=[])=>({holes,blocks,caves,winds});
const B=(x,y,ice=false)=>({fixed:!ice,cells:[[x,y]],ice});
const C=(x,y,...openings)=>({cells:[{p:[x,y],openings}]});
const W=(x,y,d)=>({p:[x,y],d});
const S=(n,ball,waters,stones,layers)=>({n,ball,waters,stones,layers,heldBy:null,reached:0,clear:false,failed:false});
const add=(state,options=opts[0])=>requests.push({state,options});
const cells=Array.from({length:9},(_,i)=>[i%3,Math.floor(i/3)]);
for(const opt of opts)for(let goal=0;goal<9;goal++)for(let b=0;b<9;b++)for(let w=0;w<9;w++)for(let st=0;st<9;st++){
 if(st===b||st===w)continue;
 add(S(3,P(0,...cells[b]),[P(0,...cells[w],1)],[P(0,...cells[st],1)],[L([cells[goal]])]),opt);
}
const N=[0,-1],D=[0,1],E=[1,0],A=[-1,0];
const fixtures=[
 S(5,P(0,0,2),[],[],[L([[4,4]],[],[],[W(0,2,E)])]),
 S(5,P(0,0,2),[],[],[L([[4,4]],[B(2,2)],[],[W(0,2,E)])]),
 S(5,P(0,0,2),[],[],[L([[4,4]],[],[C(2,2,A,D)],[W(0,2,E)])]),
 S(5,P(0,0,2),[],[],[L([[4,4]],[],[C(2,2,A)],[W(0,2,E)])]),
 S(5,P(0,0,2),[],[],[L([[4,4]],[],[],[W(0,2,E),W(4,2,A)])]),
 S(5,P(0,0,2),[],[],[L([[4,4]],[B(2,3)],[],[W(0,2,E),W(4,2,A)])]),
 S(5,P(0,2,0),[],[],[L([[4,4]],[],[],[W(2,0,D),W(2,4,N)])]),
 S(5,P(0,1,2),[],[P(0,2,1,1)],[L([[4,4]],[],[],[W(0,2,E),W(2,0,D)])]),
 S(5,P(0,1,2),[],[P(0,3,2,1)],[L([[4,4]],[B(2,3)],[],[W(0,2,E),W(4,2,A)])]),
 S(5,P(0,4,4),[],[P(0,0,2,1)],[L([[3,4]],[B(2,2,true)],[],[W(0,2,E)])]),
 S(5,P(0,1,2),[],[],[L([[4,4]],[B(2,3,true)],[C(2,2,A,D)],[W(0,2,E)])]),
 S(5,P(0,0,0),[],[],[L([[2,2]],[],[],[W(0,0,E),W(4,0,D),W(4,4,A),W(0,4,N)])]),
 S(5,P(0,1,1),[P(0,1,2,1)],[P(0,1,3,1)],[L([[4,4]],[B(1,4)])]),
 S(4,P(1,1,3),[P(1,1,3,1)],[],[L([[1,3]]),L([[3,0]])]),
 S(4,P(0,3,3),[],[P(0,1,0,1)],[L([[1,0]]),L([[1,0]]),L([[3,0]],[B(1,0,true)])]),
 S(4,P(0,1,0),[],[],[L([[3,0]],[],[{cells:[{p:[1,1],openings:[N,D]},{p:[1,2],openings:[N,D]}]}])]),
 S(12,P(0,0,11),[P(4,3,11,1)],[P(3,5,11,1)],Array.from({length:5},()=>L([[11,0]])))
];
for(const s of fixtures)for(const opt of opts){
 let t=s;for(let i=0;i<4;i++){add(t,opt);t=rotateLayer(t,0,1);}
}
for(const {state} of ruleFixtures())for(const opt of opts){let t=state;for(let i=0;i<4;i++){add(t,opt);t=rotateLayer(t,0,1);}}
function normalize(s){
 return {n:s.n,ball:s.ball,waters:s.waters??[],stones:s.stones??[],heldBy:s.heldBy??null,riseSupport:s.riseSupport??null,winds:s.winds??null,clear:!!s.clear,failed:!!s.failed,reached:s.reached??0,
 layers:s.layers.map(l=>({holes:l.holes,blocks:l.blocks.map(b=>({fixed:b.fixed,cells:b.cells,ice:!!b.ice})),caves:l.caves??[],winds:l.winds??[]}))};
}
const canonical=v=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const proc=spawnSync(binary,[],{input:JSON.stringify(requests),encoding:'utf8',maxBuffer:64*1024*1024});
if(proc.error||proc.status!==0)throw Error(String(proc.error??proc.stderr));
const results=JSON.parse(proc.stdout);
if(results.length!==requests.length)throw Error('wrong result count');
for(let i=0;i<requests.length;i++){
 const q=requests[i],r=results[i];
 if(!r.Ok)throw Error('Rust rejected case '+i+': '+JSON.stringify(r)+' '+JSON.stringify(q));
 const js=settle(q.state,q.options);
 const a={state:normalize(js.state),events:js.events.map(e=>e.kind),proofEvents:js.proofEvents};
 const b={state:normalize(r.Ok.state),events:r.Ok.events,proofEvents:r.Ok.proofEvents??[]};
 if(canonical(a)!==canonical(b))throw Error('Parity mismatch '+i+'\n'+JSON.stringify(q)+'\nJS '+JSON.stringify(a)+'\nRust '+JSON.stringify(b));
}
console.log('natural JS/Rust parity cases:',requests.length);

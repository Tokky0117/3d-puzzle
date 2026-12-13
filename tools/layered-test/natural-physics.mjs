// Experimental game-specific natural gimmick physics. Not wired to prototype 28.
// Uniform +y side gravity; wind/caves, stage actions, Rust and rendering are not implemented.
// Exit policies are explicit comparison options, not a final rule.
export function createNaturalPhysics(){
 const clone=v=>JSON.parse(JSON.stringify(v));
 const pos=o=>`${o.z}:${o.p[0]},${o.p[1]}`;
 const same=(a,b)=>pos(a)===pos(b);
 const at=(list,o)=>list.find(v=>same(v,o));
 const hole=(s,o)=>s.layers[o.z].holes.some(p=>p[0]===o.p[0]&&p[1]===o.p[1]);
 const inside=(s,q)=>q.z>=0&&q.z<s.layers.length&&q.p.every(x=>Number.isInteger(x)&&x>=0&&x<s.n);
 const block=(s,q)=>s.layers[q.z].blocks.find(b=>b.cells.some(p=>p[0]===q.p[0]&&p[1]===q.p[1]));
 function settle(input,options){
  if(!["drain","block"].includes(options?.nonTreasureExit)||!["clear","block"].includes(options?.heldExit))throw Error("explicit experimental exit policies required");
  const s=clone(input),events=[],seen=new Set(),momentum=new Map();
  s.waters??=[];s.stones??=[];s.heldBy??=null;s.clear??=false;s.failed??=false;
  if(s.clear||s.failed)return {state:s,events};
  const capture=()=>{const w=at(s.waters,s.ball);s.heldBy=w?.id??null;};
  const idSet=(list)=>new Set(list.map(o=>o.id)).size===list.length&&list.every(o=>Number.isInteger(o.id));
  if(!idSet(s.waters)||!idSet(s.stones))throw Error("invalid body IDs");
  const initial=[s.ball,...s.waters,...s.stones];
  if(initial.some(o=>!inside(s,o)||block(s,o)))throw Error("body outside empty cell");
  if(new Set(s.waters.map(pos)).size!==s.waters.length||new Set(s.stones.map(pos)).size!==s.stones.length||s.stones.some(o=>same(o,s.ball)||at(s.waters,o)))throw Error("illegal overlap");
  if(s.heldBy!==null&&!s.waters.some(w=>w.id===s.heldBy&&same(w,s.ball)))throw Error("invalid retained treasure");
  capture();
  const bodies=()=>[
   ...s.waters.map(o=>({type:"water",key:`w:${o.id}`,o,held:s.heldBy===o.id})),
   ...s.stones.map(o=>({type:"stone",key:`s:${o.id}`,o,held:false})),
   ...(s.heldBy===null?[{type:"ball",key:"ball",o:s.ball,held:false}]:[])
  ];
  const dest=(o,kind)=>kind==="fall"?{z:o.z+1,p:o.p.slice()}:{z:o.z,p:[o.p[0],o.p[1]+1]};
  const outside=q=>q.z===s.layers.length;
  const mayExit=b=>b.type==="ball"|| (b.held?options.heldExit==="clear":options.nonTreasureExit==="drain");
  const event=(kind,extra={})=>events.push({kind,...extra,state:clone(s)});
  function step(kind){
   const bs=bodies().sort((a,b)=>kind==="fall"?b.o.z-a.o.z||a.key.localeCompare(b.key):b.o.p[1]-a.o.p[1]||a.key.localeCompare(b.key));
   const map=new Map(bs.map(b=>[pos(b.o),b]));
   const moving=new Map();
   for(const b of bs){
    const q=dest(b.o,kind);
    if(kind==="fall"&&!hole(s,b.o))continue;
    if(outside(q)){if(mayExit(b))moving.set(b.key,q);continue;}
    if(!inside(s,q))continue;
    const obstacle=block(s,q);
    if(obstacle){
     if(obstacle.ice&&(b.type==="ball"||b.type==="stone")&&momentum.get(b.key)===kind){
      s.layers[q.z].blocks.splice(s.layers[q.z].blocks.indexOf(obstacle),1);
      momentum.delete(b.key);event("ice-break",{actor:b.key,position:q});
     }else continue;
    }
    const next=map.get(pos(q));
    if(next&&!moving.has(next.key)){
     const canCapture=(b.type==="ball"&&next.type==="water"&&!next.held)||(b.type==="water"&&!b.held&&next.type==="ball");
     if(!canCapture)continue;
    }
    moving.set(b.key,q);
   }
   for(const b of bs){
    if(moving.has(b.key))momentum.set(b.key,kind);
    else if(momentum.get(b.key)===kind)momentum.delete(b.key);
   }
   if(!moving.size)return false;
   const motions=[];
   const wasHeld=s.heldBy;
   for(const b of bs){
    const q=moving.get(b.key);if(!q)continue;
    motions.push({actor:b.key,from:{z:b.o.z,p:b.o.p.slice()},to:outside(q)?null:q});
    if(outside(q)){
     if(b.type==="water")s.waters=s.waters.filter(o=>o.id!==b.o.id);
     if(b.type==="stone")s.stones=s.stones.filter(o=>o.id!==b.o.id);
     if(b.type==="ball"||b.held){s.clear=true;s.heldBy=null;}
    }else{
     b.o.z=q.z;b.o.p=q.p.slice();
     if(b.held)s.ball={z:q.z,p:q.p.slice()};
    }
   }
   if(!s.clear){capture();s.reached=Math.max(s.reached??0,s.ball.z);}
   if(wasHeld!==s.heldBy){momentum.delete("ball");if(s.heldBy!==null)momentum.delete(`w:${s.heldBy}`);}
   event(s.clear?"goal":kind,{motions});return true;
  }
  function rise(){
   if(s.heldBy===null||s.ball.z===0)return false;
   const q={z:s.ball.z-1,p:s.ball.p.slice()};
   if(!hole(s,q)||block(s,q)||at(s.stones,q))return false;
   const from=clone(s.ball);s.ball=q;capture();momentum.delete("ball");
   event("rise",{from,to:q});return true;
  }
  let phase="fall";
  while(!s.clear){
   const k=JSON.stringify([phase,s,[...momentum.entries()].sort()]);
   if(seen.has(k)){s.failed=true;event("cycle");break;}seen.add(k);
   if(phase==="fall"){if(!step("fall"))phase="slide";continue;}
   if(phase==="slide"){phase=step("slide")?"fall":"rise";continue;}
   if(rise())continue;
   phase="fall";
   // Rising may expose a new horizontal path. With no rise and no moves,
   // only retry after a previous rise has changed the state.
   if(!step("slide"))break;
  }
  return {state:s,events};
 }
 return {settle};
}

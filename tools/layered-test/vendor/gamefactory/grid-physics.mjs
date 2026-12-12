// GameFactory layered-grid physics v0.1.0 (experimental).
// Discrete cell coordinates; one primary body, layered obstacles, mobile supporting bodies.
// Caller owns state identity, input legality, impact/exit policies and event naming.
import {directionalImpact} from './core.mjs';
export const sameCell=(a,b)=>a[0]===b[0]&&a[1]===b[1];
export const insideGrid=(s,p)=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isInteger(v)&&v>=0&&v<s.n);
export const occupiedCell=(l,p,except=-1)=>l.blocks.some((b,i)=>i!==except&&b.cells.some(c=>sameCell(c,p)));
export const holeAt=(l,p)=>l.holes.some(c=>sameCell(c,p));
export const atCell=(a,z,p)=>a.z===z&&sameCell(a.p,p);
export const supportingBodyAt=(s,z,p)=>(s.waters||[]).find(w=>atCell(w,z,p));
export const positionKey=(z,p)=>z+':'+p.join(',');
export function createLayeredGridPhysics({
 clone,key,slideDelta=[0,1],
 allowsFall=(s,o)=>holeAt(s.layers[o.z],o.p),
 allowsExit=()=>true,
 allowsRise=(s,b)=>holeAt(s.layers[b.z-1],b.p),
 impactEnabled=()=>false,isBreakable=()=>false,impactDirections=['fall','slide'],
 breakEvent=(s,q,copy)=>({kind:'break',state:copy(s),ballMove:null,waterMoves:[],position:{z:q.z,p:q.p.slice()}})
}){
 if(typeof clone!=='function'||typeof key!=='function')throw TypeError('clone and key required');
 if(slideDelta.length!==2||!slideDelta.every(Number.isInteger)||Math.abs(slideDelta[0])+Math.abs(slideDelta[1])!==1)throw RangeError('cardinal slide direction required');
 const same=sameCell,inside=insideGrid,occupied=occupiedCell,waterAt=supportingBodyAt,poskey=positionKey;
 // Determine all moves from the unchanged state. Direction is acyclic, so process leading water first.
 function plan(s,kind){
  const fall=kind==="fall",last=s.layers.length-1,waters=s.waters||[],map=new Map(waters.map(w=>[poskey(w.z,w.p),w])),eligible=new Map();
  const dest=o=>fall?{z:o.z+1,p:o.p.slice()}:{z:o.z,p:[o.p[0]+slideDelta[0],o.p[1]+slideDelta[1]]};
  const basic=o=>{if(fall&&!allowsFall(s,o))return false;let q=dest(o);return fall&&o.z===last&&allowsExit(s,o)||q.z<=last&&inside(s,q.p)&&!occupied(s.layers[q.z],q.p);};
  const ordered=waters.slice().sort((a,b)=>fall?b.z-a.z:(b.p[0]-a.p[0])*slideDelta[0]+(b.p[1]-a.p[1])*slideDelta[1]);
  for(const w of ordered){const q=dest(w),next=map.get(poskey(q.z,q.p));eligible.set(w.id,basic(w)&&(!next||eligible.get(next.id)===true));}
  let ball=basic(s.ball);
  if(fall&&ball){const q=dest(s.ball),below=map.get(poskey(q.z,q.p)),together=map.get(poskey(s.ball.z,s.ball.p));if(below&&!eligible.get(below.id)||together&&!eligible.get(together.id))ball=false;}
  return {kind,ball,water:waters.filter(w=>eligible.get(w.id)).map(w=>w.id),dest};
 }
 function apply(s,p){
  const moving=new Set(p.water),last=s.layers.length-1,events=[];
  s.waters=(s.waters||[]).flatMap(w=>{if(!moving.has(w.id))return [w];let q=p.dest(w);events.push({id:w.id,from:{z:w.z,p:w.p.slice()},to:q.z>last?null:q});return q.z>last?[]:[{id:w.id,...q}];});
  let ballMove=null;if(p.ball){let from=clone(s.ball),q=p.dest(s.ball);if(q.z>last){s.clear=true;ballMove={from,to:null};}else{s.ball=q;s.reached=Math.max(s.reached,q.z);ballMove={from,to:clone(q)};}}
  return {kind:p.ball?(s.clear?'goal':p.kind):'water-'+p.kind,state:clone(s),ballMove,waterMoves:events};
 }
 function canRise(s){let b=s.ball;return b.z>0&&!!waterAt(s,b.z,b.p)&&allowsRise(s,b)&&!occupied(s.layers[b.z-1],b.p);}
 function settle(s){
  s.waters??=[];const events=[],seen=new Set();let phase="fall",momentum=null;
  // Direction is transient within one automatic movement run, never carried
  // across player operations or inferred from rotation. Only the ball's
  // actual one-cell downward or horizontal movement creates impact.
  function breakIce(p){
   if(!impactEnabled(s)||!directionalImpact({previousDirection:momentum,direction:p.kind,blocked:!p.ball,breakable:true,allowedDirections:impactDirections}))return false;
   const q=p.dest(s.ball);
   if(p.kind==="fall"&&!allowsFall(s,s.ball))return false;
   if(q.z>=s.layers.length||!inside(s,q.p))return false;
   const l=s.layers[q.z],i=l.blocks.findIndex(b=>isBreakable(b,s)&&b.cells.some(c=>same(c,q.p)));
   if(i<0)return false;
   const [ice]=l.blocks.splice(i,1);
   // A different obstruction (e.g. water support) must not count as impact.
   if(!plan(s,p.kind).ball){l.blocks.splice(i,0,ice);return false;}
   events.push(breakEvent(s,q,clone));
   momentum=null;return true;
  }
  while(!s.clear){
   const k=phase+(impactEnabled(s)?String(momentum):"")+key(s);if(seen.has(k)){let e=Error("automatic movement cycle");e.code="CYCLE";throw e;}seen.add(k);
   if(phase==="fall"){
    const p=plan(s,"fall");
    if(breakIce(p))continue;
    if(p.ball)momentum="fall";
    else if(momentum==="fall")momentum=null;
    if(p.ball||p.water.length){events.push(apply(s,p));continue;}
    phase="slide";continue;
   }
   if(phase==="slide"){
    const p=plan(s,"slide");
    if(breakIce(p)){phase="fall";continue;}
    momentum=p.ball?"slide":null;
    if(p.ball||p.water.length){events.push(apply(s,p));phase="fall";continue;}
    phase="rise";continue;
   }
   if(canRise(s)){momentum=null;let from=clone(s.ball);s.ball.z--;events.push({kind:"rise",state:clone(s),ballMove:{from,to:clone(s.ball)},waterMoves:[]});continue;}
   const p=plan(s,"slide");if(p.ball||p.water.length){momentum=p.ball?"slide":null;events.push(apply(s,p));phase="fall";continue;}break;
  }return events;
 }
 return {plan,apply,canRise,settle};
}

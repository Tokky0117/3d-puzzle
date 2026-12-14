// Exact layer decomposition for ordinary boards only. Lower layers are untouched
// until treasure first arrives; after descent, upper actions cannot affect it.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {createNaturalPhysics} from '../layered-test/natural-physics.mjs';
const physics=createNaturalPhysics(),game=createNaturalGame(physics),copy=x=>JSON.parse(JSON.stringify(x)),key=p=>p.join(',');
const occupied=l=>l.blocks.flatMap(b=>b.cells);
function ordinary(stage){
 if(stage.layers.some(l=>l.holes.length!==1||l.caves?.length||l.blocks.some(b=>b.ice))||stage.waters?.length||stage.stones?.length||stage.winds?.length)throw Error('ordinary single-hole layers required');
}
function limits(cap,maxMoves){if(!Number.isSafeInteger(cap)||cap<1||!Number.isSafeInteger(maxMoves)||maxMoves<0)throw Error('invalid limits');}
// The dummy lower board has exactly the actual next layer's blocking cells.
// Its subsequent motion is irrelevant: stop at first crossing, not final rest.
export function transferProfile(n,layer,entry,{blocked=[],last=false,cap=12000,maxMoves=24}={}){
 limits(cap,maxMoves);const blockedKeys=new Set(blocked.map(key));
 if(occupied(layer).some(p=>key(p)===key(entry)))return {status:'blocked-entry',visited:0,expanded:0,exits:[]};
 const layers=[copy(layer)];
 if(!last)layers.push({holes:[[0,0]],blocks:blocked.map(p=>({fixed:true,cells:[p.slice()]})),caves:[]});
 const initial={n,layers,ball:{z:0,p:entry.slice()},waters:[],stones:[],winds:[]};ordinary(initial);
 const targets=new Set();let h=layer.holes[0].slice();
 for(let t=0;t<4;t++){if(last||!blockedKeys.has(key(h)))targets.add(last?'goal':key(h));h=[n-1-h[1],h[0]];}
 function crossing(r){
  if(last)return r.state.clear?'goal':null;
  for(const e of r.events)for(const m of e.motions??[])if(m.actor==='ball'&&m.from.z===0&&m.to?.z===1)return key(m.to.p);
  return null;
 }
 const start=physics.settle(initial),first=crossing(start);
 const settled=first!==null?null:start.state.ball.p.slice();
 if(first!==null)return {status:'all-exits-solved',visited:1,expanded:0,settled,exits:[{p:last?null:first.split(',').map(Number),shortest:0,path:[]}]};
 if(start.state.failed)throw Error('ordinary settlement failed');
 if(!targets.size)return {status:'complete-within-depth',visited:1,expanded:0,settled,exits:[]};
 const nodes=[{s:start.state,parent:-1,a:null,depth:0}],seen=new Set([game.key(start.state)]),found=new Map();
 let expanded=0,status='complete-within-depth';
 function path(i){const out=[];while(nodes[i].parent!==-1){out.push(nodes[i].a);i=nodes[i].parent;}return out.reverse();}
 search:for(let i=0;i<nodes.length;i++){
  const node=nodes[i];if(node.depth>=maxMoves)continue;expanded++;
  for(const a of game.actions(node.s)){
   const r=game.apply(node.s,a);if(!r||r.state.failed)continue;
   const exit=crossing(r);
   if(exit!==null){
    if(!targets.has(exit))throw Error('unexpected exit');
    if(!found.has(exit))found.set(exit,{p:last?null:exit.split(',').map(Number),shortest:node.depth+1,path:[...path(i),a]});
    if(found.size===targets.size){status='all-exits-solved';break search;}
    continue;
   }
   if(r.state.ball.z!==0||r.state.clear)throw Error('missed crossing');
   const k=game.key(r.state);if(seen.has(k))continue;
   if(seen.size>=cap){status='limit';break search;}
   seen.add(k);nodes.push({s:r.state,parent:i,a,depth:node.depth+1});
  }
 }
 return {status,visited:seen.size,expanded,settled,exits:[...found.values()]};
}
export function solveOrdinaryLayers(stage,{cap=12000,maxMoves=24}={}){
 ordinary(stage);limits(cap,maxMoves);game.initial(stage);
 const cache=new Map();let visited=0,expanded=0,incomplete=false;
 function visit(z,p){
  const k=z+':'+key(p);if(cache.has(k))return cache.get(k).best;
  const last=z===stage.layers.length-1;
  const profile=transferProfile(stage.n,stage.layers[z],p,{blocked:last?[]:occupied(stage.layers[z+1]),last,cap,maxMoves});
  visited+=profile.visited;expanded+=profile.expanded;if(profile.status==='limit')incomplete=true;
  let best=null;const choices=[];
  for(const e of profile.exits){
   const suffix=last?{shortest:0,path:[],entries:[]}:visit(z+1,e.p);
   const total=suffix?e.shortest+suffix.shortest:null;
   choices.push({p:e.p,local:e.shortest,remaining:suffix?.shortest??null,total});
   if(total!==null&&total<=maxMoves&&(!best||total<best.shortest))best={shortest:total,path:[...e.path.map(a=>({...a,z})),...suffix.path],entries:[{z,entry:p,settled:profile.settled,exit:e.p,moves:e.shortest},...suffix.entries]};
  }
  cache.set(k,{z,entry:p,profile,choices,best});return best;
 }
 const best=visit(0,stage.ball.p);
 if(best){let s=game.initial(stage);for(const a of best.path){const r=game.apply(s,a);if(!r||r.state.failed)throw Error('combined path invalid');s=r.state;}if(!s.clear)throw Error('combined path not clear');}
 return {status:incomplete?'limit':best?'solved':'no-solution-within-depth',best,visited,expanded,profiles:[...cache.values()].map(({best,...row})=>row)};
}

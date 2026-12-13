import {pathToFileURL} from 'node:url';
import {createNaturalGame} from './natural-game.mjs';

export function largeBoardFixture(n, depth, workload='solve'){
 const state={
  n,
  ball:{z:0,p:[0,n-1]},
  layers:Array.from({length:depth},()=>({holes:[[n-1,0]],blocks:[]})),
 };
 if(workload==='load'){
  // The covered top-layer hole stays blocked under every legal rotation.
  state.layers[0].blocks.push({fixed:true,cells:[[n-1,0]]});
  for(const [x,y] of [[1,1],[3,1],[5,1],[1,3],[3,3],[5,3]]){
   state.layers[0].blocks.push({fixed:false,cells:[[x,y],[x,y+1]]});
  }
 }
 if(workload==='mixed'){
  state.waters=[{z:2,p:[6,n-1],id:1}];
  state.stones=[{z:3,p:[4,n-1],id:2}];
  state.winds=[{p:[2,0],d:[0,1]}];
  state.layers[1].caves=[{cells:[{p:[7,7],openings:[[0,-1],[0,1]]}]}];
  state.layers[2].blocks.push({fixed:true,ice:true,cells:[[4,4]]},{fixed:false,cells:[[3,5],[3,6]]});
 }
 return state;
}

export function fixtures(){
 const P=(z,x,y,id)=>({z,p:[x,y],...(id===undefined?{}:{id})});
 const L=(holes,blocks=[],caves=[])=>({holes,blocks,caves,winds:[]});
 const B=(x,y,fixed=true,ice=false)=>({fixed,cells:[[x,y]],ice});
 const S=(ball,layers,waters=[],stones=[],winds=[])=>({n:3,ball,layers,waters,stones,winds});
 return [
 {name:"rotation",state:S(P(0,0,2),[L([[2,0]])]),cap:2000,expected:"solved",length:2},
 {name:"movable block",state:S(P(0,1,2),[L([[1,1]],[B(1,1,false)])]),cap:2000,expected:"solved",length:4},
 {name:"cap",state:S(P(0,0,2),[L([[2,0]])]),cap:1,expected:"limit"},
 {name:"covered goal",state:S(P(0,0,2),[L([[1,1]],[B(1,1)])]),cap:2000,expected:"unsolvable"},
 {name:"two layers",state:S(P(0,0,2),[L([[2,0]]),L([[2,2]])]),cap:10000},
 {name:"fixed ice and water",state:S(P(0,0,2),[L([[2,0]],[B(1,1,true,true)])],[P(0,1,2,1)]),cap:10000},
 {name:"stone",state:S(P(0,0,2),[L([[2,0]],[B(1,1,true,true)])],[],[P(0,1,2,1)]),cap:10000},
 {name:"wind",state:S(P(0,2,2),[L([[0,0]])],[],[],[{p:[0,2],d:[1,0]}]),cap:10000},
 {name:"cave",state:S(P(0,1,2),[L([[2,0]],[],[{cells:[{p:[1,1],openings:[[0,-1],[0,1]]}]}])]),cap:10000},
 {name:"occupied movement",state:S(P(0,0,2),[L([[2,0]],[B(1,2,false)])],[P(0,2,2,1)]),cap:10000},
 {name:"12x12 three-layer",state:largeBoardFixture(12,3),cap:2000,expected:"solved",length:6},
 {name:"12x12 five-layer",state:largeBoardFixture(12,5),cap:2000,expected:"solved",length:10},
 {name:"12x12 five-layer mixed",state:largeBoardFixture(12,5,"mixed"),cap:5000,expected:"solved",length:8},
 {name:"12x12 five-layer search cap",state:largeBoardFixture(12,5,"load"),cap:256,expected:"limit"},
 ];
}
function run(create,fixtures){
 const g=create(),out=[];
 const assert=(v,m)=>{if(!v)throw Error(m);};
 for(const f of fixtures()){
  const root=g.initial(f.state),key=g.key(root),r=g.solve(root,f.cap);
  if(f.expected)assert(r.status===f.expected,f.name+" status "+r.status);
  if(f.length!==undefined)assert(r.path.length===f.length,f.name+" length "+r.path.length);
  let t=root;
  for(const a of r.path){assert(g.legal(t,a),"illegal witness");const next=g.apply(t,a);assert(next&&!next.state.failed,"failed witness");t=next.state;}
  if(r.status==="solved")assert(t.clear,"witness not clear");
  assert(g.key(root)===key,"root mutated");
  assert(g.apply(root,{kind:"rotate",z:root.ball.z+1,d:1})===null,"lower layer action allowed");
  out.push({name:f.name,status:r.status,length:r.path.length,visited:r.visited});
 }
 const base=g.initial(fixtures()[0].state);
 assert(g.key(base)!==g.key({...base,riseSupport:99}),"support omitted");
 assert(g.key(base)!==g.key({...base,failed:true}),"failed omitted");
 const block=g.initial(fixtures()[9].state);
 assert(!g.legal(block,{kind:"move",z:0,i:0,d:1}),"water occupied cell allowed");
 assert(!g.legal(block,{kind:"move",z:0,i:0,d:3}),"treasure occupied cell allowed");
 return out;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 console.log('natural game fixtures:',JSON.stringify(run(createNaturalGame,fixtures)));
}

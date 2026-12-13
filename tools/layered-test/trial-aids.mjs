import {createGameStorage} from './gamefactory-storage.mjs';
import {floorPoint,worldPoint} from './hole-discovery.mjs';
import {aidTargets} from './trial-aid-targets.mjs';
export const AID_KEY='layered-puzzle:trial-aids:v1';
export const MAX_CHECKPOINT_MOVES=2000;
const copy=v=>JSON.parse(JSON.stringify(v));
const validAction=(a,n,count)=>a&&Number.isInteger(a.z)&&a.z>=0&&a.z<count&&(
 a.kind==='rotate'&&(a.d===1||a.d===-1)||
 a.kind==='move'&&Number.isInteger(a.i)&&a.i>=0&&Number.isInteger(a.d)&&a.d>=0&&a.d<=3||
 a.kind==='insert'&&a.z===0&&Array.isArray(a.p)&&a.p.length===2&&a.p.every(x=>Number.isInteger(x)&&x>=0&&x<n));
export function replayCheckpoint(E,stage,actions,{keepHistory=true}={}){
 if(!Array.isArray(actions)||actions.length>MAX_CHECKPOINT_MOVES)return null;
 try{
  let state=E.initialFormal(stage);const history=[];
  for(const a of actions){
   if(state.clear||!validAction(a,stage.n,stage.layers.length))return null;
   const r=E.tryAct(state,a);if(r.status!=='ok')return null;
   if(keepHistory)history.push(E.clone(state));
   if(a.kind==='rotate')r.state.layers[a.z].woodTurn=((state.layers[a.z].woodTurn||0)+a.d+4)%4;
   state=r.state;
  }
  if(state.clear||state.moves!==actions.length)return null;
  return {state,history,actions:copy(actions)};
 }catch{return null;}
}
export function createAidStore(storage,stages){
 const stageMap=new Map(stages.filter(s=>s.id&&Object.hasOwn(aidTargets,s.id)).map(s=>[s.id,s]));
 const rows=new Map(),io=createGameStorage(storage,AID_KEY,{invalidReadUnavailable:true});
 {
  const saved=io.read();
  if(saved?.version===1&&saved.records&&typeof saved.records==='object')for(const [id,st] of stageMap){
   const r=saved.records[id];if(!r||typeof r!=='object')continue;
   const point=r.checkpoint===true&&Array.isArray(r.point)&&r.point.length<=MAX_CHECKPOINT_MOVES&&r.point.every(a=>validAction(a,st.n,st.layers.length))?copy(r.point):null;
   rows.set(id,{undo:r.undo===true,checkpoint:r.checkpoint===true,point});
  }
 }
 function persist(){
  io.write({version:1,records:Object.fromEntries(rows)});
 }
 const row=id=>rows.get(id)??{undo:false,checkpoint:false,point:null};
 return {
  get available(){return io.available;},
  enabled(id,kind){return !stageMap.has(id)?kind==='undo':row(id)[kind]===true;},
  observe(id,state){
   if(!stageMap.has(id)||state.clear)return [];
   const r=row(id),z=state.ball.z,p=floorPoint(state.n,state.ball.p,state.layers[z].woodTurn||0),unlocked=[];
   for(const kind of ['undo','checkpoint']){
    const target=aidTargets[id][kind];
    if(!r[kind]&&target.z===z&&String(target.p)===String(p)){r[kind]=true;unlocked.push(kind);}
   }
   if(unlocked.length){rows.set(id,r);persist();}return unlocked;
  },
  markers(id,state,z){
   if(!stageMap.has(id))return [];
   return ['undo','checkpoint'].filter(kind=>!row(id)[kind]&&aidTargets[id][kind].z===z).map(kind=>({kind,p:worldPoint(state.n,aidTargets[id][kind].p,state.layers[z].woodTurn||0)}));
  },
  hasPoint(id){return stageMap.has(id)&&row(id).checkpoint&&row(id).point!==null;},
  save(id,state,actions){
   if(!stageMap.has(id)||!row(id).checkpoint||state.clear||!Array.isArray(actions)||actions.length!==state.moves||actions.length>MAX_CHECKPOINT_MOVES||!actions.every(a=>validAction(a,state.n,state.layers.length)))return false;
   const r=row(id);r.point=copy(actions);rows.set(id,r);persist();return true;
  },
  restore(id,E){
   if(!stageMap.has(id)||!row(id).checkpoint||row(id).point===null)return null;
   return replayCheckpoint(E,stageMap.get(id),row(id).point);
  }
 };
}

// Current policy: one unconditional checkpoint per stage. The old aid store
// remains for historical regression only; its unlock flags are not consulted.
export const CHECKPOINT_KEY='layered-puzzle:checkpoints:v1';
export function createCheckpointStore(storage,stages){
 const stageMap=new Map(stages.filter(s=>s.id).map(s=>[s.id,s]));
 const rows=new Map(),io=createGameStorage(storage,CHECKPOINT_KEY,{invalidReadUnavailable:true});
 const saved=io.read(),old=createGameStorage(storage,AID_KEY).read();
 const valid=(st,point)=>Array.isArray(point)&&point.length<=MAX_CHECKPOINT_MOVES&&point.every(a=>validAction(a,st.n,st.layers.length));
 for(const [id,st] of stageMap){
  const point=saved?.version===1?saved.records?.[id]:null;
  const legacy=old?.version===1?old.records?.[id]?.point:null;
  if(valid(st,point))rows.set(id,copy(point));
  else if(valid(st,legacy))rows.set(id,copy(legacy));
 }
 return {
  get available(){return io.available;},
  hasPoint(id){return rows.has(id);},
  save(id,state,actions,E){
   const st=stageMap.get(id);
   if(!st||state.clear||state.failed||!valid(st,actions)||actions.length!==state.moves)return false;
   const replay=replayCheckpoint(E,st,actions,{keepHistory:false});
   if(!replay||replay.state.failed)return false;
   const next=new Map(rows);next.set(id,copy(actions));
   if(!io.write({version:1,records:Object.fromEntries(next)}))return false;
   rows.set(id,copy(actions));return true;
  },
  restore(id,E){
   if(!stageMap.has(id)||!rows.has(id))return null;
   const r=replayCheckpoint(E,stageMap.get(id),rows.get(id),{keepHistory:false});
   return r&&!r.state.failed?r:null;
  }
 };
}

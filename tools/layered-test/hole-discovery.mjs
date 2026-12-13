import {createGameStorage} from './gamefactory-storage.mjs';
// Permanent discoveries use original floor coordinates, independent of rotation/Undo.
export const HOLE_KEY='layered-puzzle:discovered-holes:v1';
export function floorPoint(n,p,turn=0){
 let q=[...p];for(let i=0;i<((turn%4)+4)%4;i++)q=[q[1],n-1-q[0]];return q;
}
export function worldPoint(n,p,turn=0){
 let q=[...p];for(let i=0;i<((turn%4)+4)%4;i++)q=[n-1-q[1],q[0]];return q;
}
const key=(z,p)=>z+':'+p.join(',');
const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
const occupied=(l,p)=>l.blocks.some(b=>b.cells.some(c=>same(c,p)))||
 (l.caves??[]).some(c=>c.cells.some(cell=>same(cell.p,p)));
export function createDiscoveryStore(storage,stages){
 const allowed=new Map(stages.filter(s=>s.id).map(s=>[s.id,new Set(s.layers.flatMap((l,z)=>l.holes.map(p=>key(z,p))))]));
 const io=createGameStorage(storage,HOLE_KEY,{invalidReadUnavailable:true}),records=new Map();
 {
  const saved=io.read();
  if(saved?.version===1&&saved.records&&typeof saved.records==='object'){
   for(const [id,valid] of allowed){const row=saved.records[id];if(Array.isArray(row))records.set(id,new Set(row.filter(k=>valid.has(k))));}
  }
 }
 function persist(){
  io.write({version:1,records:Object.fromEntries([...records].map(([id,set])=>[id,[...set].sort()]))});
 }
 return {
  get available(){return io.available;},
  observe(id,state){
   const valid=allowed.get(id);if(!valid)return false;
   const set=records.get(id)??new Set();let changed=false;
   for(const [z,l] of state.layers.entries())for(const p of l.holes){
    const k=key(z,floorPoint(state.n,p,l.woodTurn||0));
    if(!occupied(l,p)&&valid.has(k)&&!set.has(k)){set.add(k);changed=true;}
   }
   if(changed){records.set(id,set);persist();}return changed;
  },
  covered(id,state,z){
   const set=records.get(id),l=state.layers[z];if(!set||!l)return [];
   return l.holes.filter(p=>occupied(l,p)&&set.has(key(z,floorPoint(state.n,p,l.woodTurn||0))));
  }
 };
}

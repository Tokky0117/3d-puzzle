// Permanent discoveries use original floor coordinates, independent of rotation/Undo.
export const HOLE_KEY='layered-puzzle:discovered-holes:v1';
export function floorPoint(n,p,turn=0){
 let q=[...p];for(let i=0;i<((turn%4)+4)%4;i++)q=[q[1],n-1-q[0]];return q;
}
export function worldPoint(n,p,turn=0){
 let q=[...p];for(let i=0;i<((turn%4)+4)%4;i++)q=[n-1-q[1],q[0]];return q;
}
const key=(z,p)=>z+':'+p.join(',');
const occupied=(l,p)=>l.blocks.some(b=>b.cells.some(c=>c[0]===p[0]&&c[1]===p[1]));
export function createDiscoveryStore(storage,stages){
 const allowed=new Map(stages.filter(s=>s.id).map(s=>[s.id,new Set(s.layers.flatMap((l,z)=>l.holes.map(p=>key(z,p))))]));
 let available=!!storage;const records=new Map();
 try{
  const saved=JSON.parse(storage?.getItem(HOLE_KEY)||'null');
  if(saved?.version===1&&saved.records&&typeof saved.records==='object'){
   for(const [id,valid] of allowed){const row=saved.records[id];if(Array.isArray(row))records.set(id,new Set(row.filter(k=>valid.has(k))));}
  }
 }catch{available=false;}
 function persist(){
  try{if(!storage)throw Error('storage unavailable');storage.setItem(HOLE_KEY,JSON.stringify({version:1,records:Object.fromEntries([...records].map(([id,set])=>[id,[...set].sort()]))}));available=true;}
  catch{available=false;}
 }
 return {
  get available(){return available;},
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

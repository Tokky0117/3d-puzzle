// Discrete simultaneous movement arbitration v0.1. Caller supplies unique actor IDs,
// destination keys, ranks, current occupant (null if empty), and capture permission.
// Shorter distance wins; larger alignment breaks ties; equally ranked leaders stop.
// Occupied dependency rings never exchange positions. No geometry or game rules here.
export function resolveMoves(proposals){
 const claims=new Map(),candidates=new Map();
 for(const p of proposals){const a=claims.get(p.target)||[];a.push(p);claims.set(p.target,a);}
 for(const a of claims.values()){
  a.sort((p,q)=>p.distance===q.distance?q.alignment-p.alignment:p.distance<q.distance?-1:1);
  if(a.length===1||a[0].distance!==a[1].distance||a[0].alignment!==a[1].alignment)candidates.set(a[0].id,a[0]);
 }
 const memo=new Map(),visiting=new Set(),ring=new Set(),stack=[];
 function canMove(id){
  if(memo.has(id))return memo.get(id);
  if(visiting.has(id)){for(const k of stack.slice(stack.indexOf(id)))ring.add(k);return false;}
  const p=candidates.get(id);if(!p)return false;
  visiting.add(id);stack.push(id);
  const ok=p.occupant===null|| (candidates.has(p.occupant)&&canMove(p.occupant))||p.canCapture;
  stack.pop();visiting.delete(id);memo.set(id,ok&&!ring.has(id));return memo.get(id);
 }
 return [...candidates.keys()].filter(canMove);
}

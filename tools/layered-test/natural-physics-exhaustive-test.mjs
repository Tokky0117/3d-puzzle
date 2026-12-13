import {createNaturalPhysics} from './natural-physics.mjs';
function verifySmallBoards(create){
 const {settle}=create();const cells=Array.from({length:9},(_,i)=>[i%3,Math.floor(i/3)]);
 const body=(i,id)=>({z:0,p:cells[i].slice(),...(id===undefined?{}:{id})});
 const key=o=>o.p.join(",");
 let count=0;
 for(const exit of ["drain","block"])for(let goal=0;goal<9;goal++)for(let b=0;b<9;b++)for(let w=0;w<9;w++)for(let st=0;st<9;st++){
  if(st===b||st===w)continue;
  const s={n:3,ball:body(b),waters:[body(w,1)],stones:[body(st,1)],layers:[{holes:[cells[goal]],blocks:[]}]};
  const before=JSON.stringify(s),opt={nonTreasureExit:exit,heldExit:exit==="drain"?"clear":"block"},r=settle(s,opt),t=r.state;
  const fail=msg=>{throw Error(msg+" "+before+" "+JSON.stringify(opt));};
  if(JSON.stringify(s)!==before)fail("input mutation");
  if(t.failed)fail("unexpected single-layer cycle");
  if([...t.waters,...t.stones,...(t.clear?[]:[t.ball])].some(o=>o.z!==0||o.p.some(v=>v<0||v>=3)))fail("invalid position");
  if(t.stones.some(o=>t.waters.some(w=>key(o)===key(w))||!t.clear&&key(o)===key(t.ball)))fail("stone overlap");
  if(!t.clear){
   const carrier=t.waters.find(w=>key(w)===key(t.ball));
   if((carrier?.id??null)!==t.heldBy)fail("retention mismatch");
   if(settle(t,opt).events.length!==0)fail("unstable terminal");
  }
  if(JSON.stringify(settle(s,opt))!==JSON.stringify(r))fail("nondeterministic");
  count++;
 }
 return count;
}
console.log('natural physics exhaustive cases:',verifySmallBoards(createNaturalPhysics));

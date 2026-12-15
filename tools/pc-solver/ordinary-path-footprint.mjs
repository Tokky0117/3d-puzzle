// Diagnostic for a representative legal solution. A piece outside this
// region may still act as a wall or prevent a shortcut.
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const game=createNaturalGame();
function footprint(stage,path){
 const cells=new Set(),blocks=new Set(),n=stage.n;
 let s=game.initial(stage),turns=0;
 function loc(x,y){
  for(let i=0;i<turns;i++) [x,y]=[y,n-1-x];
  return y*n+x;
 }
 for(const a of path){
  const {start,state}=game.apply(s,a,{withStart:true});
  if(a.kind==='rotate')turns=(turns+a.d+4)%4;
  else for(const v of [s,start])for(const p of v.layers[0].blocks[a.i].cells)blocks.add(loc(...p));
  const [x,y]=start.ball.p;
  assert.equal(state.ball.p[0],x);
  for(let row=y;row<=state.ball.p[1];row++)cells.add(loc(x,row));
  s=state;
 }
 assert(s.clear);
 const all=[...cells,...blocks],width=a=>Math.max(...a)-Math.min(...a)+1;
 return {ball:cells.size,movedCells:blocks.size,width:width(all.map(x=>x%n)),height:width(all.map(x=>Math.floor(x/n)))};
}
const input=new URL('./joint-trials/dependency-12.json',import.meta.url);
const rows=JSON.parse(readFileSync(input)).rows.filter(x=>x.audit);
for(const {index,stage,path,audit} of rows){
 const [x,y]=stage.ball.p,[u,v]=stage.layers[0].holes[0];
 console.log(JSON.stringify({index,shortest:audit.shortest,essential:audit.essential.length,
  occupied:stage.layers[0].blocks.reduce((sum,p)=>sum+p.cells.length,0),
  manhattan:Math.abs(x-u)+Math.abs(y-v),...footprint(stage,path)}));
}

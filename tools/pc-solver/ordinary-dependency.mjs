import {screen} from './ordinary-prune.mjs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const game=createNaturalGame();
const dirs=[[0,-1],[1,0],[0,1],[-1,0]];
// Translate a reference solution back into board coordinates. Intercept
// the cells that must be vacated for a slide on this particular route.
export function obstacles(stage,path){
 const {n}=stage,l=stage.layers[0],cell=([x,y])=>y*n+x;
 const blocked=new Set([cell(stage.ball.p),cell(l.holes[0]),...l.blocks.flatMap(b=>b.cells.map(cell))]);
 const targets=new Set();
 let turns=0,s=game.initial(stage);
 for(const a of path){
  if(a.kind==='rotate')turns=(turns+a.d+4)%4;
  else for(const [x,y] of s.layers[0].blocks[a.i].cells){
   let u=x+dirs[a.d][0],v=y+dirs[a.d][1];
   for(let j=0;j<turns;j++)[u,v]=[v,n-1-u];
   const p=v*n+u;if(!blocked.has(p))targets.add(p);
  }
  s=game.apply(s,a).state;
 }
 if(!s.clear)throw Error('invalid reference path');
 const pieces=new Map();
 function grow(cells){
  const key=cells.join(',');
  if(pieces.has(key))return;
  pieces.set(key,cells.map(c=>[c%n,Math.floor(c/n)]));
  if(cells.length===4)return;
  for(const c of cells)for(const [dx,dy] of dirs){
   const x=c%n+dx,y=Math.floor(c/n)+dy,p=y*n+x;
   if(x>=0&&x<n&&y>=0&&y<n&&!blocked.has(p)&&!cells.includes(p))grow([...cells,p].sort((a,b)=>a-b));
  }
 }
 for(const p of targets)grow([p]);
 return [...pieces.values()].sort((a,b)=>a.length-b.length);
}
export function addBlock(stage,cells){
 const layer=stage.layers[0];
 return {...stage,layers:[{...layer,blocks:[...layer.blocks,{fixed:false,cells}]}]};
}
export function strengthen(stage,path,{cap=8000}={}){
 const base=screen(stage,path.length,cap);
 if(base.status!=='solved')return {status:base.status};
 const attempts=[],accepted=[];
 for(const cells of obstacles(stage,path)){
  const candidate=addBlock(stage,cells);
  const r=screen(candidate,null,cap);
  const trial={cells,status:r.status};attempts.push(trial);
  if(r.status!=='solved')continue;
  Object.assign(trial,{shortest:r.shortest,essential:r.essential,minSlides:r.minSlides,active:r.active.length});
  if(r.shortest>=path.length&&r.minSlides>=base.minSlides&&r.essential.includes(stage.layers[0].blocks.length)&&base.essential.every(i=>r.essential.includes(i)))accepted.push(trial);
 }
 accepted.sort((a,b)=>b.essential.length-a.essential.length||b.minSlides-a.minSlides||b.shortest-a.shortest||b.active-a.active);
 return {status:accepted.length?'selected':'no-selection',best:accepted[0],attempts};
}

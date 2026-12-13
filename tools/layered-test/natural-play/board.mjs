import {createRenderer,makeNaturalView} from '../gamefactory-graphics.mjs';

function pickProjectedBlock(state,view,x,y){
 const camera=makeNaturalView(state.n,state.layers.length-1);
 const floor=camera.inverse(x*320,y*320,0),roof=camera.inverse(x*320,y*320,1);
 let hit=-1,best=-1;
 for(const [i,block] of state.layers[view].blocks.entries()){
  for(const cell of block.cells){
   let near=0,far=1;
   for(const axis of [0,1]){
    const start=floor[axis],span=roof[axis]-start,min=cell[axis];
    if(Math.abs(span)<1e-9){
     if(start<min||start>min+1)far=-1;
    }else{
     const first=(min-start)/span,last=(min+1-start)/span;
     near=Math.max(near,Math.min(first,last));
     far=Math.min(far,Math.max(first,last));
    }
   }
   if(near<=far&&far>best){best=far;hit=i;}
  }
 }
 return hit;
}

function flatBoard(canvas){
 const context=canvas.getContext('2d');
 function draw(state,view,{i,windArrows=[]}){
  const size=Math.max(1,Math.round(canvas.clientWidth*Math.min(2,window.devicePixelRatio||1)));
  if(canvas.width!==size||canvas.height!==size)canvas.width=canvas.height=size;
  const unit=size/state.n;
  context.setTransform(unit,0,0,unit,0,0);
  const fill=(x,y,w,h,color)=>{
   context.fillStyle=color;
   context.fillRect(x,y,w,h);
  };
  const body=(p,r,color,yOffset=0)=>{
   context.beginPath();
   context.arc(p[0]+.5,p[1]+.5+yOffset,r,0,Math.PI*2);
   context.fillStyle=color;
   context.fill();
  };
  const layer=state.layers[view];
  fill(0,0,state.n,state.n,'#c8b698');
  for(let y=0;y<state.n;y++)for(let x=0;x<state.n;x++)fill(x+.015,y+.015,.97,.97,'#e8d8b9');
  for(const p of layer.holes)body(p,.38,view===state.layers.length-1?'#326953':'#76654e');
  for(const [index,block] of layer.blocks.entries()){
   const color=block.ice?'#91d2e6':block.fixed?'#885f49':i===index?'#f0c36e':'#b38151';
   for(const [x,y] of block.cells)fill(x+.035,y+.035,.93,.93,color);
  }
  for(const cell of (layer.caves??[]).flatMap(group=>group.cells)){
   const [x,y]=cell.p;
   fill(x,y,1,1,'#3f514c');
   body(cell.p,.16,'#a8c7b1');
   for(const [dx,dy] of cell.openings){
    context.beginPath();
    context.moveTo(x+.5,y+.5);
    context.lineTo(x+.5+dx*.5,y+.5+dy*.5);
    context.strokeStyle='#a8c7b1';
    context.lineWidth=.28;
    context.stroke();
   }
  }
  for(const {p:[x,y],d:[dx,dy]} of windArrows){
   context.save();
   context.translate(x+.5,y+.5);
   context.rotate(Math.atan2(dy,dx));
   context.fillStyle='#216d81';
   context.fillRect(-.3,-.04,.38,.08);
   context.beginPath();
   context.moveTo(.35,0);context.lineTo(.04,.16);context.lineTo(.04,-.16);context.fill();
   context.restore();
  }
  for(const stone of state.stones??[])if(stone.z===view)body(stone.p,.45,'#626669');
  for(const water of state.waters??[])if(water.z===view)body(water.p,.45,'#64a6c8');
  if(state.ball.z===view&&!state.clear)body(state.ball.p,.30,'#eab851',state.heldBy!=null?-.12:0);
 }
 return {
  draw,
  pick(state,view,x,y){
   const cell=[Math.floor(x*state.n),Math.floor(y*state.n)].join(',');
   return state.layers[view].blocks.findIndex(block=>block.cells.some(p=>String(p)===cell));
  },
 };
}

export function makeBoard(canvas){
 try{
  const renderer=createRenderer(canvas,{natural:true});
  return {canvas,draw:renderer.draw,pick:pickProjectedBlock};
 }catch{
  const replacement=canvas.cloneNode(false);
  canvas.replaceWith(replacement);
  return {canvas:replacement,...flatBoard(replacement)};
 }
}

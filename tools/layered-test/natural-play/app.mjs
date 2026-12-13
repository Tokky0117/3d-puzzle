import {createNaturalGame} from '../natural-game.mjs';
import {createNaturalPhysics} from '../natural-physics.mjs';
import {makeBoard} from './board.mjs';
import {stages} from './stages.mjs';

const physics=createNaturalPhysics();
const game=createNaturalGame(physics);
const get=id=>document.getElementById(id);
const puzzle=get('puzzle'),navigation=get('layer-nav'),piece=get('piece');
const status=get('status'),movesLabel=get('moves');
const rotationButtons=[...document.querySelectorAll('[data-rotate]')];
const movementButtons=[...document.querySelectorAll('[data-move]')];
const board=makeBoard(get('board'));

let state,view,moves,selected,notice;
const canOperate=()=>!state.clear&&!state.failed&&view<=state.ball.z;
const movableBlocks=()=>state.layers[view].blocks.flatMap((block,i)=>!block.fixed&&!block.ice?[i]:[]);

function windArrows(){
 if(!state.winds?.length&&!state.layers.some(layer=>layer.winds?.length))return [];
 const arrows=[];
 for(const [key,hits] of physics.windField(state)){
  const [depth,cell]=key.split(':');
  if(Number(depth)!==view)continue;
  const p=cell.split(',').map(Number);
  const direction=physics.windChoice(hits).d;
  if(direction&&!physics.caveAt(state,{z:view,p}))arrows.push({p,d:direction});
 }
 return arrows;
}

function draw(){
 board.draw(state,view,{i:selected,windArrows:windArrows()});
 board.canvas.setAttribute('aria-label',
  `${state.n}×${state.n}の盤面、${view+1}層${state.clear?'、クリア':`、宝玉は${state.ball.z+1}層`}`);
}

function render(){
 movesLabel.textContent=`${moves}手`;
 for(const [z,button] of [...navigation.children].entries()){
  const containsTreasure=z===state.ball.z&&!state.clear;
  const observing=z>state.ball.z;
  button.textContent=`${z+1}層${containsTreasure?' · 宝玉':''}${observing?' · 閲覧':''}`;
  button.setAttribute('aria-pressed',String(z===view));
  button.classList.toggle('observing',observing);
 }
 const blocks=movableBlocks();
 if(!blocks.includes(selected))selected=blocks.length===1?blocks[0]:null;
 piece.replaceChildren(
  new Option('積み木を選ぶ',''),
  ...blocks.map((i,index)=>new Option(`積み木 ${index+1}`,String(i))),
 );
 piece.value=selected===null?'':String(selected);
 piece.disabled=!canOperate()||!blocks.length;
 get('move-group').hidden=!blocks.length;
 for(const button of rotationButtons)button.disabled=!game.legal(state,{kind:'rotate',z:view,d:Number(button.dataset.rotate)});
 for(const button of movementButtons){
  button.disabled=selected===null||!game.legal(state,{kind:'move',z:view,i:selected,d:Number(button.dataset.move)});
 }
 status.textContent=notice||(!canOperate()&&!state.clear&&!state.failed?'この層は閲覧のみです。':'');
 draw();
}

function showLayer(z){
 view=z;
 selected=null;
 render();
}

function start(){
 const entry=stages.find(item=>item.id===puzzle.value);
 state=game.initial(entry.stage);
 view=state.ball.z;
 moves=0;
 selected=null;
 notice='';
 navigation.replaceChildren(...state.layers.map((_,z)=>{
  const button=document.createElement('button');
  button.type='button';
  button.dataset.layer=String(z);
  button.addEventListener('click',()=>showLayer(z));
  return button;
 }));
 render();
}

function describe(result,prior){
 const messages=new Set();
 for(const event of result.events){
  if(event.kind==='ice-break')messages.add('氷が割れた');
  if(event.kind==='freeze')messages.add('水球が凍った');
  if(event.kind==='rise')messages.add('宝玉が浮上した');
  if(event.kind==='wind')messages.add('風で移動した');
  if(event.state.heldBy!=null&&event.state.heldBy!==prior.heldBy)messages.add('水球が宝玉を包んだ');
  if(event.motions?.some(({actor,from,to})=>actor==='ball'&&to&&
    !physics.caveAt(event.state,from)&&physics.caveAt(event.state,to)))messages.add('宝玉が洞窟に入った');
 }
 if(result.proofEvents.includes('cave-exit'))messages.add('宝玉が洞窟から出た');
 if(result.state.clear)messages.add('クリア！');
 else if(result.state.failed)messages.add('詰み状態。「最初から」でやり直せます。');
 else if(result.state.ball.z!==prior.ball.z)messages.add(`宝玉は${result.state.ball.z+1}層へ`);
 return [...messages].join('　');
}

function play(action){
 const prior=state;
 const result=game.apply(prior,action);
 if(!result)return;
 state=result.state;
 moves++;
 if(state.ball.z!==prior.ball.z)view=state.ball.z;
 selected=null;
 notice=describe(result,prior);
 render();
}

for(const entry of stages){
 const {n,layers}=entry.stage;
 puzzle.add(new Option(`${entry.title}（${n}×${n}・${layers.length}層）`,entry.id));
}
puzzle.addEventListener('change',start);
get('reset').addEventListener('click',start);
piece.addEventListener('change',()=>{
 selected=piece.value===''?null:Number(piece.value);
 render();
});
for(const button of rotationButtons){
 button.addEventListener('click',()=>play({kind:'rotate',z:view,d:Number(button.dataset.rotate)}));
}
for(const button of movementButtons){
 button.addEventListener('click',()=>play({kind:'move',z:view,i:selected,d:Number(button.dataset.move)}));
}
board.canvas.addEventListener('click',event=>{
 if(!canOperate())return;
 const rect=board.canvas.getBoundingClientRect();
 const hit=board.pick(state,view,(event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height);
 if(!movableBlocks().includes(hit))return;
 selected=hit;
 render();
});
start();
new ResizeObserver(draw).observe(board.canvas);

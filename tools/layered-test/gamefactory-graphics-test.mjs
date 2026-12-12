import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeEngine,stages} from './engine.mjs';
import {trialStages} from './trial-stages.mjs';
import {iceStages} from './ice-stages.mjs';
import {initialWaterStages} from './initial-water-stages.mjs';
import {certifiedSpecialStages} from './certified-special-stages.mjs';
import * as old from './graphics-reference-test-data.mjs';
import * as now from './gamefactory-graphics.mjs';
const E=makeEngine(),A=old.geometry(),B=now.geometry();let views=0,meshes=0;
for(const n of [2,3,4,6,8,10,12])for(const below of [0,1,2]){
 const p=old.makeView(n,below),q=now.makeView(n,below);
 for(const x of [0,n/2,n])for(const y of [0,n/2,n])for(const z of [-below*1.12,0,1]){
  assert.deepEqual(q.point(x,y,z),p.point(x,y,z));assert.deepEqual(q.inverse(...p.point(x,y,z),z),p.inverse(...p.point(x,y,z),z));views++;
 }}
for(const st of [...stages,...trialStages,...iceStages,...initialWaterStages,...certifiedSpecialStages]){
 const state=E.initialFormal(st);
 for(let view=0;view<state.layers.length;view++)for(let z=view;z<state.layers.length;z++){
  for(const preview of [{},{angle:.35,i:0,dx:.2,dy:-.1,legalHoles:state.layers[view].holes,coveredHoles:state.layers[view].holes,aidMarkers:[{kind:'undo',p:[0,0]}]}]){
   assert.deepEqual(B.layer(state,z,view,preview),A.layer(state,z,view,preview),st.name);meshes++;
  }
 }
}
const water=E.initialFormal(stages[5]);water.waters=[{id:1,z:water.ball.z,p:water.ball.p.slice()}];
for(let z=0;z<water.layers.length;z++){assert.deepEqual(B.layer(water,z,0),A.layer(water,z,0));meshes++;}
function mock(){const log=[];const gl=new Proxy({getContextAttributes:()=>({stencil:true}),createShader:t=>({t}),createProgram:()=>({program:1}),createBuffer:()=>({buffer:1}),getShaderParameter:()=>true,getProgramParameter:()=>true,getAttribLocation:(_p,n)=>n,getUniformLocation:(_p,n)=>n},{get(t,k){if(k in t)return (...args)=>{log.push([k,...args]);return t[k](...args);};if(k===String(k).toUpperCase())return k;return (...args)=>log.push([k,...args]);}});return {canvas:{getContext:(...args)=>{log.push(['getContext',...args]);return gl;},clientWidth:320,width:320,height:320},log};}
globalThis.window={devicePixelRatio:1};const l=mock(),r=mock();old.createRenderer(l.canvas).draw(water,0);now.createRenderer(r.canvas).draw(water,0);assert.deepEqual(r.log,l.log);delete globalThis.window;
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8'),html=read('index.html'),sw=read('sw.js');
assert.ok(html.includes('from "./gamefactory-graphics.mjs"'));assert.ok(!html.includes('function geometry()'));for(const p of ['gamefactory-graphics.mjs','vendor/gamefactory/graphics.mjs'])assert.ok(sw.includes("'"+p+"'"));
console.log('GameFactory production graphics parity: '+views+' projection cases / '+meshes+' exact mesh cases / WebGL mock call trace');

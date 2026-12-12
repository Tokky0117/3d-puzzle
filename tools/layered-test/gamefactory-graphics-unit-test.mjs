import assert from 'node:assert/strict';
import {perspectiveCoordinates,normalize,cross3,hexRgba,triangle,transformMesh,circlePoints,clipPolygon,segmentDistance,linkProgram} from './vendor/gamefactory/graphics.mjs';
let checks=0;const near=(a,b)=>{assert.ok(Math.abs(a-b)<1e-9);checks++;};
for(const n of [2,4,8,12]){const p=perspectiveCoordinates({origin:[n/2,n/2],center:[160,136],D:3.4*n,c:Math.cos(Math.PI/6),s:Math.sin(Math.PI/6),scale:20});
 for(const x of [0,n/2,n])for(const y of [0,n/2,n])for(const z of [-2,0,1]){const q=p.inverse(...p.point(x,y,z),z);near(q[0],x);near(q[1],y);}}
assert.deepEqual(normalize([0,0,0]),[0,0,0]);assert.deepEqual(cross3([1,0,0],[0,1,0]),[0,0,1]);
assert.deepEqual(hexRgba('#ff0080',.5),[1,0,128/255,.5]);let m=[];triangle(m,[0,0,0],[1,0,0],[0,1,0],[1,1,1,1]);assert.equal(m.length,42);assert.deepEqual(m.slice(3,6),[0,0,1]);transformMesh(m,[0,0],Math.PI/2,2,3,4);near(m[0],2);near(m[1],3);near(m[2],4);near(m[14],2);near(m[15],4);
assert.throws(()=>transformMesh([1],[0,0]));assert.equal(circlePoints(0,0,0,1).length,48);
assert.deepEqual(clipPolygon([[0,0],[2,0],[2,2],[0,2]],0,1,1),[[1,0],[2,0],[2,2],[1,2]]);near(segmentDistance([1,2],[0,0],[2,0]),2);near(segmentDistance([3,4],[0,0],[0,0]),5);
const calls=[];let fail='';const gl={VERTEX_SHADER:1,FRAGMENT_SHADER:2,COMPILE_STATUS:3,LINK_STATUS:4,createShader:t=>({t}),shaderSource:(s,v)=>calls.push(v),compileShader:()=>{},getShaderParameter:()=>fail!=='compile',getShaderInfoLog:()=> 'compile error',createProgram:()=>({}),attachShader:()=>{},linkProgram:()=>{},getProgramParameter:()=>fail!=='link',getProgramInfoLog:()=> 'link error',useProgram:p=>calls.push(p)};
assert.ok(linkProgram(gl,'v','f'));assert.deepEqual(calls.slice(0,2),['v','f']);fail='compile';assert.throws(()=>linkProgram(gl,'v','f'),/compile error/);fail='link';assert.throws(()=>linkProgram(gl,'v','f'),/link error/);
console.log('GameFactory graphics primitives: pass, '+checks+' numeric checks plus mesh and GL mock assertions');

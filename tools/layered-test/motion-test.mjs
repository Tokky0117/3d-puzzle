import {makeEngine,stages} from './engine.mjs';
import {stageWitness} from './test-stage-witness.mjs';
import {motionMath,dragMath} from "./gamefactory-motion.mjs";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
function testMotion(motionMath,makeEngine,stages){
 let count=0;const M=motionMath(),E=makeEngine(),ok=(v,m)=>{if(!v)throw Error(m);count++;},close=(a,b)=>Math.abs(a-b)<1e-8;
 for(const stop of [true,false]){ok(close(M.roll(0,stop),0)&&close(M.roll(1,stop),1),"endpoints");for(let i=1;i<=100;i++)ok(M.roll(i/100,stop)>=M.roll((i-1)/100,stop),"monotone");for(const t of [.2,.5,.8]){let e=1e-6,left=(M.roll(t,stop)-M.roll(t-e,stop))/e,right=(M.roll(t+e,stop)-M.roll(t,stop))/e;ok(Math.abs(left-right)<.0001,"continuous velocity");}ok(M.roll(.5+1e-4,stop)>M.roll(.5,stop),"no middle pause");}
 ok(M.jolt(0,1)===0&&Math.abs(M.jolt(1,1))<1e-8&&M.jolt(.2,1)>0&&M.jolt(.7,1)<0,"damped rebound");
 for(const n of [4,6,8])for(const sign of [-1,1]){const p=[1.5,2.68,.32],v=M.rotate(p,n,sign*Math.PI/2);const target=sign===1?[n-2.68,1.5,.32]:[2.68,n-1.5,.32];ok(v.every((x,i)=>close(x,target[i])),"rotated offset preserved");}
 const frames=[{kind:"slide",state:{ball:{z:0}}},{kind:"slide",state:{ball:{z:0}}},{kind:"fall",state:{ball:{z:1}}},{kind:"slide",state:{ball:{z:1}}},{kind:"slide",state:{ball:{z:1}}},{kind:"goal",state:{ball:{z:1}}}];
 const groups=M.runs(frames);ok(groups.length===4&&groups[0].frames.length===2&&groups[2].frames.length===2,"runs grouped");ok(groups.flatMap(g=>g.frames).every((f,i)=>f===frames[i]),"order preserved");ok(groups[0].next==="fall"&&groups[2].next==="goal","fall boundaries");
 let multi=0;for(const st of stages){let s=E.initial(st),sol=stageWitness(E,st);ok(sol.status==="solved","stored or bounded witness: "+st.name+" "+sol.status);for(const a of sol.path){const r=E.act(s,a);const gs=M.runs(r.frames.slice(1));ok(gs.flatMap(g=>g.frames).every((f,i)=>f===r.frames[i+1]),"actual frame sequence");multi+=gs.filter(g=>g.frames.length>1).length;s=r.state;}ok(s.clear,"replay");}ok(multi>0,"actual multi-cell runs");
 return count;
}
console.log('Motion assertions passed:',testMotion(motionMath,makeEngine,stages));

// Compare the actual production adapter with the previous prototype-24 formulas.
function legacyDragMath(){
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),dirs=[[0,-1],[1,0],[0,1],[-1,0]];
 function rotation(start,end,center,sign){const a=Math.atan2(start[1]-center,start[0]-center),b=Math.atan2(end[1]-center,end[0]-center),delta=Math.atan2(Math.sin(b-a),Math.cos(b-a));return sign*clamp(sign*delta*1.7,0,Math.PI/2);}
 function translation(start,end,allowed){let x=end[0]-start[0],y=end[1]-start[1];let d=Math.abs(x)>Math.abs(y)?(x>0?1:3):(y>0?2:0);const progress=allowed[d]?clamp(x*dirs[d][0]+y*dirs[d][1],0,1):0;return {d,progress,dx:dirs[d][0]*progress,dy:dirs[d][1]*progress};}
 return {rotation,translation,dirs,commitRotate:a=>Math.abs(a)>=Math.PI/4,commitMove:p=>p>=.5};
}
function legacyMotionMath(){
 const clamp=t=>Math.max(0,Math.min(1,t)),smooth=t=>{t=clamp(t);return t*t*(3-2*t);},lerp=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
 function rotate(p,n,a){const x=p[0]-n/2,y=p[1]-n/2,c=Math.cos(a),s=Math.sin(a);return [n/2+x*c-y*s,n/2+x*s+y*c,p[2]];}
 // Integral of a trapezoidal velocity curve. Continuous velocity within a run.
 function roll(t,stop=true){t=clamp(t);const ramp=.2,area=1-ramp/2-(stop?ramp/2:0);if(t<ramp)return t*t/(2*ramp*area);if(stop&&t>1-ramp)return 1-(1-t)*(1-t)/(2*ramp*area);return (t-ramp/2)/area;}
 function jolt(t,sign){t=clamp(t);return sign*(Math.PI/180)*1.35*Math.sin(2*Math.PI*t)*Math.pow(1-t,2);}
 function runs(frames){let out=[];for(let i=0;i<frames.length;){const a=frames[i];let j=i+1;if(a.kind==='slide')while(j<frames.length&&frames[j].kind==='slide'&&frames[j].state.ball.z===a.state.ball.z)j++;out.push({kind:a.kind,frames:frames.slice(i,j),next:frames[j]?.kind});i=j;}return out;}
 return {clamp,smooth,lerp,rotate,roll,jolt,runs};
}
let parity=0;
const oldD=legacyDragMath(),newD=dragMath(),oldM=legacyMotionMath(),newM=motionMath();
for(let mask=0;mask<16;mask++){const allowed=Array.from({length:4},(_,i)=>!!(mask&(1<<i)));
 for(const x of [-2,-1,-.5,0,.5,1,2])for(const y of [-2,-1,-.5,0,.5,1,2]){
  assert.deepEqual(newD.translation([.25,.5],[x+.25,y+.5],allowed),oldD.translation([.25,.5],[x+.25,y+.5],allowed));parity++;
 }}
for(const stop of [false,true])for(let i=-10;i<=110;i++){const t=i/100;
 assert.equal(newM.roll(t,stop),oldM.roll(t,stop));assert.equal(newM.smooth(t),oldM.smooth(t));parity+=2;}
for(const n of [4,6,12])for(const a of [-Math.PI/2,-.1,0,.1,Math.PI/2]){
 assert.deepEqual(newM.rotate([1.5,2.68,.32],n,a),oldM.rotate([1.5,2.68,.32],n,a));parity++;}
for(const t of [-1,0,.2,.5,1,2]){assert.deepEqual(newM.lerp([1,2,3],[4,8,9],t),oldM.lerp([1,2,3],[4,8,9],t));parity++;}
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8"),html=read("index.html"),sw=read("sw.js");
assert.ok(html.includes('import {dragMath,motionMath} from "./gamefactory-motion.mjs"'));
assert.ok(!html.includes("function motionMath()")&&!html.includes("function dragMath()"));
assert.ok(sw.includes("'gamefactory-motion.mjs'")&&sw.includes("'vendor/gamefactory/core.mjs'"));
console.log("GameFactory old/new parity:",parity,"cases; production imports and PWA shell checked");

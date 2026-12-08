import {makeEngine,stages} from './engine.mjs';
function motionMath(){
 const clamp=t=>Math.max(0,Math.min(1,t)),smooth=t=>{t=clamp(t);return t*t*(3-2*t);},lerp=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
 function rotate(p,n,a){const x=p[0]-n/2,y=p[1]-n/2,c=Math.cos(a),s=Math.sin(a);return [n/2+x*c-y*s,n/2+x*s+y*c,p[2]];}
 // Integral of a trapezoidal velocity curve. Continuous velocity within a run.
 function roll(t,stop=true){t=clamp(t);const ramp=.2,area=1-ramp/2-(stop?ramp/2:0);if(t<ramp)return t*t/(2*ramp*area);if(stop&&t>1-ramp)return 1-(1-t)*(1-t)/(2*ramp*area);return (t-ramp/2)/area;}
 function jolt(t,sign){t=clamp(t);return sign*(Math.PI/180)*1.35*Math.sin(2*Math.PI*t)*Math.pow(1-t,2);}
 function runs(frames){let out=[];for(let i=0;i<frames.length;){const a=frames[i];let j=i+1;if(a.kind==='slide')while(j<frames.length&&frames[j].kind==='slide'&&frames[j].state.ball.z===a.state.ball.z)j++;out.push({kind:a.kind,frames:frames.slice(i,j),next:frames[j]?.kind});i=j;}return out;}
 return {clamp,smooth,lerp,rotate,roll,jolt,runs};
}
function testMotion(motionMath,makeEngine,stages){
 let count=0;const M=motionMath(),E=makeEngine(),ok=(v,m)=>{if(!v)throw Error(m);count++;},close=(a,b)=>Math.abs(a-b)<1e-8;
 for(const stop of [true,false]){ok(close(M.roll(0,stop),0)&&close(M.roll(1,stop),1),"endpoints");for(let i=1;i<=100;i++)ok(M.roll(i/100,stop)>=M.roll((i-1)/100,stop),"monotone");for(const t of [.2,.5,.8]){let e=1e-6,left=(M.roll(t,stop)-M.roll(t-e,stop))/e,right=(M.roll(t+e,stop)-M.roll(t,stop))/e;ok(Math.abs(left-right)<.0001,"continuous velocity");}ok(M.roll(.5+1e-4,stop)>M.roll(.5,stop),"no middle pause");}
 ok(M.jolt(0,1)===0&&Math.abs(M.jolt(1,1))<1e-8&&M.jolt(.2,1)>0&&M.jolt(.7,1)<0,"damped rebound");
 for(const n of [4,6,8])for(const sign of [-1,1]){const p=[1.5,2.68,.32],v=M.rotate(p,n,sign*Math.PI/2);const target=sign===1?[n-2.68,1.5,.32]:[2.68,n-1.5,.32];ok(v.every((x,i)=>close(x,target[i])),"rotated offset preserved");}
 const frames=[{kind:"slide",state:{ball:{z:0}}},{kind:"slide",state:{ball:{z:0}}},{kind:"fall",state:{ball:{z:1}}},{kind:"slide",state:{ball:{z:1}}},{kind:"slide",state:{ball:{z:1}}},{kind:"goal",state:{ball:{z:1}}}];
 const groups=M.runs(frames);ok(groups.length===4&&groups[0].frames.length===2&&groups[2].frames.length===2,"runs grouped");ok(groups.flatMap(g=>g.frames).every((f,i)=>f===frames[i]),"order preserved");ok(groups[0].next==="fall"&&groups[2].next==="goal","fall boundaries");
 let multi=0;for(const st of stages){let s=E.initial(st),sol=E.solve(s);ok(sol.status==="solved","solution unchanged");for(const a of sol.path){const r=E.act(s,a);const gs=M.runs(r.frames.slice(1));ok(gs.flatMap(g=>g.frames).every((f,i)=>f===r.frames[i+1]),"actual frame sequence");multi+=gs.filter(g=>g.frames.length>1).length;s=r.state;}ok(s.clear,"replay");}ok(multi>0,"actual multi-cell runs");
 return count;
}
console.log('Motion assertions passed:',testMotion(motionMath,makeEngine,stages));

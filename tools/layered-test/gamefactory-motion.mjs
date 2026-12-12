// Game-specific motion and input settings, using vendored GameFactory primitives.
import {clamp,smoothstep,lerpVector,rotate2D,rollProgress,cardinalDrag} from "./vendor/gamefactory/core.mjs";

export function dragMath(){
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),dirs=[[0,-1],[1,0],[0,1],[-1,0]];
 function rotation(start,end,center,sign){const a=Math.atan2(start[1]-center,start[0]-center),b=Math.atan2(end[1]-center,end[0]-center),delta=Math.atan2(Math.sin(b-a),Math.cos(b-a));return sign*clamp(sign*delta*1.7,0,Math.PI/2);}
 const translation=cardinalDrag;
 return {rotation,translation,dirs,commitRotate:a=>Math.abs(a)>=Math.PI/4,commitMove:p=>p>=.5};
}

export function motionMath(){
 const smooth=smoothstep,lerp=lerpVector;
 function rotate(p,n,a){return [...rotate2D(p,[n/2,n/2],a),p[2]];}
 // Integral of a trapezoidal velocity curve. Continuous velocity within a run.
 const roll=rollProgress;
 function jolt(t,sign){t=clamp(t);return sign*(Math.PI/180)*1.35*Math.sin(2*Math.PI*t)*Math.pow(1-t,2);}
 function runs(frames){let out=[];for(let i=0;i<frames.length;){const a=frames[i];let j=i+1;if(a.kind==='slide')while(j<frames.length&&frames[j].kind==='slide'&&frames[j].state.ball.z===a.state.ball.z)j++;out.push({kind:a.kind,frames:frames.slice(i,j),next:frames[j]?.kind});i=j;}return out;}
 return {clamp,smooth,lerp,rotate,roll,jolt,runs};
}

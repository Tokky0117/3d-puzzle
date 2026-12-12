// GameFactory graphics primitives v0.1.0 (experimental).
// All positions are in caller-defined units. No DOM or game state dependency.
import {clamp} from './core.mjs';
export function perspectiveCoordinates({origin,center,D,c,s,scale}){
 const [ox,oy]=origin;
 return {
  point(x,y,z=0){const u=x-ox,v=y-oy,k=D/(D-v*s-z*c);return [center[0]+u*k*scale,center[1]+(v*c-z*s)*k*scale];},
  inverse(px,py,z=0){const X=(px-center[0])/scale,Y=(py-center[1])/scale,v=(Y*(D-z*c)+D*z*s)/(D*c+Y*s),u=X*(D-v*s-z*c)/D;return [ox+u,oy+v];}
 };
}
export const normalize=v=>{const q=Math.hypot(...v)||1;return v.map(x=>x/q);};
export const subtract=(a,b)=>a.map((v,i)=>v-b[i]);
export const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export function hexRgba(hex,a=1){return [parseInt(hex.slice(1,3),16)/255,parseInt(hex.slice(3,5),16)/255,parseInt(hex.slice(5,7),16)/255,a];}
export function triangle(m,a,b,c,col,ns,extras=p=>[...p,0]){
 let normal=normalize(cross3(subtract(b,a),subtract(c,a)));
 for(const [i,p] of [a,b,c].entries())m.push(...p,...(ns?ns[i]:normal),...col,...extras(p,i));
}
export function transformMesh(m,origin,angle=0,dx=0,dy=0,dz=0,stride=14){
 if(!Number.isInteger(stride)||stride<6||m.length%stride)throw RangeError('invalid vertex layout');
 const [ox,oy]=origin,c=Math.cos(angle),s=Math.sin(angle);
 for(let i=0;i<m.length;i+=stride){let x=m[i]-ox,y=m[i+1]-oy,nx=m[i+3],ny=m[i+4];m[i]=ox+x*c-y*s+dx;m[i+1]=oy+x*s+y*c+dy;m[i+2]+=dz;m[i+3]=nx*c-ny*s;m[i+4]=nx*s+ny*c;}
 return m;
}
export function circlePoints(x,y,z,r,segments=48){return Array.from({length:segments},(_,i)=>{let a=Math.PI*2*i/segments;return [x+r*Math.cos(a),y+r*Math.sin(a),z];});}
export function clipPolygon(poly,axis,val,sign){let out=[];for(let i=0;i<poly.length;i++){let a=poly[i],b=poly[(i+1)%poly.length],da=sign*(a[axis]-val),db=sign*(b[axis]-val);if(da>=-1e-9)out.push(a);if((da>1e-9&&db< -1e-9)||(da< -1e-9&&db>1e-9)){let t=da/(da-db);out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}}return out;}
export function segmentDistance(p,a,b){let dx=b[0]-a[0],dy=b[1]-a[1],t=clamp(((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1),0,1);return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);}
export function linkProgram(gl,vertex,fragment){
 function shader(type,src){let sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));return sh;}
 let program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,vertex));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);return program;
}

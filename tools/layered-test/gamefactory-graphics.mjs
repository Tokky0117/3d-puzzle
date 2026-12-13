// Game-specific camera, materials and renderer; shared math from GameFactory.
import {perspectiveCoordinates,hexRgba,triangle,transformMesh,circlePoints,clipPolygon,segmentDistance,linkProgram} from './vendor/gamefactory/graphics.mjs';
export function wallShape(n,angle=0,height=.6){
 const thickness=.12,floorDepth=.12,c=Math.cos(angle),s=Math.sin(angle),half=n/2;
 const rot=([x,y])=>[half+(x-half)*c-(y-half)*s,half+(x-half)*s+(y-half)*c];
 const inner=[[0,0],[n,0],[n,n],[0,n]].map(rot);
 const outer=[[-thickness,-thickness],[n+thickness,-thickness],[n+thickness,n+thickness],[-thickness,n+thickness]].map(rot);
 const heights=inner.map(()=>height);
 return {inner,outer,heights,thickness,floorDepth};
}
export function bowAngle(dx){return Math.max(-Math.PI/2,Math.min(Math.PI/2,-dx*Math.PI/140));}
export function makeView(n,below=0,zoom=1){
 if(!Number.isInteger(n)||n<2)throw Error("Invalid board size");
 const angle=Math.PI/6,c=Math.cos(angle),s=Math.sin(angle),D=3.4*n,center=[160,136],pitch=1.12;
 // Trial 15: fit all possible lower layers once per stage.
 // Board-local gravity remains +y; this is a camera change, not a physics change.
 const topZ=1.64,rad=(n/2+.12)*Math.SQRT2,minW=D-rad*s-topZ*c;
 const rawY=(v,z)=>(v*c-z*s)*D/(D-v*s-z*c);
 const ys=[];for(const v of [-rad,rad])for(const z of [-.12,topZ])ys.push(rawY(v,z));
 if(below>0)ys.push(rawY(n/2+.12,-below*pitch-.12));
 const lo=Math.min(...ys),hi=Math.max(...ys);
 const scale=zoom*Math.min(126/(rad*D/minW),248/(hi-lo));
 center[1]=Math.max(10-lo*scale,Math.min(258-hi*scale,136));
 const {point,inverse}=perspectiveCoordinates({origin:[n/2,n/2],center,D,c,s,scale});

 return {n,D,c,s,scale,center,pitch,point,inverse};
}
// The trial's layers only render at settled right angles.
export const makeNaturalView=(n,below)=>makeView(n,below,1.4);
export const sameCell=(a,b)=>a[0]===b[0]&&a[1]===b[1];
export function openAbove(state,z,p){const a=state.layers[z-1];return !a||a.holes.some(q=>sameCell(q,p))&&!a.blocks.some(b=>b.cells.some(q=>sameCell(q,p)));}
export function floatingHeight(state,z,p,r=.32){return z===0?1.20:openAbove(state,z,p)?.96:1-r;}
export function waterCap(state,w){if(state.clear)return 0;const b=state.ball;if(!sameCell(b.p,w.p))return 0;if(b.z===w.z)return openAbove(state,w.z,w.p)?-.08:-.23;if(b.z===w.z-1&&openAbove(state,w.z,w.p))return .12;return 0;}
export function geometry({natural=false}={}){
 const B=.045,R=.32,WR=.5,P=1.12,TAU=Math.PI*2;
 const color=hexRgba;

 const tri=triangle;
 function face(m,pts,col){for(let i=1;i<pts.length-1;i++)tri(m,pts[0],pts[i],pts[i+1],col);}
 function transform(m,n,angle=0,dx=0,dy=0,dz=0){return transformMesh(m,[n/2,n/2],angle,dx,dy,dz);}
 function wood(m,origin,turn=0,strength=1,seed=0){const c=Math.cos(turn),s=Math.sin(turn);for(let i=0;i<m.length;i+=14){const x=m[i]-origin[0],y=m[i+1]-origin[1];m[i+10]=x*c+y*s+seed;m[i+11]=-x*s+y*c;m[i+12]=m[i+2];m[i+13]=strength;}return m;}
 const circle=circlePoints;
 function disc(m,x,y,z,r,col){let pts=circle(x,y,z,r);for(let i=0;i<pts.length;i++)tri(m,[x,y,z],pts[i],pts[(i+1)%pts.length],col);}
 function sphere(m,x,y,z,r,col,cap=0){const N=32,M=20;const v=(i,j)=>{let a=TAU*i/N,b=Math.PI*j/M;let normal=[Math.sin(b)*Math.cos(a),Math.sin(b)*Math.sin(a),Math.cos(b)];const t=Math.max(0,normal[2]);return [[x+r*normal[0],y+r*normal[1],z+r*normal[2]+cap*t*t],normal];};for(let j=0;j<M;j++)for(let i=0;i<N;i++){let [a,na]=v(i,j),[b,nb]=v(i+1,j),[c,nc]=v(i+1,j+1),[d,nd]=v(i,j+1);tri(m,a,b,c,col,[na,nb,nc]);tri(m,a,c,d,col,[na,nc,nd]);}}
 function footprint(x,y,has){let corners=[[x,y],[x+1,y],[x+1,y+1],[x,y+1]],exposed=[!has(x,y-1),!has(x+1,y),!has(x,y+1),!has(x-1,y)],pts=[];for(let i=0;i<4;i++){const q=corners[i],prev=corners[(i+3)%4],next=corners[(i+1)%4];if(exposed[i]&&exposed[(i+3)%4]){pts.push([q[0]+B*(prev[0]-q[0]),q[1]+B*(prev[1]-q[1])],[q[0]+B*(next[0]-q[0]),q[1]+B*(next[1]-q[1])]);}else pts.push(q);}
 let edges=[];for(let i=0;i<pts.length;i++){let a=pts[i],b=pts[(i+1)%pts.length];let ext=a[1]===b[1]?(a[1]===y?exposed[0]:exposed[2]):a[0]===b[0]?(a[0]===x?exposed[3]:exposed[1]):true;if(ext)edges.push([a,b]);}return {x,y,pts,edges};}
 const clip=clipPolygon;
 const distance=segmentDistance;
 function block(cells,fixed,selected=false,ice=false){let m=[],set=new Set(cells.map(String)),has=(x,y)=>set.has(x+','+y),fps=cells.map(([x,y])=>footprint(x,y,has)),edges=fps.flatMap(f=>f.edges),col=color(ice?'#8fcee1':fixed?'#91694b':selected?'#e9c98e':'#d9b47e');const z=(p)=>B-Math.min(B,...edges.map(([a,b])=>distance(p,a,b)));
 for(const f of fps){const xs=[f.x,f.x+B,f.x+1-B,f.x+1],ys=[f.y,f.y+B,f.y+1-B,f.y+1];for(let j=0;j<3;j++)for(let i=0;i<3;i++){let p=f.pts;for(const [ax,v,sg] of [[0,xs[i],1],[0,xs[i+1],-1],[1,ys[j],1],[1,ys[j+1],-1]])p=clip(p,ax,v,sg);if(p.length<3)continue;const center=[p.reduce((a,q)=>a+q[0],0)/p.length,p.reduce((a,q)=>a+q[1],0)/p.length];for(let k=0;k<p.length;k++){let a=p[k],b=p[(k+1)%p.length];tri(m,[...center,1-z(center)],[...a,1-z(a)],[...b,1-z(b)],col);tri(m,[...center,z(center)],[...b,z(b)],[...a,z(a)],col);}}
 for(const [a,b] of f.edges)face(m,[[...a,B],[...b,B],[...b,1-B],[...a,1-B]],col);}
 return m;}
 function rim(n,angle=0){
 const m=[],q=wallShape(n,angle,natural ? .5 : .6),inside=color('#c6a77e'),outside=color('#b3946e'),top=color('#e0c49c'),base=color('#9f805d');
 const pt=(p,z)=>[p[0],p[1],z];
 for(let i=0;i<4;i++){const j=(i+1)%4,a=q.inner[i],b=q.inner[j],u=q.outer[i],v=q.outer[j],ha=q.heights[i],hb=q.heights[j],z=-q.floorDepth;
   // The four mitered corner pairs are shared exactly by adjacent walls.
   face(m,[pt(b,0),pt(a,0),pt(a,ha),pt(b,hb)],inside);
   face(m,[pt(u,z),pt(v,z),pt(v,hb),pt(u,ha)],outside);
   face(m,[pt(a,ha),pt(u,ha),pt(v,hb),pt(b,hb)],top);
   face(m,[pt(b,z),pt(v,z),pt(u,z),pt(a,z)],base);
 }
 return m;
}
 function floor(n,holes,last){const mesh=[],mask=[],set=new Set(holes.map(String)),top=color('#ead8b8'),wall=color('#c3a67f'),inner=color(last?'#518b74':'#b69a77');const thickness=.12;
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){const quad=[[x,y,0],[x+1,y,0],[x+1,y+1,0],[x,y+1,0]];if(!set.has(x+','+y)){face(mesh,quad,top);continue;}const cx=x+.5,cy=y+.5,ring=circle(cx,cy,0,.5),outer=ring.map(p=>{let dx=p[0]-cx,dy=p[1]-cy,k=.5/Math.max(Math.abs(dx),Math.abs(dy));return [cx+dx*k,cy+dy*k,0];});for(let i=0;i<ring.length;i++){let j=(i+1)%ring.length,a=ring[i],b=ring[j];face(mesh,[outer[i],outer[j],b,a],top);face(mesh,[b,a,[a[0],a[1],-thickness],[b[0],b[1],-thickness]],inner);tri(mask,[cx,cy,0],a,b,color('#ffffff'));}}
 // The old depth-only side sheet is replaced by the solid rim.
 // Thin recessed grid grooves, deliberately subordinate to the objects.
 const grid=color('#c9b38f');for(let i=1;i<n;i++){const t=.006;face(mesh,[[i-t,0,.001],[i+t,0,.001],[i+t,n,.001],[i-t,n,.001]],grid);face(mesh,[[0,i-t,.001],[n,i-t,.001],[n,i+t,.001],[0,i+t,.001]],grid);}
 return {mesh,mask};}
 function caveMark(mesh,{p:[x,y],openings}){
  const h=.014;
  face(mesh,[[x,y,h],[x+1,y,h],[x+1,y+1,h],[x,y+1,h]],color('#3f514c'));
  const cx=x+.5,cy=y+.5;
  disc(mesh,cx,cy,h+.002,.16,color('#a8c7b1'));
  for(const [dx,dy] of openings){
   const ex=cx+dx*.5,ey=cy+dy*.5,wx=-dy*.14,wy=dx*.14;
   face(mesh,[[cx+wx,cy+wy,h+.002],[cx-wx,cy-wy,h+.002],
    [ex-wx,ey-wy,h+.002],[ex+wx,ey+wy,h+.002]],color('#a8c7b1'));
  }
 }
 function windMark(mesh,{p:[x,y],d:[dx,dy]}){
  const cx=x+.5,cy=y+.5;
  const point=(along,across)=>[cx+dx*along-dy*across,cy+dy*along+dx*across,.028];
  const col=color('#216d81');
  face(mesh,[point(-.31,-.045),point(.05,-.045),point(.05,.045),point(-.31,.045)],col);
  tri(mesh,point(.32,0),point(.03,.15),point(.03,-.15),col);
 }
 function layer(state,z,view,preview={}){const n=state.n,l=state.layers[z],offset=-(z-view)*P,isActive=z===view,angle=isActive?preview.angle||0:0,occ=(p)=>l.blocks.some(b=>b.cells.some(c=>sameCell(c,p))),caves=natural?(l.caves??[]).flatMap(cave=>cave.cells):[],holes=l.holes.filter(p=>!occ(p)&&!caves.some(c=>sameCell(c.p,p))),{mesh,mask}=floor(n,holes,z===state.layers.length-1),shadow=[],waterMesh=[],marks=[],turn=(l.woodTurn||0)*Math.PI/2;
 wood(mesh,[n/2,n/2],turn,.35,z*.47);
 for(const [i,b] of l.blocks.entries()){let part=block(b.cells,b.fixed,isActive&&preview.i===i,!!b.ice),move=isActive&&preview.i===i?[preview.dx||0,preview.dy||0]:[0,0];wood(part,[b.cells[0][0]+.5,b.cells[0][1]+.5 ],turn,b.ice?0:1,(i+1)*.719+z*.37);transform(part,n,0,...move);for(let k=0;k<part.length;k++)mesh.push(part[k]);for(const [x,y] of b.cells){let cx=x+.5+move[0],cy=y+.5+move[1];if(!holes.some(([hx,hy])=>hx===Math.floor(cx)&&hy===Math.floor(cy)))disc(shadow,cx-.04,cy-.035,.004,.43,color('#645746',.12));}}
 const waters=preview.waters||state.waters||[];
 for(const w of waters){if(w.z!==z)continue;const x=w.draw?w.draw[0]:w.p[0]+.5,y=w.draw?w.draw[1]:w.p[1]+.5,zz=w.draw?w.draw[2]:WR;
 sphere(waterMesh,x,y,zz,WR,color('#65a9cf',.65),w.cap??(natural?0:waterCap(state,w)));}
 const ball=state.ball;
 if(ball.z===z&&!state.clear){
  let x=ball.p[0]+.5,y=ball.p[1]+.5,zz=R;
  const isHole=holes.some(p=>sameCell(p,ball.p));
  if(!isHole&&!natural)y+=.18;
  if(isHole&&state.layers[z+1]?.blocks.some(b=>b.cells.some(p=>sameCell(p,ball.p))))zz-=.12;
  if(natural){
   if(state.heldBy!=null)zz=.84;
   if(state.failed&&l.blocks.some(b=>b.ice&&b.cells.some(p=>sameCell(p,ball.p))))zz=1.15;
  }else if((state.waters??[]).some(w=>w.z===z&&sameCell(w.p,ball.p))){
   zz=floatingHeight(state,z,ball.p,R);y=ball.p[1]+.5;
  }
  if(preview.ball&&(preview.ballZ??view)===z)[x,y,zz]=preview.ball;
  sphere(mesh,x,y,zz,R,color('#dfad6c'));
  if(zz>=R-.02&&!isHole){disc(shadow,x-.055,y-.06,.006,.27,color('#614c35',.22));disc(shadow,x-.025,y-.025,.008,.17,color('#614c35',.18));}
 }
 if(natural){
  for(const {z:depth,p:[x,y]} of state.stones??[]){
   if(depth===z)sphere(mesh,x+.5,y+.5,WR,WR,color('#626669'));
  }
  for(const cave of caves)caveMark(marks,cave);
  if(isActive)for(const arrow of preview.windArrows??[])windMark(marks,arrow);
 }
 if(isActive&&preview.legalHoles){for(const [x,y] of preview.legalHoles){const outer=circle(x+.5,y+.5,.012,.49),inner=circle(x+.5,y+.5,.012,.40);for(let i=0;i<outer.length;i++){const j=(i+1)%outer.length;face(marks,[outer[i],outer[j],inner[j],inner[i]],color('#2688bb'));}}}
 // Previously exposed holes remain identifiable on the covering block.
 if(isActive&&preview.coveredHoles){for(const [x,y] of preview.coveredHoles){
  const outer=circle(x+.5,y+.5,1.006,.34),inner=circle(x+.5,y+.5,1.006,.27);
  for(let i=0;i<outer.length;i++){if(i%6>=3)continue;const j=(i+1)%outer.length;face(marks,[outer[i],outer[j],inner[j],inner[i]],color('#705c45'));}
 }}
 // Provisional colored goal markers; no effect on collision or hole discovery.
 if(isActive&&preview.aidMarkers){for(const {kind,p:[x,y]} of preview.aidMarkers){
  const h=occ([x,y])?1.009:.016,outer=circle(x+.5,y+.5,h,.44),inner=circle(x+.5,y+.5,h,.37);
  for(let i=0;i<outer.length;i++){const j=(i+1)%outer.length;face(marks,[outer[i],outer[j],inner[j],inner[i]],color(kind==='undo'?'#42805b':'#a77135'));}
 }}
 for(const m of [mesh,mask,shadow,waterMesh,marks])transform(m,n,angle,0,0,offset);
 const walls=rim(n,angle);wood(walls,[n/2,n/2],angle+turn,.55,z*.47);transform(walls,n,0,0,0,offset);for(const v of walls)mesh.push(v);
 return {mesh,mask,shadow,waterMesh,marks,holes:holes.length};}
 return {B,R,WR,P,block,floor,layer,transform,sphere,rim};
}
export function createRenderer(canvas,options){
 const gl=canvas.getContext('webgl',{alpha:true,antialias:true,stencil:true,depth:true,premultipliedAlpha:false});
 if(!gl||!gl.getContextAttributes().stencil)throw Error('3D描画に対応していない環境です');
 const vertex='attribute vec3 p;attribute vec3 normal;attribute vec4 color;attribute vec3 woodpos;attribute float grain;uniform vec2 trig;uniform float n;uniform float D;uniform float focal;uniform float cy;uniform vec2 planes;varying mediump vec3 N;varying mediump vec4 C;varying mediump vec3 W;varying mediump float G;void main(){float u=p.x-n*.5;float v=p.y-n*.5;float w=D-v*trig.y-p.z*trig.x;float Y=v*trig.x-p.z*trig.y;float a=(planes.y+planes.x)/(planes.y-planes.x);float b=2.0*planes.y*planes.x/(planes.y-planes.x);gl_Position=vec4(u*focal,-Y*focal+cy*w,a*w-b,w);N=normal;C=color;W=woodpos;G=grain;}';
 const frag='precision mediump float;varying mediump vec3 N;varying mediump vec4 C;varying mediump vec3 W;varying mediump float G;uniform float unlit;void main(){vec3 l=normalize(vec3(-.44,-.58,.88));float diffuse=max(dot(normalize(N),l),0.0);float k=mix(.60+.43*diffuse,1.0,unlit);float v=W.y+.23*W.z+.035*sin(W.x*4.8)+.016*sin(W.x*11.3+W.z*3.0);float rings=sin(v*29.0+1.2*sin(v*8.1));float fine=sin(v*81.0+sin(W.x*9.0));float grainShade=1.0+G*(.055*rings+.022*fine+.025*sin(v*11.0));gl_FragColor=vec4(C.rgb*k*grainShade,C.a);}';

 const program=linkProgram(gl,vertex,frag);
 const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);for(const [name,count,off] of [['p',3,0],['normal',3,12],['color',4,24],['woodpos',3,40],['grain',1,52]]){let a=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,count,gl.FLOAT,false,56,off);}
 const U=Object.fromEntries(['trig','n','D','focal','cy','planes','unlit'].map(k=>[k,gl.getUniformLocation(program,k)])),G=geometry(options);
 function drawMesh(m,flat=false){if(!m.length)return;gl.uniform1f(U.unlit,flat?1:0);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(m),gl.DYNAMIC_DRAW);gl.drawArrays(gl.TRIANGLES,0,m.length/14);}
 function draw(state,view,preview={}){
 const size=Math.max(1,Math.round(canvas.clientWidth*Math.min(2,window.devicePixelRatio||1)));if(canvas.width!==size||canvas.height!==size){canvas.width=size;canvas.height=size;}
 gl.viewport(0,0,size,size);gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,buf);
 const camera=options?.natural?makeNaturalView:makeView;
 const p=camera(state.n,state.layers.length-1);gl.uniform2f(U.trig,p.c,p.s);gl.uniform1f(U.n,state.n);gl.uniform1f(U.D,p.D);gl.uniform1f(U.focal,p.D*p.scale/160);gl.uniform1f(U.cy,1-p.center[1]/160);gl.uniform2f(U.planes,Math.max(.1,p.D-2*state.n-4),p.D+2*state.n+G.P*state.layers.length+4);
 gl.colorMask(true,true,true,true);gl.depthMask(true);gl.stencilMask(255);gl.clearColor(0,0,0,0);gl.clearDepth(1);gl.clearStencil(0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.disable(gl.STENCIL_TEST);gl.disable(gl.BLEND);
 // Solid floors and blocks occlude lower geometry; side gaps and holes expose actual lower objects.
 const layers=[];for(let z=state.layers.length-1;z>=view;z--)layers.push(G.layer(state,z,view,preview));
 for(const L of layers)drawMesh(L.mesh);
 gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
 for(const L of layers)drawMesh(L.shadow,true);
 gl.disable(gl.BLEND);gl.depthMask(true);
 // Nearest water surface only: depth prepass avoids double-blended sphere backs.
 gl.colorMask(false,false,false,false);
 for(const L of layers)drawMesh(L.waterMesh);
 gl.colorMask(true,true,true,true);gl.depthMask(false);gl.depthFunc(gl.EQUAL);gl.enable(gl.BLEND);
 for(const L of layers)drawMesh(L.waterMesh);
 gl.disable(gl.BLEND);gl.depthFunc(gl.LEQUAL);gl.depthMask(true);
 for(const L of layers)drawMesh(L.marks,true);
 }
 return {draw};
}

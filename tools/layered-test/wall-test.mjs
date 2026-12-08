function makeEngine(){
 const clone=s=>JSON.parse(JSON.stringify(s)), same=(a,b)=>a[0]===b[0]&&a[1]===b[1], dirs=[[0,-1],[1,0],[0,1],[-1,0]], inside=(s,p)=>p.every(v=>Number.isInteger(v)&&v>=0&&v<s.n), occupied=(layer,p,except=-1)=>layer.blocks.some((b,i)=>i!==except&&b.cells.some(c=>same(c,p))), hole=(l,p)=>l.holes.some(c=>same(c,p));
 function validate(s){if(!Number.isInteger(s.n)||s.n<2||!s.layers.length||s.ball.z!==0)throw Error("bad stage");for(const [z,l] of s.layers.entries()){if(!l.holes.length||(z===s.layers.length-1&&l.holes.length!==1)||l.holes.some(p=>!inside(s,p))||new Set(l.holes.map(String)).size!==l.holes.length)throw Error("bad holes");const all=l.blocks.flatMap(b=>b.cells);if(all.some(p=>!inside(s,p))||new Set(all.map(String)).size!==all.length)throw Error("bad blocks");for(const b of l.blocks){if(!b.cells.length)throw Error("empty block");let seen=[b.cells[0]];for(let i=0;i<seen.length;i++)for(const p of b.cells)if(!seen.some(q=>same(p,q))&&Math.abs(p[0]-seen[i][0])+Math.abs(p[1]-seen[i][1])===1)seen.push(p);if(seen.length!==b.cells.length)throw Error("disconnected block")}}if(!inside(s,s.ball.p)||occupied(s.layers[0],s.ball.p))throw Error("bad start");}
 function initial(stage){let s={n:stage.n,layers:clone(stage.layers),ball:{z:0,p:clone(stage.start)},reached:0,moves:0,clear:false};validate(s);if(settle(clone(s)).length)throw Error("unstable start");return s;}
 function settle(s){let events=[];while(!s.clear){const {z,p}=s.ball,l=s.layers[z];if(hole(l,p)){if(z===s.layers.length-1){s.clear=true;events.push({kind:"goal",state:clone(s)});break;}if(!occupied(s.layers[z+1],p)){s.ball.z++;s.reached=Math.max(s.reached,s.ball.z);events.push({kind:"fall",state:clone(s)});continue;}}let q=[p[0],p[1]+1];if(!inside(s,q)||occupied(l,q))break;s.ball.p=q;events.push({kind:"slide",state:clone(s)});}return events;}
 function act(s,a){if(s.clear||!Number.isInteger(a.z)||a.z<0||a.z>s.reached||a.z>=s.layers.length)return null;let t=clone(s),l=t.layers[a.z];if(a.kind==="rotate"&&(a.d===1||a.d===-1)){const rot=([x,y])=>a.d===1?[t.n-1-y,x]:[y,t.n-1-x];l.holes=l.holes.map(rot);l.blocks.forEach(b=>b.cells=b.cells.map(rot));if(t.ball.z===a.z)t.ball.p=rot(t.ball.p);}else if(a.kind==="move"&&Number.isInteger(a.i)&&Number.isInteger(a.d)&&dirs[a.d]){let b=l.blocks[a.i];if(!b||b.fixed)return null;let [dx,dy]=dirs[a.d],next=b.cells.map(([x,y])=>[x+dx,y+dy]);if(next.some(p=>!inside(t,p)||occupied(l,p,a.i)||(t.ball.z===a.z&&same(t.ball.p,p))))return null;b.cells=next;}else return null;t.moves++;const frames=[{kind:a.kind,state:clone(t)},...settle(t)];return {state:t,frames};}
 function actions(s){let a=[];for(let z=0;z<=s.reached;z++){for(const d of [-1,1])a.push({kind:"rotate",z,d});s.layers[z].blocks.forEach((b,i)=>{if(!b.fixed)for(let d=0;d<4;d++)a.push({kind:"move",z,i,d});});}return a;}
 function key(s){return JSON.stringify([s.ball,s.reached,s.clear,s.layers.map(l=>[l.holes.map(String).sort(),l.blocks.map(b=>b.cells.map(String).sort())])]);}
 function solve(start,cap=50000){let queue=[{s:clone(start),prev:-1,a:null}],seen=new Set([key(start)]);for(let i=0;i<queue.length;i++){let e=queue[i];if(e.s.clear){let path=[];while(e.prev>=0){path.unshift(e.a);e=queue[e.prev];}return {status:"solved",path,visited:seen.size};}for(const a of actions(e.s)){let r=act(e.s,a);if(!r)continue;let k=key(r.state);if(seen.has(k))continue;if(seen.size>=cap)return {status:"limit",visited:seen.size};seen.add(k);queue.push({s:r.state,prev:i,a});}}return {status:"unsolvable",visited:seen.size};}
 return {initial,act,solve,actions,clone,key,occupied,hole,settle};
}
const stages=[{"name":"01｜回転","n":4,"start":[0,3],"layers":[{"holes":[[3,0]],"blocks":[]}]},{"name":"02｜積み木と隠れた穴","n":4,"start":[1,3],"layers":[{"holes":[[1,1]],"blocks":[{"fixed":false,"cells":[[1,1],[2,1]]},{"fixed":true,"cells":[[0,2],[0,3]]}]}]},{"name":"03｜階層連動","n":4,"start":[1,3],"layers":[{"holes":[[1,0]],"blocks":[{"fixed":false,"cells":[[2,1],[2,2]]}]},{"holes":[[1,0]],"blocks":[{"fixed":true,"cells":[[3,1],[3,2]]}]},{"holes":[[3,3]],"blocks":[{"fixed":false,"cells":[[3,3]]},{"fixed":true,"cells":[[0,2],[0,3]]}]}]},{"name":"04｜6×6表示検証","n":6,"start":[0,5],"layers":[{"holes":[[5,0]],"blocks":[{"fixed":true,"cells":[[1,1],[2,1],[2,2]]},{"fixed":false,"cells":[[4,4],[5,4]]}]}]},{"name":"05｜8×8表示検証","n":8,"start":[0,7],"layers":[{"holes":[[7,0]],"blocks":[{"fixed":true,"cells":[[1,1],[2,1],[2,2]]},{"fixed":false,"cells":[[6,6],[7,6]]}]}]}];
function wallShape(n,angle=0,cutaway=true){
 const thickness=.12,floorDepth=.12,c=Math.cos(angle),s=Math.sin(angle),half=n/2,span=n*(Math.abs(c)+Math.abs(s));
 const rot=([x,y])=>[half+(x-half)*c-(y-half)*s,half+(x-half)*s+(y-half)*c];
 const inner=[[0,0],[n,0],[n,n],[0,n]].map(rot);
 const outer=[[-thickness,-thickness],[n+thickness,-thickness],[n+thickness,n+thickness],[-thickness,n+thickness]].map(rot);
 const heights=inner.map(p=>cutaway?.2+.8*Math.max(0,Math.min(1,(p[1]-half)/span+.5)):1);
 return {inner,outer,heights,thickness,floorDepth};
}
function bowAngle(dx){return Math.max(-Math.PI/2,Math.min(Math.PI/2,-dx*Math.PI/140));}
function makeView(n){
 if(!Number.isInteger(n)||n<2)throw Error("Invalid board size");
 const angle=Math.PI/6,c=Math.cos(angle),s=Math.sin(angle),D=3.4*n,center=[160,136],pitch=1.12;
 // Conservative bound of the entire rotating outer square, including the rim.
 const rad=(n/2+.12)*Math.SQRT2,minW=D-rad*s-c;
 const scale=126/Math.max(rad*D/minW,(rad*c+s)*D/minW);
 function point(x,y,z=0){const u=n/2-x,v=n/2-y,k=D/(D-v*s-z*c);return [center[0]+u*k*scale,center[1]+(v*c-z*s)*k*scale];}
 function inverse(px,py,z=0){const X=(px-center[0])/scale,Y=(py-center[1])/scale,v=(Y*(D-z*c)+D*z*s)/(D*c+Y*s),u=X*(D-v*s-z*c)/D;return [n/2-u,n/2-v];}
 return {n,D,c,s,scale,center,pitch,point,inverse};
}
function geometry(){
 const B=.045,R=.32,P=1.12,TAU=Math.PI*2;
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),color=(hex,a=1)=>[parseInt(hex.slice(1,3),16)/255,parseInt(hex.slice(3,5),16)/255,parseInt(hex.slice(5,7),16)/255,a];
 const norm=v=>{const q=Math.hypot(...v)||1;return v.map(x=>x/q)},sub=(a,b)=>a.map((v,i)=>v-b[i]),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
 function tri(m,a,b,c,col,ns){let normal=norm(cross(sub(b,a),sub(c,a)));for(const [i,p] of [a,b,c].entries())m.push(...p,...(ns?ns[i]:normal),...col);}
 function face(m,pts,col){for(let i=1;i<pts.length-1;i++)tri(m,pts[0],pts[i],pts[i+1],col);}
 function transform(m,n,angle=0,dx=0,dy=0,dz=0){const c=Math.cos(angle),s=Math.sin(angle);for(let i=0;i<m.length;i+=10){let x=m[i]-n/2,y=m[i+1]-n/2,nx=m[i+3],ny=m[i+4];m[i]=n/2+x*c-y*s+dx;m[i+1]=n/2+x*s+y*c+dy;m[i+2]+=dz;m[i+3]=nx*c-ny*s;m[i+4]=nx*s+ny*c;}return m;}
 function circle(x,y,z,r,segments=48){return Array.from({length:segments},(_,i)=>{let a=TAU*i/segments;return [x+r*Math.cos(a),y+r*Math.sin(a),z]});}
 function disc(m,x,y,z,r,col){let pts=circle(x,y,z,r);for(let i=0;i<pts.length;i++)tri(m,[x,y,z],pts[i],pts[(i+1)%pts.length],col);}
 function sphere(m,x,y,z,r,col){const N=32,M=20;const v=(i,j)=>{let a=TAU*i/N,b=Math.PI*j/M;let normal=[Math.sin(b)*Math.cos(a),Math.sin(b)*Math.sin(a),Math.cos(b)];return [[x+r*normal[0],y+r*normal[1],z+r*normal[2]],normal];};for(let j=0;j<M;j++)for(let i=0;i<N;i++){let [a,na]=v(i,j),[b,nb]=v(i+1,j),[c,nc]=v(i+1,j+1),[d,nd]=v(i,j+1);tri(m,a,b,c,col,[na,nb,nc]);tri(m,a,c,d,col,[na,nc,nd]);}}
 function footprint(x,y,has){let corners=[[x,y],[x+1,y],[x+1,y+1],[x,y+1]],exposed=[!has(x,y-1),!has(x+1,y),!has(x,y+1),!has(x-1,y)],pts=[];for(let i=0;i<4;i++){const q=corners[i],prev=corners[(i+3)%4],next=corners[(i+1)%4];if(exposed[i]&&exposed[(i+3)%4]){pts.push([q[0]+B*(prev[0]-q[0]),q[1]+B*(prev[1]-q[1])],[q[0]+B*(next[0]-q[0]),q[1]+B*(next[1]-q[1])]);}else pts.push(q);}
 let edges=[];for(let i=0;i<pts.length;i++){let a=pts[i],b=pts[(i+1)%pts.length];let ext=a[1]===b[1]?(a[1]===y?exposed[0]:exposed[2]):a[0]===b[0]?(a[0]===x?exposed[3]:exposed[1]):true;if(ext)edges.push([a,b]);}return {x,y,pts,edges};}
 function clip(poly,axis,val,sign){let out=[];for(let i=0;i<poly.length;i++){let a=poly[i],b=poly[(i+1)%poly.length],da=sign*(a[axis]-val),db=sign*(b[axis]-val);if(da>=-1e-9)out.push(a);if((da>1e-9&&db< -1e-9)||(da< -1e-9&&db>1e-9)){let t=da/(da-db);out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}}return out;}
 function distance(p,a,b){let dx=b[0]-a[0],dy=b[1]-a[1],t=clamp(((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1),0,1);return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);}
 function block(cells,fixed,selected=false){let m=[],set=new Set(cells.map(String)),has=(x,y)=>set.has(x+','+y),fps=cells.map(([x,y])=>footprint(x,y,has)),edges=fps.flatMap(f=>f.edges),col=color(fixed?'#bdb3a1':selected?'#7eafa2':'#719c91');const z=(p)=>B-Math.min(B,...edges.map(([a,b])=>distance(p,a,b)));
 for(const f of fps){const xs=[f.x,f.x+B,f.x+1-B,f.x+1],ys=[f.y,f.y+B,f.y+1-B,f.y+1];for(let j=0;j<3;j++)for(let i=0;i<3;i++){let p=f.pts;for(const [ax,v,sg] of [[0,xs[i],1],[0,xs[i+1],-1],[1,ys[j],1],[1,ys[j+1],-1]])p=clip(p,ax,v,sg);if(p.length<3)continue;const center=[p.reduce((a,q)=>a+q[0],0)/p.length,p.reduce((a,q)=>a+q[1],0)/p.length];for(let k=0;k<p.length;k++){let a=p[k],b=p[(k+1)%p.length];tri(m,[...center,1-z(center)],[...a,1-z(a)],[...b,1-z(b)],col);tri(m,[...center,z(center)],[...b,z(b)],[...a,z(a)],col);}}
 for(const [a,b] of f.edges)face(m,[[...a,B],[...b,B],[...b,1-B],[...a,1-B]],col);}
 return m;}
 function rim(n,angle=0,cutaway=true){
 const m=[],q=wallShape(n,angle,cutaway),inside=color('#c2b8a6'),outside=color('#b5aa97'),top=color('#d8d0c1'),base=color('#aaa08e');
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
 function floor(n,holes,last){const mesh=[],mask=[],set=new Set(holes.map(String)),top=color('#e4dfd4'),wall=color('#bcb2a1'),inner=color(last?'#518b74':'#aba08e');const thickness=.12;
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){const quad=[[x,y,0],[x+1,y,0],[x+1,y+1,0],[x,y+1,0]];if(!set.has(x+','+y)){face(mesh,quad,top);continue;}const cx=x+.5,cy=y+.5,ring=circle(cx,cy,0,.5),outer=ring.map(p=>{let dx=p[0]-cx,dy=p[1]-cy,k=.5/Math.max(Math.abs(dx),Math.abs(dy));return [cx+dx*k,cy+dy*k,0];});for(let i=0;i<ring.length;i++){let j=(i+1)%ring.length,a=ring[i],b=ring[j];face(mesh,[outer[i],outer[j],b,a],top);face(mesh,[b,a,[a[0],a[1],-thickness],[b[0],b[1],-thickness]],inner);tri(mask,[cx,cy,0],a,b,color('#ffffff'));}}
 // The old depth-only side sheet is replaced by the solid rim.
 // Thin recessed grid grooves, deliberately subordinate to the objects.
 const grid=color('#c7c0b3');for(let i=1;i<n;i++){const t=.006;face(mesh,[[i-t,0,.001],[i+t,0,.001],[i+t,n,.001],[i-t,n,.001]],grid);face(mesh,[[0,i-t,.001],[n,i-t,.001],[n,i+t,.001],[0,i+t,.001]],grid);}
 return {mesh,mask};}
 function layer(state,z,view,preview={}){const n=state.n,l=state.layers[z],offset=-(z-view)*P,isActive=z===view,angle=isActive?preview.angle||0:0,occ=(p)=>l.blocks.some(b=>b.cells.some(c=>c[0]===p[0]&&c[1]===p[1])),holes=l.holes.filter(p=>!occ(p)),{mesh,mask}=floor(n,holes,z===state.layers.length-1),shadow=[];
 for(const [i,b] of l.blocks.entries()){let part=block(b.cells,b.fixed,isActive&&preview.i===i),move=isActive&&preview.i===i?[preview.dx||0,preview.dy||0]:[0,0];transform(part,n,0,...move);for(let k=0;k<part.length;k++)mesh.push(part[k]);for(const [x,y] of b.cells){let cx=x+.5+move[0],cy=y+.5+move[1];if(!holes.some(([hx,hy])=>hx===Math.floor(cx)&&hy===Math.floor(cy)))disc(shadow,cx-.04,cy-.035,.004,.43,color('#645746',.12));}}
 const ball=state.ball;
 if(ball.z===z&&!state.clear){let x=ball.p[0]+.5,y=ball.p[1]+.5,zz=R;const isHole=holes.some(p=>p[0]===ball.p[0]&&p[1]===ball.p[1]);if(!isHole)y+=.18;else if(state.layers[z+1]?.blocks.some(b=>b.cells.some(p=>p[0]===ball.p[0]&&p[1]===ball.p[1])))zz-=.12;if(preview.ball&&(preview.ballZ??view)===z){[x,y,zz]=preview.ball;}sphere(mesh,x,y,zz,R,color('#dfad6c'));if(zz>=R-.02&&!isHole){disc(shadow,x-.055,y-.06,.006,.27,color('#614c35',.22));disc(shadow,x-.025,y-.025,.008,.17,color('#614c35',.18));}}
 for(const m of [mesh,mask,shadow])transform(m,n,angle,0,0,offset);
 const walls=rim(n,angle,isActive);transform(walls,n,0,0,0,offset);for(const v of walls)mesh.push(v);
 return {mesh,mask,shadow,holes:holes.length};}
 return {B,R,P,block,floor,layer,transform,sphere,rim};
}
function createRenderer(canvas){
 const gl=canvas.getContext('webgl',{alpha:true,antialias:true,stencil:true,depth:true,premultipliedAlpha:false});
 if(!gl||!gl.getContextAttributes().stencil)throw Error('3D描画に対応していない環境です');
 const vertex='attribute vec3 p;attribute vec3 normal;attribute vec4 color;uniform vec2 trig;uniform float n;uniform float D;uniform float focal;uniform float cy;uniform vec2 planes;varying mediump vec3 N;varying mediump vec4 C;void main(){float u=n*.5-p.x;float v=n*.5-p.y;float w=D-v*trig.y-p.z*trig.x;float Y=v*trig.x-p.z*trig.y;float a=(planes.y+planes.x)/(planes.y-planes.x);float b=2.0*planes.y*planes.x/(planes.y-planes.x);gl_Position=vec4(u*focal,-Y*focal+cy*w,a*w-b,w);N=normal;C=color;}';
 const frag='precision mediump float;varying mediump vec3 N;varying mediump vec4 C;uniform float unlit;void main(){vec3 l=normalize(vec3(.44,.58,.88));float diffuse=max(dot(normalize(N),l),0.0);float k=mix(.60+.43*diffuse,1.0,unlit);gl_FragColor=vec4(C.rgb*k,C.a);}';
 function shader(type,src){let sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));return sh;}
 let program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,vertex));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,frag));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
 const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);for(const [name,count,off] of [['p',3,0],['normal',3,12],['color',4,24]]){let a=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,count,gl.FLOAT,false,40,off);}
 const U=Object.fromEntries(['trig','n','D','focal','cy','planes','unlit'].map(k=>[k,gl.getUniformLocation(program,k)])),G=geometry();
 function drawMesh(m,flat=false){if(!m.length)return;gl.uniform1f(U.unlit,flat?1:0);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(m),gl.DYNAMIC_DRAW);gl.drawArrays(gl.TRIANGLES,0,m.length/10);}
 function draw(state,view,preview={}){
 const size=Math.max(1,Math.round(canvas.clientWidth*Math.min(2,window.devicePixelRatio||1)));if(canvas.width!==size||canvas.height!==size){canvas.width=size;canvas.height=size;}
 gl.viewport(0,0,size,size);gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,buf);
 const p=makeView(state.n);gl.uniform2f(U.trig,p.c,p.s);gl.uniform1f(U.n,state.n);gl.uniform1f(U.D,p.D);gl.uniform1f(U.focal,p.D*p.scale/160);gl.uniform1f(U.cy,1-p.center[1]/160);gl.uniform2f(U.planes,Math.max(.1,p.D-2*state.n-3),p.D+2*state.n+G.P*state.layers.length+4);
 gl.colorMask(true,true,true,true);gl.depthMask(true);gl.stencilMask(255);gl.clearColor(0,0,0,0);gl.clearDepth(1);gl.clearStencil(0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.enable(gl.STENCIL_TEST);gl.disable(gl.BLEND);
 for(let z=view;z<state.layers.length&&z-view<255;z++){const depth=z-view,L=G.layer(state,z,view,preview);gl.stencilFunc(gl.EQUAL,depth,255);gl.stencilOp(gl.KEEP,gl.KEEP,gl.KEEP);gl.stencilMask(0);drawMesh(L.mesh);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);drawMesh(L.shadow,true);gl.depthMask(true);gl.disable(gl.BLEND);
 if(!L.holes||z===state.layers.length-1)break;
 gl.stencilMask(255);gl.stencilFunc(gl.EQUAL,depth,255);gl.stencilOp(gl.KEEP,gl.KEEP,gl.INCR);gl.colorMask(false,false,false,false);gl.depthMask(false);gl.disable(gl.DEPTH_TEST);drawMesh(L.mask,true);gl.colorMask(true,true,true,true);gl.depthMask(true);gl.enable(gl.DEPTH_TEST);}
 gl.disable(gl.STENCIL_TEST);gl.stencilMask(255);gl.colorMask(true,true,true,true);gl.depthMask(true);
 }
 return {draw};
}
function dragMath(){
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),dirs=[[0,-1],[1,0],[0,1],[-1,0]];
 function rotation(start,end,center,sign){const a=Math.atan2(start[1]-center,start[0]-center),b=Math.atan2(end[1]-center,end[0]-center),delta=Math.atan2(Math.sin(b-a),Math.cos(b-a));return sign*clamp(sign*delta*1.7,0,Math.PI/2);}
 function translation(start,end,allowed){let x=end[0]-start[0],y=end[1]-start[1];let d=Math.abs(x)>Math.abs(y)?(x>0?1:3):(y>0?2:0);const progress=allowed[d]?clamp(x*dirs[d][0]+y*dirs[d][1],0,1):0;return {d,progress,dx:dirs[d][0]*progress,dy:dirs[d][1]*progress};}
 return {rotation,translation,dirs,commitRotate:a=>Math.abs(a)>=Math.PI/4,commitMove:p=>p>=.5};
}

function test(F){
 const G=F.geometry(),E=F.makeEngine();let count=0;const ok=(v,m)=>{if(!v)throw Error(m);count++;},near=(a,b)=>Math.abs(a-b)<1e-8;
 for(const n of [2,3,4,6,8,12,20]){
  const p=F.makeView(n);
  for(let a=0;a<=90;a+=5){const rad=a*Math.PI/180,q=F.wallShape(n,rad,true),full=F.wallShape(n,rad,false);
   ok(near(Math.min(...q.heights),.2)&&near(Math.max(...q.heights),1),"cutaway height");
   ok(full.heights.every(h=>h===1),"full wall height");
   for(let i=0;i<4;i++){let j=(i+1)%4;ok(near(Math.hypot(q.inner[j][0]-q.inner[i][0],q.inner[j][1]-q.inner[i][1]),n),"inside size");
    ok(near(Math.hypot(q.outer[j][0]-q.outer[i][0],q.outer[j][1]-q.outer[i][1]),n+.24),"outside size");
    for(const v of [q.inner[i],q.outer[i]])for(const z of [-.12,q.heights[i]]){const t=p.point(...v,z);ok(t.every(Number.isFinite)&&t[0]>=0&&t[0]<=320&&t[1]>=0&&t[1]<=262.01,"fit above control");}
   }
   const m=G.rim(n,rad,true);ok(m.length===4*4*2*30&&m.every(Number.isFinite),"continuous mesh");
  }
  const q=F.wallShape(n);ok(q.heights.every((x,i)=>near(x,i<2?.2:1)),"front back orientation");
 }
 for(const [dx,a] of [[0,0],[35,-Math.PI/4],[-35,Math.PI/4],[70,-Math.PI/2],[-70,Math.PI/2],[500,-Math.PI/2]])ok(near(F.bowAngle(dx),a),"bow travel");
 ok(Math.abs(F.bowAngle(34.9))<Math.PI/4&&Math.abs(F.bowAngle(-35.1))>Math.PI/4,"threshold");
 for(const st of F.stages){const s=E.initial(st);for(let z=0;z<s.layers.length;z++){const l=G.layer(s,z,z,{angle:.4});ok(l.mesh.every(Number.isFinite)&&l.mesh.length%30===0,"layer mesh");}ok(E.solve(s).status==="solved","solution unchanged");}
 return count;
}
console.log('Wall and bow assertions passed:',test({makeEngine,stages,wallShape,bowAngle,makeView,geometry}));

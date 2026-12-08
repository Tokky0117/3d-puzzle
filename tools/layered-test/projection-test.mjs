function makeProjection(n){
 if(!Number.isInteger(n)||n<1)throw Error("Invalid board size");
 const angle=15*Math.PI/180,sin=Math.sin(angle),cos=Math.cos(angle),distance=3.4*n;
 const height=1,depth=1;
 // All dimensions use the same cell-sized world units and the same pinhole camera.
 function raw(x,y,z=0){const v=y-n/2,forward=v*sin+z*cos,k=distance/(distance-forward);return [(x-n/2)*k,(v*cos-z*sin)*k];}
 const corners=[0,n].flatMap(x=>[0,n].flatMap(y=>[-depth,height].map(z=>raw(x,y,z))));
 const minX=Math.min(...corners.map(p=>p[0])),maxX=Math.max(...corners.map(p=>p[0])),minY=Math.min(...corners.map(p=>p[1])),maxY=Math.max(...corners.map(p=>p[1]));
 const scale=Math.min(296/(maxX-minX),296/(maxY-minY));
 function point(x,y,z=0){const [u,v]=raw(x,y,z);return [160+(u-(minX+maxX)/2)*scale,160+(v-(minY+maxY)/2)*scale];}
 function polygon(points){return points.map(p=>point(...p).map(v=>v.toFixed(3)).join(",")).join(" ");}
 function radius(x,y,z,r){return scale*r*distance/(distance-((y-n/2)*sin+z*cos));}
 function ring(x,y,z,r){return polygon(Array.from({length:64},(_,i)=>{const a=i*Math.PI/32;return [x+r*Math.cos(a),y+r*Math.sin(a),z]}));}
 return {point,polygon,radius,ring,height,depth};
}
function projectionTests(makeProjection){
 let count=0;const ok=(v,m)=>{if(!v)throw Error(m);count++},len=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 for(const n of [2,3,4,6,8,12,20]){
  const p=makeProjection(n);ok(p.height===1&&p.depth===1,"unit height and depth");
  for(const x of [0,n])for(const y of [0,n])for(const z of [-p.depth,p.height])ok(p.point(x,y,z).every(v=>Number.isFinite(v)&&v>=11.99&&v<=308.01),"projection fits "+n);
  const a=p.point(0,0),b=p.point(n,0),c=p.point(0,n),d=p.point(n,n);
  ok(Math.abs(a[1]-b[1])<1e-9&&Math.abs(c[1]-d[1])<1e-9,"no lateral rotation");
  ok(d[0]-c[0]>b[0]-a[0],"near edge larger");
  ok(p.radius(n/2,n/2,0,.28)>0,"positive radius");
  const x=n/2,y=n/2,base=p.point(x,y,0),top=p.point(x,y,1),bottom=p.point(x,y,-1);
  ok(top[1]<base[1]&&base[1]<bottom[1],"height direction");
  ok(Math.abs(len(base,top)/len(base,bottom)-(3.4*n+Math.cos(Math.PI/12))/(3.4*n-Math.cos(Math.PI/12)))<1e-8,"height uses same perspective");
  const upperWidth=len(p.point(0,y,1),p.point(n,y,1)),lowerWidth=len(p.point(0,y,0),p.point(n,y,0));
  ok(Math.abs(upperWidth/lowerWidth-(3.4*n)/(3.4*n-Math.cos(Math.PI/12)))<1e-8,"perspective scales all axes");
 }
 return count;
}
console.log('Projection assertions passed:',projectionTests(makeProjection));

function makeProjection(n){
  if(!Number.isInteger(n)||n<1)throw new Error("Invalid board size");
  const angle=15*Math.PI/180,sin=Math.sin(angle),cos=Math.cos(angle),distance=3.4*n;
  function raw(x,y,z=0){const v=y-n/2,depth=v*sin+z*cos,k=distance/(distance-depth);return [(x-n/2)*k,(v*cos-z*sin)*k];}
  const corners=[0,n].flatMap(x=>[0,n].flatMap(y=>[-0.55,0.72].map(z=>raw(x,y,z))));
  const minX=Math.min(...corners.map(p=>p[0])),maxX=Math.max(...corners.map(p=>p[0])),minY=Math.min(...corners.map(p=>p[1])),maxY=Math.max(...corners.map(p=>p[1]));
  const scale=Math.min(292/(maxX-minX),292/(maxY-minY));
  function point(x,y,z=0){const [u,v]=raw(x,y,z);return [160+(u-(minX+maxX)/2)*scale,160+(v-(minY+maxY)/2)*scale];}
  function polygon(points){return points.map(p=>point(...p).map(v=>v.toFixed(3)).join(",")).join(" ");}
  function radius(x,y,z,r){return scale*r*distance/(distance-((y-n/2)*sin+z*cos));}
  function ring(x,y,z,r){return polygon(Array.from({length:64},(_,i)=>{const a=i*Math.PI/32;return [x+r*Math.cos(a),y+r*Math.sin(a),z]}));}
  return {point,polygon,radius,ring};
}
function projectionTests(makeProjection){
 let count=0;const ok=(v,m)=>{if(!v)throw Error(m);count++};
 for(const n of [2,3,4,6,8,12,20]){
   const p=makeProjection(n);
   for(const x of [0,n])for(const y of [0,n])for(const z of [-.55,.72])ok(p.point(x,y,z).every(v=>Number.isFinite(v)&&v>=13.99&&v<=306.01),"projection fits "+n);
   const a=p.point(0,0),b=p.point(n,0),c=p.point(0,n),d=p.point(n,n);
   ok(Math.abs(a[1]-b[1])<1e-9&&Math.abs(c[1]-d[1])<1e-9,"no lateral rotation");
   ok(d[0]-c[0]>b[0]-a[0],"near edge larger");
   ok(p.radius(n/2,n/2,0,.28)>0,"positive radius");
 }
 return count;
}
console.log('Projection assertions passed:',projectionTests(makeProjection));

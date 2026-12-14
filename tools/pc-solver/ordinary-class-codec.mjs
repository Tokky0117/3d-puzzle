// Versioned class header + exact class-local state keys.
// Generic header can describe future gimmicks; only ordinary movable-only
// one-layer physics is certified by this codec.
const str=a=>String.fromCharCode(...a),bytes=s=>Array.from(s,c=>c.charCodeAt(0));
const u16=n=>[n&255,n>>>8];
const byte=n=>Number.isInteger(n)&&n>=0&&n<=255;
function field(tag,payload){
 if(!byte(tag)||!Array.isArray(payload)||payload.length>65535||!payload.every(byte))throw Error('invalid class field');
 return [tag,...u16(payload.length),...payload];
}
export function classHeader({rules=1,n,layers,geometry,holes,gimmicks=[]}){
 if(!byte(rules)||!byte(n)||!byte(layers)||n<2||n>12||layers<1)throw Error('invalid class dimensions');
 const entries=gimmicks.slice().sort((a,b)=>a.type-b.type);
 if(new Set(entries.map(e=>e.type)).size!==entries.length)throw Error('duplicate gimmick type');
 return str([79,71,1,rules,n,layers,...field(1,geometry),...field(2,holes),...field(3,entries.flatMap(e=>field(e.type,e.payload)))]);
}
function normalize(n,cells){
 const x=Math.min(...cells.map(p=>p%n)),y=Math.min(...cells.map(p=>Math.floor(p/n)));
 const offsets=cells.map(p=>p-y*n-x).sort((a,b)=>a-b);
 return {anchor:y*n+x,key:str(offsets)};
}
function rotate(n,k){
 const points=bytes(k).map(v=>[v%n,Math.floor(v/n)]);
 const height=Math.max(...points.map(p=>p[1]));
 return str(points.map(([x,y])=>x*n+height-y).sort((a,b)=>a-b));
}
function orientations(n,k){
 const a=[];for(let i=0;i<4;i++){if(!a.includes(k))a.push(k);k=rotate(n,k);}return a.sort();
}
function holeOrbit(n,h){
 const a=[];for(let i=0;i<4;i++){if(!a.includes(h))a.push(h);h=(h%n)*n+n-1-Math.floor(h/n);}return a.sort((a,b)=>a-b);
}
function parse(k){
 const a=bytes(k),[n,h,b,count]=a;let p=4;const blocks=[];
 if(!Number.isInteger(n)||n<2||n>12||h>=n*n||b>=n*n||!count)throw Error('bad ordinary key');
 for(let i=0;i<count;i++){const size=a[p++];if(!size||p+size>a.length)throw Error('bad piece');blocks.push(a.slice(p,p+size));p+=size;}
 if(p!==a.length)throw Error('bad key length');return {n,h,b,blocks};
}
export function ordinaryClassCodec(rootKey){
 const root=parse(rootKey),n=root.n,orbit=holeOrbit(n,root.h),shapes=new Map();
 for(const cells of root.blocks){
  const os=orientations(n,normalize(n,cells).key),k=os[0];
  if(shapes.has(k))shapes.get(k).count++;else shapes.set(k,{os,count:1});
 }
 const groups=[...shapes.entries()].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0).map(([k,g])=>({k,...g,width:n*n*g.os.length<=256?1:2}));
 const lookup=new Map();groups.forEach((g,i)=>g.os.forEach((k,o)=>lookup.set(k,{i,o})));
 const header=classHeader({n,layers:1,geometry:[root.blocks.length,root.blocks.reduce((a,b)=>a+b.length,0),groups.length,...groups.flatMap(g=>[g.count,g.k.length,...bytes(g.k)])],holes:[1,orbit.length,...orbit]});
 const length=2+groups.reduce((a,g)=>a+g.count*g.width,0);
 function encode(k){
  const a=parse(k);if(a.n!==n||!orbit.includes(a.h)||a.blocks.length!==root.blocks.length)throw Error('state outside class');
  const values=groups.map(()=>[]);
  for(const cells of a.blocks){const {anchor,key}=normalize(n,cells),ref=lookup.get(key);if(!ref)throw Error('shape outside class');values[ref.i].push(anchor*groups[ref.i].os.length+ref.o);}
  const out=[a.h,a.b];
  for(let i=0;i<groups.length;i++){const g=groups[i],v=values[i];if(v.length!==g.count)throw Error('shape multiplicity mismatch');v.sort((a,b)=>a-b);for(const x of v)out.push(...(g.width===1?[x]:u16(x)));}
  return str(out);
 }
 function decode(k){
  const a=bytes(k);if(a.length!==length||!orbit.includes(a[0])||a[1]>=n*n)throw Error('bad class-local key');
  let p=2;const blocks=[];
  for(const g of groups)for(let i=0;i<g.count;i++){
   let v=a[p++];if(g.width===2)v+=256*a[p++];
   const anchor=Math.floor(v/g.os.length),o=v%g.os.length;
   if(anchor>=n*n)throw Error('bad anchor');
   const cells=bytes(g.os[o]).map(offset=>anchor+offset);
   if(cells.some((x,j)=>x>=n*n||anchor%n+bytes(g.os[o])[j]%n>=n))throw Error('bad piece position');
   blocks.push(cells);
  }
  blocks.sort((a,b)=>a[0]-b[0]);
  const out=str([n,a[0],a[1],blocks.length,...blocks.flatMap(b=>[b.length,...b])]);
  if(encode(out)!==k)throw Error('noncanonical local key');return out;
 }
 return {header,length,encode,decode,groups};
}

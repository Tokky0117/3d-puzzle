// Encode each translated, oriented piece by its rank in binary key order.
// Big-endian ranks preserve SQLite BLOB tie-breaking. A class determines
// the complete dictionary, so no mutable ID allocation is needed on resume.
const recent=new Map();
export function frontierCodec(codec){
 const {header,groups}=codec;
 if(recent.has(header))return recent.get(header);
 const n=header.charCodeAt(4),pieces=[];
 let count=0;
 for(const group of groups){
  count+=group.count;
  for(const shape of group.os){
   const cells=Array.from(shape,c=>c.charCodeAt(0));
   const width=1+Math.max(...cells.map(c=>c%n));
   for(let a=0;a+cells.at(-1)<n*n;a++){
    if(a%n+width<=n)pieces.push(String.fromCharCode(cells.length,...cells.map(c=>a+c)));
   }
  }
 }
 pieces.sort();
 if(pieces.length>65536)throw Error('piece rank overflow');
 const ranks=new Map(pieces.map((piece,i)=>[piece,i]));
 function encode(k){
  const out=Buffer.allocUnsafe(2+2*count);
  out[0]=k.charCodeAt(1);out[1]=k.charCodeAt(2);
  let i=4;
  for(let j=2;j<out.length;j+=2){
   const end=i+1+k.charCodeAt(i),rank=ranks.get(k.slice(i,end));
   if(rank===undefined)throw Error('piece outside frontier dictionary');
   out[j]=rank>>>8;out[j+1]=rank&255;i=end;
  }
  if(i!==k.length||k.charCodeAt(0)!==n||k.charCodeAt(3)!==count)throw Error('invalid frontier state');
  return out;
 }
 function decode(bytes){
  if(bytes.length!==2+2*count)throw Error('bad frontier key length');
  let k=String.fromCharCode(n,bytes[0],bytes[1],count);
  for(let j=2;j<bytes.length;j+=2){
   const piece=pieces[bytes[j]*256+bytes[j+1]];
   if(piece===undefined)throw Error('bad frontier rank');
   k+=piece;
  }
  return k;
 }
 const result={encode,decode};
 if(recent.size>=8)recent.delete(recent.keys().next().value);
 recent.set(header,result);
 return result;
}

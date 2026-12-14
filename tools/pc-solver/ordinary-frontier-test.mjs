import assert from 'node:assert/strict';
import {ordinaryClassCodec} from './ordinary-class-codec.mjs';
import {frontierCodec} from './ordinary-frontier-codec.mjs';
import {openSearch} from './ordinary-persistent-search.mjs';
import {successors} from './ordinary-search-kernel.mjs';
const s=openSearch(':memory:');
let edges=0;
for(const [i,[minPieces,maxPieces]] of [[3,5],[4,7],[5,9],[8,12],[10,16],[13,20],[16,25],[19,31],[23,36]].entries()){
 s.addLayouts({n:i+4,minPieces,maxPieces,seed:34123,pairs:2},0,8);
}
const rows=s.db.prepare('SELECT root FROM jobs').all();
assert.equal(new Set(rows.map(r=>r.root[0])).size,9);
for(const {root} of rows){
 const k=Buffer.from(root).toString('latin1');
 const disk=frontierCodec(ordinaryClassCodec(k));
 const keys=new Set([k]);
 for(const a of successors(k))if(!a.clear){
  keys.add(a.k);
  for(const t of successors(a.k)){keys.add(t.k);edges++;}
 }
 const ordered=[...keys].sort();
 const packed=ordered.map(disk.encode);
 assert.deepEqual(packed.map(disk.decode),ordered);
 for(let i=1;i<packed.length;i++)assert(Buffer.compare(packed[i-1],packed[i])<0);
}
s.close();
console.log({roots:rows.length,edges});

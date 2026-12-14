import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {ordinaryBinaryKey,OrdinaryCache,solveCachedOrdinary} from './ordinary-cache.mjs';
import {ordinaryClassCodec,classHeader} from './ordinary-class-codec.mjs';
import {generateLayout} from './ordinary-assets.mjs';
const game=createNaturalGame(),read=f=>JSON.parse(readFileSync(new URL('./joint-trials/'+f,import.meta.url),'utf8'));
const sample=read('ordinary-group-cache-v1.json'),raw=new OrdinaryCache(),groups=new Map();
let queries=0,solved=0,expanded=0;
for(let i=0;i<20;i++){
 const a=generateLayout(i,sample.settings,(s,cap,o)=>solveCachedOrdinary(s,cap,{...o,cache:raw,learnBounds:true}));
 const b=generateLayout(i,sample.settings,(s,cap,o)=>{
  const codec=ordinaryClassCodec(ordinaryBinaryKey(s));
  if(!groups.has(codec.header))groups.set(codec.header,new Map());
  const m=groups.get(codec.header),cache=new OrdinaryCache();
  const local=k=>{const v=codec.encode(k);assert.equal(codec.decode(v),k);queries++;return v;};
  cache.records={get:k=>m.get(local(k)),set:(k,r)=>m.set(local(k),r)};
  const p=solveCachedOrdinary(s,cap,{...o,cache,learnBounds:true});expanded+=p.expanded;return p;
 });assert.deepEqual(a,b);solved+=b.assets.length;
}
let count=0,localBytes=0,headerBytes=0;
for(const [h,m] of groups){headerBytes+=h.length;count+=m.size;for(const k of m.keys())localBytes+=k.length;}
assert.equal(count,raw.records.size);assert.equal(count,sample.summary.records);
assert.equal(groups.size,sample.summary.groups);assert.equal(localBytes,sample.summary.localKeyBytes);
assert.equal(headerBytes,sample.summary.headerBytes);assert.equal(queries,sample.summary.roundtripChecks);
assert.equal(expanded,sample.summary.groupExpanded);assert.equal(solved,sample.summary.solved);
const base={n:4,layers:1,geometry:[1,1,1,1,1,0],holes:[1,4,0,3,12,15]};
assert.notEqual(classHeader(base),classHeader({...base,gimmicks:[{type:1,payload:[1]}]}));
assert.equal(classHeader({...base,gimmicks:[{type:1,payload:[1]},{type:2,payload:[5]}]}),classHeader({...base,gimmicks:[{type:2,payload:[5]},{type:1,payload:[1]}]}));
assert.throws(()=>classHeader({...base,gimmicks:[{type:1,payload:[1]},{type:1,payload:[2]}]}));
// Larger board uses a two-byte orientation/anchor value; no wrapping.
const big={n:12,layers:[{holes:[[0,0]],blocks:[{fixed:false,cells:[[8,9],[9,9],[8,10]]}],caves:[]}],ball:{z:0,p:[0,11]},waters:[],stones:[],winds:[]};
const k=ordinaryBinaryKey(game.initial(big)),codec=ordinaryClassCodec(k);assert.equal(codec.length,4);assert.equal(codec.decode(codec.encode(k)),k);
console.log('ordinary class cache: exact roundtrip, 80 matched candidates');

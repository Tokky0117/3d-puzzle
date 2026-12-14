import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {generateLayout} from './ordinary-assets.mjs';
import {OrdinaryCache,ordinaryBinaryKey,solveCachedOrdinary,encodeOrdinaryAsset,decodeOrdinaryAsset} from './ordinary-cache.mjs';
const game=createNaturalGame(),read=f=>JSON.parse(readFileSync(new URL('./joint-trials/'+f,import.meta.url),'utf8'));
const sample=read('ordinary-cache-smoke-v1.json'),cache=new OrdinaryCache(),exact=new OrdinaryCache();
for(const row of sample.cases){
 for(const mode of ['official','canonical','exact','bounds']){
  const reports=[];
  generateLayout(row.index,sample.settings,(root,cap,opt)=>{
   const p=mode==='official'?game.solve(root,cap,opt):solveCachedOrdinary(root,cap,{...opt,cache:mode==='exact'?exact:mode==='bounds'?cache:null,learnBounds:mode==='bounds'});
   reports.push({status:p.status,shortest:p.status==='solved'?p.path.length:null,expanded:p.expanded,visited:p.visited,exactHits:p.exactHits??0,boundPrunes:p.boundPrunes??0});return p;
  });
  assert.deepEqual(reports,row.result[mode].reports);
 }
}
assert.deepEqual([...OrdinaryCache.fromBinary(cache.binary()).records],[...cache.records]);
assert.equal(cache.binary().length,sample.size.allBytes);
const assets=['ordinary-assets-smoke-v1.json','ordinary-assets-008-019-v1.json','ordinary-assets-020-039-v1.json'].flatMap(f=>read(f).rows).flatMap(r=>r.assets);
let binaryBytes=0,jsonBytes=0;
for(const a of assets){
 const b=encodeOrdinaryAsset(a.stage,a.proof.path),d=decodeOrdinaryAsset(b.key,b.bytes);
 assert.equal(d.shortest,a.shortest);binaryBytes+=b.key.length+b.bytes.length;jsonBytes+=JSON.stringify({stage:a.stage,path:a.proof.path}).length;
}
const expected=read('ordinary-binary-assets-v1.json').summary;assert.equal(binaryBytes,expected.binaryBytes);assert.equal(jsonBytes,expected.jsonBytes);
const root=game.initial(assets.find(a=>a.shortest===14).stage),c=new OrdinaryCache();
const first=solveCachedOrdinary(root,5000,{maxMoves:20,cache:c});assert.equal(first.path.length,14);
const perm=JSON.parse(JSON.stringify(root));perm.layers[0].blocks.reverse();for(const b of perm.layers[0].blocks)b.cells.reverse();
assert.equal(ordinaryBinaryKey(root),ordinaryBinaryKey(perm));
const hit=solveCachedOrdinary(perm,1,{maxMoves:20,cache:OrdinaryCache.fromBinary(c.binary())});
assert.equal(hit.status,'solved');assert.equal(hit.path.length,14);assert.equal(hit.expanded,0);
const cold=new OrdinaryCache();assert.equal(solveCachedOrdinary(root,1,{maxMoves:20,cache:cold}).status,'limit');assert.equal(cold.records.size,0);
assert.equal(solveCachedOrdinary(root,5000,{maxMoves:3,cache:cold}).status,'no-solution-within-depth');assert.equal(cold.records.get(ordinaryBinaryKey(root)).d,4);
assert.equal(solveCachedOrdinary(root,5000,{maxMoves:20,cache:cold}).path.length,14);
assert.throws(()=>OrdinaryCache.fromBinary(cache.binary().subarray(0,12)));
console.log('ordinary binary/cache regression: 80 cases, 122 assets');

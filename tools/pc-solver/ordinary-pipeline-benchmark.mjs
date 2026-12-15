// Fresh, unselected layouts. Keep every SQLite sidecar for work/export.
// Usage: node ordinary-pipeline-benchmark.mjs NEW_DIRECTORY [ms per arm] [first seed]
import {mkdirSync,writeFileSync,statfsSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {openSearch} from './ordinary-persistent-search.mjs';
import {denseControl} from './ordinary-route-builder.mjs';
import {ordinaryBinaryKey,decodeOrdinaryAsset} from './ordinary-cache.mjs';
import {ordinaryClassCodec} from './ordinary-class-codec.mjs';
import {screen,prune} from './ordinary-prune.mjs';
import {strengthen,addBlock} from './ordinary-dependency.mjs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const game=createNaturalGame(),dir=process.argv[2],ms=Number(process.argv[3]??5000),first=Number(process.argv[4]??34201);
assert(dir&&Number.isSafeInteger(ms)&&ms>0&&Number.isInteger(first)&&first>=0&&first<=0xfffffffc);
mkdirSync(dir);
function space(){
 const fs=statfsSync(dir);
 if(fs.bavail*fs.bsize<1024**3)throw Error('low disk space');
}
// Cells reached by the ball on ONE verified path, in original board coordinates.
function coverage(stage,path){
 const cells=new Set(),n=stage.n;
 let s=game.initial(stage),turns=0;
 for(const a of path){
  const {start,state}=game.apply(s,a,{withStart:true});
  if(a.kind==='rotate')turns=(turns+a.d+4)%4;
  const [x,y]=start.ball.p;
  assert.equal(state.ball.p[0],x);
  for(let row=y;row<=state.ball.p[1];row++){
   let u=x,v=row;
   for(let j=0;j<turns;j++)[u,v]=[v,n-1-u];
   cells.add(v*n+u);
  }
  s=state;
 }
 assert(s.clear);return cells.size;
}
function run(seed,mode){
 const file=join(dir,seed+'-'+mode+'.sqlite'),s=openSearch(file,{heuristic:'support'});
 const read=s.db.prepare('SELECT root,best,origin FROM jobs WHERE id=?');
 let index=0,slices=0,pruned=0,tried=0,variants=0,screenLimits=0;
 const assets=[],pending=[],start=performance.now(),elapsed=()=>performance.now()-start;
 try{
  while(elapsed()<ms){
   space();
   if(pending.length){
    const {stage,path,origin,id}=pending.shift();
    if(mode==='chain'&&origin.kind==='root'){
     tried++;
     const r=prune(stage,path.length,{cap:5000,extra:8});
     screenLimits+=r.attempts?.filter(t=>t.status==='incomplete').length??Number(r.status==='incomplete');
     if(r.status==='selected'&&s.enqueue(ordinaryBinaryKey(r.stage),{kind:'pruned',index:origin.index,parent:id,removed:r.removed}))pruned++;
    }else{
     const r=strengthen(stage,path,{cap:32000});
     screenLimits+=r.attempts?.filter(t=>t.status==='incomplete').length??Number(r.status==='incomplete');
     for(const t of [r.best,...(r.attempts??[]).filter(x=>x!==r.best)]){
      if(!t||t.status==='unsolvable')continue;
      if(s.enqueue(ordinaryBinaryKey(addBlock(stage,t.cells)),{kind:'added',index:origin.index,parent:id,cells:t.cells}))variants++;
     }
    }
    continue;
   }
   if(index===0||index%4!==0||slices>=8||!s.db.prepare("SELECT 1 FROM jobs WHERE status='queued' LIMIT 1").get()){
    if(mode==='random')s.addLayouts({n:12,minPieces:23,maxPieces:36,pairs:1,seed},index,1);
    else s.enqueue(denseControl(seed,index),{index,kind:'root'});
    index++;slices=0;continue;
   }
   const r=s.slice(128,{schedule:'priority',memoryNodes:40000});slices++;
   if(r.status!=='solved')continue;
   const row=read.get(r.id),key=Buffer.from(row.root).toString('latin1'),origin=JSON.parse(row.origin);
   const {stage,path,shortest}=decodeOrdinaryAsset(key,row.best);
   const metric=shortest>=10?screen(stage,shortest,32000):null;
   if(metric)assert(['incomplete','solved'].includes(metric.status));
   const [x,y]=stage.ball.p,[u,v]=stage.layers[0].holes[0];
   const shape=JSON.stringify(ordinaryClassCodec(key).groups.map(g=>[g.k,g.count]));
   const span=coverage(stage,path);
   const result={index:origin.index,kind:origin.kind??'root',shortest,essential:metric?.essential?.length,shape,span,distance:Math.abs(x-u)+Math.abs(y-v)};
   if(elapsed()<=ms)assets.push(result);
   if((mode==='chain'||mode==='direct')&&origin.kind!=='added'&&shortest>=10)
    pending.push({stage,path,origin,id:r.id});
  }
  const actualMs=Math.round(elapsed()),qualified=assets.filter(a=>a.shortest>=10&&a.essential>=3);
  const summary={seed,mode,ms,actualMs,index,tried,pruned,variants,screenLimits,queued:s.status().jobs.find(j=>j.status==='queued')?.count??0,
   solved:assets.length,long:assets.filter(a=>a.shortest>=10).length,unknown:assets.filter(a=>a.shortest>=10&&a.essential===undefined).length,
   qualified:qualified.length,families:new Set(qualified.map(a=>a.index)).size,shapes:new Set(qualified.map(a=>a.shape)).size,
   strict:qualified.filter(a=>a.shortest>=12&&a.essential>=4).length,max:Math.max(0,...assets.map(a=>a.shortest)),
   maxEssential:Math.max(0,...qualified.map(a=>a.essential)),added:qualified.filter(a=>a.kind==='added').length,
   qualifiedPaths:qualified.map(({shape,...a})=>a)};
  console.log(JSON.stringify({...summary,qualifiedPaths:undefined}));
  return summary;
 }finally{s.close();}
}
const results=[],modes=['random','dense','direct','chain'];
for(let seed=first;seed<first+4;seed++){
 for(const mode of modes){
  results.push(run(seed,mode));
  writeFileSync(join(dir,'results.json'),JSON.stringify(results,null,2)+'\n');
 }
 modes.push(modes.shift());
}

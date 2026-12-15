// Outside the timed benchmark, retry pruned roots in a separate queue.
// Leave the original measurement databases unchanged.
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {openSearch} from './ordinary-persistent-search.mjs';
import {strengthen,addBlock} from './ordinary-dependency.mjs';
import {ordinaryBinaryKey} from './ordinary-cache.mjs';
import {screen} from './ordinary-prune.mjs';
const dir=process.argv[2],dest=join(dir,'followup'),rows=[];
mkdirSync(dest);
for(const {seed,mode} of JSON.parse(readFileSync(join(dir,'results.json')))){
 if(mode!=='chain')continue;
 const old=new DatabaseSync(join(dir,seed+'-chain.sqlite'),{readOnly:true});
 const s=openSearch(join(dest,seed+'.sqlite'),{heuristic:'support'});
 const start=performance.now();
 try{
  for(const r of old.prepare("SELECT root,origin,status FROM jobs WHERE json_extract(origin,'$.kind')='pruned'").all()){
   s.enqueue(Buffer.from(r.root).toString('latin1'),{...JSON.parse(r.origin),timedStatus:r.status});
  }
  function work(){for(let i=0;i<48;i++)if(!s.slice(1024,{memoryNodes:40000,schedule:'priority'}))break;}
  work();
  const parents=[...s.exportSolved()];let added=0;
  for(const a of parents){
   const r=strengthen(a.stage,a.path,{cap:32000});
   for(const t of r.attempts??[])if(t.status!=='unsolvable'){
    if(s.enqueue(ordinaryBinaryKey(addBlock(a.stage,t.cells)),{kind:'added',index:a.origin.index,cells:t.cells}))added++;
   }
  }
  work();
  const solved=[...s.exportSolved()].map(a=>({kind:a.origin.kind,index:a.origin.index,d:a.shortest,essential:screen(a.stage,a.shortest,32000).essential?.length}));
  const row={seed,ms:Math.round(performance.now()-start),pruned:parents.length,added,solved,status:s.status()};
  rows.push(row);console.log(JSON.stringify(row));
 }finally{s.close();old.close();}
}
writeFileSync(join(dest,'results.json'),JSON.stringify(rows,null,2)+'\n');

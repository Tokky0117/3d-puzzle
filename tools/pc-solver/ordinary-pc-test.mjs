import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const entry=fileURLToPath(new URL('./ordinary-pc.mjs',import.meta.url));
const dir=mkdtempSync(join(tmpdir(),'ordinary-pc-')),db=join(dir,'local data','assets.sqlite');
function run(command,...opts){
 const p=spawnSync(process.execPath,[entry,command,'--db',db,...opts],{encoding:'utf8',maxBuffer:64*1024*1024,timeout:240000});
 assert.equal(p.status,0,p.stderr||p.error?.message||p.stdout);
 return p.stdout.trim().split('\n').filter(Boolean).map(x=>JSON.parse(x));
}
try{
 const init=run('init'),first=init.find(r=>r.importSummary).importSummary;
 assert.equal(first.imported,122);
 assert.equal(init.at(-1).status.bySize[4].assets,122);
 const a=run('generate','--target','1','--batch','1');
 assert.equal(a.filter(r=>r.generate).length,9);
 const status=a.at(-1).status;
 for(let n=4;n<=12;n++)assert.equal(status.bySize[n].layouts,1);
 const repeat=run('generate','--target','1');
 assert.equal(repeat.filter(r=>r.generate).length,0);
 assert.deepEqual(repeat.at(-1).status.bySize,status.bySize);
 const b=run('generate','--size','4','--target','3','--batch','1');
 assert.deepEqual(b.filter(r=>r.generate).map(r=>r.generate.from),[1,2]);
 assert.equal(b.at(-1).status.bySize[4].layouts,3);
 const retry=run('retry','--retryCap','1025','--retryLimit','1');
 assert.ok(retry.find(r=>r.retrySummary).retrySummary.attempted<=1);
 assert.equal(run('check')[0].integrity,'ok');
 const result={version:1,imported:first.imported,initial:status.bySize,after:run('status').at(-1).status.bySize,repeatGenerated:0,integrity:'ok'};
 console.log(JSON.stringify(result));if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(result,null,2)+'\n');
}finally{rmSync(dir,{recursive:true,force:true});}

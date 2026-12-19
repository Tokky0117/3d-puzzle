import {closeSync,mkdirSync,openSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {stageFromKey} from '../../ordinary-search-kernel.mjs';
import {runProgress} from '../progress.mjs';
import {calculateLevel} from '../export-data.mjs';
import {keyString,openPipeline,options} from '../database.mjs';

const args=process.argv.slice(2);
if(args.includes('--help')){
  console.log('node 03-level/run.mjs --dir DIR');
  process.exit(0);
}
runProgress(log=>{
  const o=options(args,['dir']);
  const {dir,search}=log.phase('DB',()=>{log.step('Lv算出用DBを開く');return openPipeline(o);});
  const outputDir=join(dir,'03-level'),output=join(outputDir,'stages.ndjson'),temp=output+'.'+process.pid+'.tmp';
  let n=0, fd, ownsTemp=false;
  try{
    log.phase('Lv算出',()=>{
      log.step('対象盤面を集計中');
      const count=search.db.prepare("SELECT count(*) AS n FROM pipeline_audit WHERE status='passed'").get().n;
      log.step(`対象 ${count} 盤面`);
      mkdirSync(outputDir,{recursive:true});
      fd=openSync(temp,'wx');ownsTemp=true;
      for(const row of search.db.prepare("SELECT root,result FROM pipeline_audit WHERE status='passed' ORDER BY root").iterate()){
        const {shortest,minDirectionalMoves,minBallMovingMoves,minDistinct,pieces}=JSON.parse(row.result);
        if(![shortest,minDirectionalMoves,minBallMovingMoves,minDistinct,pieces].every(Number.isSafeInteger))
          throw Error('missing proven metrics');
        const level=calculateLevel(shortest,minDirectionalMoves,minBallMovingMoves);
        const record={id:Buffer.from(row.root).toString('hex'),stage:stageFromKey(keyString(row.root)),
          level,levelVersion:1,shortest,minDirectionalMoves,minBallMovingMoves,minDistinct,pieces};
        writeFileSync(fd,JSON.stringify(record)+'\n');
        n++;
        if(n%100===0&&n<count)log.step(`${n} / ${count} 完了`);
      }
      log.step(`${n} / ${count} 完了`);
      log.step('出力を確定中');
      closeSync(fd);fd=undefined;
      renameSync(temp,output);
    });
    console.log(JSON.stringify({output,stages:n}));
  }finally{
    if(fd!==undefined)closeSync(fd);
    if(ownsTemp)rmSync(temp,{force:true});
    log.phase('DB',()=>search.close(),{start:'終了処理中',end:'終了処理完了'});
  }
});

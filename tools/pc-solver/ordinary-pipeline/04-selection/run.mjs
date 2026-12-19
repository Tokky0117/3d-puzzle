import {runProgress} from '../progress.mjs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {integer,options} from '../database.mjs';
import {certifiedStage,levelMetrics,progress,readCatalogue,writeExport} from '../export-data.mjs';

runProgress(log=>{
  const [mode,...args]=process.argv.slice(2);
  if(!['status','export'].includes(mode))throw Error('expected status or export');
  const o=options(args,mode==='status'?['dir','save']:['dir','size','minLv','maxLv','limit','maxBytes','after']);
  function family(stage){
    let best=null;
    for(const mirror of [false,true]){
      let pieces=stage.layers[0].blocks.map(block=>block.cells.map(([x,y])=>[mirror?stage.n-1-x:x,y]));
      for(let turn=0;turn<4;turn++){
        const value=pieces.map(piece=>piece.map(([x,y])=>y*stage.n+x).sort((a,b)=>a-b).join(',')).sort().join('|');
        if(best===null||value<best)best=value;
        pieces=pieces.map(piece=>piece.map(([x,y])=>[stage.n-1-y,x]));
      }
    }
    return stage.n+':'+best;
  }

  function exportCandidates(db,dir,path){
    const size=o.size?integer(o,'size',4,4,12):null;
    const minLv=integer(o,'minLv',1,1),maxLv=integer(o,'maxLv',Number.MAX_SAFE_INTEGER,minLv);
    const limit=integer(o,'limit',1000,1,1000000),maxBytes=integer(o,'maxBytes',8*1024*1024,1024);
    if(o.after&&!/^(?:[0-9a-f]{2})+$/i.test(o.after))throw Error('invalid --after board ID');
    const after=Buffer.from(o.after??'','hex');
    const output=join(dir,'04-selection','candidates.ndjson'), summary=join(dir,'04-selection','summary.json');
    const query=db.prepare(`SELECT a.root,a.result,coalesce(p.best,j.best) AS best,coalesce(p.shortest,j.shortest) AS shortest
      FROM pipeline_audit a
      LEFT JOIN pipeline_imported p ON p.root=a.root
      LEFT JOIN jobs j ON j.root=a.root AND j.status='solved'
      WHERE a.status='passed' AND a.root>? AND a.root>=? AND a.root<? ORDER BY a.root`);
    const hash=createHash('sha256');
    let count=0,bytes=0,lastId=null,hasMore=false,scanned=0;
    log.phase('選定用出力',()=>{
      log.step(`最大 ${limit} 件・${maxBytes} バイト`);
      writeExport(output,append=>{
        for(const row of query.iterate(after,Buffer.from([size??4]),Buffer.from([(size??12)+1]))){
          scanned++;
          if(scanned%100===0)log.step(`確認 ${scanned} 件・出力 ${count} 件・${bytes} バイト`);
          const {level}=levelMetrics(row.result);
          if(level<minLv||level>maxLv)continue;
          if(count>=limit){hasMore=true;break;}
          const candidate=certifiedStage(row);
          const {stage,pieces,minDistinct}=candidate;
          const occupied=stage.layers[0].blocks.reduce((sum,block)=>sum+block.cells.length,0);
          const item={...candidate,size:stage.n, blockUsageRate:minDistinct/pieces,
            occupiedCells:occupied,occupancyRate:occupied/(stage.n*stage.n),
            geometryFamily:family(stage),rotationCount:candidate.path.filter(a=>a.kind==='rotate').length};
          const line=JSON.stringify(item)+'\n', sizeBytes=Buffer.byteLength(line);
          if(bytes+sizeBytes>maxBytes){
            if(!count)throw Error('one stage exceeds --maxBytes; increase the limit');
            hasMore=true;break;
          }
          append(line);hash.update(line);bytes+=sizeBytes;count++;lastId=item.id;
        }
      });
      log.step(`候補 ${count} 件の出力を確定（${bytes} バイト）`);
    });
    const report={...log.phase('集計',()=>progress(db,path,log)),selection:{file:'candidates.ndjson',size,minLv,maxLv,limit,maxBytes,
      after:o.after??null,count,bytes,sha256:hash.digest('hex'),hasMore,nextAfter:hasMore?lastId:null}};
    log.phase('概要出力',()=>writeExport(summary,append=>append(JSON.stringify(report,null,2)+'\n')));
    console.log(JSON.stringify({output,summary,count,bytes,hasMore,nextAfter:report.selection.nextAfter}));
  }
  function reportStatus(db,dir,path){
    const report=log.phase('集計',()=>progress(db,path,log));
    if(!integer(o,'save',0,0,1)){
      console.log(JSON.stringify(report,null,2));
      return;
    }
    const file=join(dir,'status','status.json');
    log.phase('進捗保存',()=>writeExport(file,append=>append(JSON.stringify(report,null,2)+'\n')));
    const {boards,waiting,inProgress,awaitingAudit,auditPending,passed}=report.total;
    const display=n=>n.toLocaleString('ja-JP');
    console.log(`盤面 ${display(boards)} 件・探索待ち／途中 ${display(waiting+inProgress)} 件・監査待ち／未完了 ${display(awaitingAudit+auditPending)} 件・合格 ${display(passed)} 件`);
    console.log(`詳細JSONの保存先 ${file}`);
  }

  readCatalogue(o.dir,log,mode==='status'?reportStatus:exportCandidates);
});

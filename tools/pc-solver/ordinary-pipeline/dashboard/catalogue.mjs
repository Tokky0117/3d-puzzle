import {randomInt} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {certifiedStage,levelMetrics,progress,readCatalogue} from '../export-data.mjs';
import {runProgress} from '../progress.mjs';

const [mode,dir]=process.argv.slice(2);
runProgress(log=>{
  const args=JSON.parse(readFileSync(0,'utf8')||'{}');
  const result=readCatalogue(dir,log,(db,_dir,path)=>{
    if(mode==='status')return log.phase('集計',()=>progress(db,path,log));
    const byId=db.prepare(`SELECT a.root,a.result,coalesce(p.best,j.best) AS best,coalesce(p.shortest,j.shortest) AS shortest
      FROM pipeline_audit a LEFT JOIN pipeline_imported p ON p.root=a.root
      LEFT JOIN jobs j ON j.root=a.root AND j.status='solved'
      WHERE a.status='passed' AND a.root=? AND coalesce(p.shortest,j.shortest) IS NOT NULL`);
    function stage(id){
      const row=byId.get(Buffer.from(id,'hex'));
      if(!row)throw Error('合格・最短証明済みの盤面ではありません '+id);
      const result=certifiedStage(row);
      return {...result.stage,id,natural:true,level:result.level,shortest:result.shortest};
    }
    if(mode==='stages')return args.ids.map(stage);
    if(mode!=='draw')throw Error('不明な操作');
    const {level,count,size,excluded}=args, skipped=new Set(excluded), chosen=[];
    const rows=db.prepare(`SELECT root,result FROM pipeline_audit WHERE status='passed' AND root>=? AND root<?`);
    let available=0;
    for(const row of rows.iterate(Buffer.from([size??4]),Buffer.from([(size??12)+1]))){
      if(levelMetrics(row.result).level!==level)continue;
      const id=Buffer.from(row.root).toString('hex');
      if(skipped.has(id))continue;
      available++;
      if(chosen.length<count)chosen.push(id);
      else{
        const index=randomInt(available);
        if(index<count)chosen[index]=id;
      }
    }
    if(available<count)return {available,stages:[]};
    // Shuffle the resulting sample as well, including when every row fits.
    for(let i=chosen.length-1;i>0;i--){
      const j=randomInt(i+1);
      [chosen[i],chosen[j]]=[chosen[j],chosen[i]];
    }
    return {available,stages:chosen.map(stage)};
  });
  console.log(JSON.stringify(result));
});

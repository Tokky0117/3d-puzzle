import {runProgress} from '../progress.mjs';
import {DatabaseSync} from 'node:sqlite';
import {assetSettings} from '../../ordinary-assets.mjs';
import {ordinaryClassCodec} from '../../ordinary-class-codec.mjs';
import {decodeOrdinaryAsset} from '../../ordinary-cache.mjs';
import {blob,keyString,integer,openPipeline,options} from '../database.mjs';

const args=process.argv.slice(2);
if(args.includes('--help')){
  console.log('node 01-generate/run.mjs --dir DIR [--size 4..12|all --target N --seed N --pairs N]\nnode 01-generate/run.mjs --dir DIR --catalogue FILE [--size 4..12|all --limit N]');
  process.exit(0);
}
runProgress(log=>{
  const o=options(args,['dir','size','target','seed','pairs','minPieces','maxPieces','minDensity','maxDensity','catalogue','limit']);
  const profiles={4:[3,5],5:[4,7],6:[5,9],7:[8,12],8:[10,16],9:[13,20],10:[16,25],11:[19,31],12:[23,36]};
  const sizes=o.size&&o.size!=='all'?[integer(o,'size',4,4,12)]:Object.keys(profiles).map(Number);

  function generate(search){
    const target=integer(o,'target',100,1,0xffffffff), seed=integer(o,'seed',34123,0,0xffffffff);
    const get=search.db.prepare('SELECT next_index FROM pipeline_generation WHERE settings=?');
    const save=search.db.prepare(`INSERT INTO pipeline_generation VALUES(?,?)
      ON CONFLICT(settings) DO UPDATE SET next_index=max(next_index,excluded.next_index)`);
    for(const n of sizes){
      const [low,high]=profiles[n];
      const settings=assetSettings({n,seed,qualityCap:0,pairs:integer(o,'pairs',n>=7?2:4,1,144),
        minPieces:integer(o,'minPieces',low,1,142),maxPieces:integer(o,'maxPieces',high,1,142),
        minDensity:Number(o.minDensity??0.5),maxDensity:Number(o.maxDensity??0.75)});
      const key=JSON.stringify(settings), start=get.get(key)?.next_index??0;
      let added=0, attempted=0;
      log.step(`${n}×${n}：${Math.min(start,target)} / ${target} 配置登録済み`);
      for(let from=start;from<target;from+=64){
        const count=Math.min(64,target-from), output=search.addLayouts(settings,from,count);
        save.run(key,from+count);
        added+=output.added;attempted+=output.attempted;
        log.step(`${n}×${n}：${from+count} / ${target} 配置完了・新規盤面 ${added}`);
      }
      console.log(JSON.stringify({size:n,from:start,target,added,attempted}));
    }
  }

  function importCatalogue(search,path){
    const limit=integer(o,'limit',1000,1,100000);
    log.step('旧カタログを開く');
    const legacy=new DatabaseSync(path,{readOnly:true});
    try{
      const cursor=search.db.prepare('SELECT class_id,local_key FROM pipeline_catalogue WHERE path=?');
      const mark=search.db.prepare(`INSERT INTO pipeline_catalogue VALUES(?,?,?)
        ON CONFLICT(path) DO UPDATE SET class_id=excluded.class_id,local_key=excluded.local_key`);
      const put=search.db.prepare('INSERT OR IGNORE INTO pipeline_imported VALUES(?,?,?)');
      const status=search.db.prepare("UPDATE jobs SET status='imported' WHERE root=? AND status='queued' RETURNING id");
      const cleanNodes=search.db.prepare('DELETE FROM nodes WHERE job=?');
      const cleanPriority=search.db.prepare('DELETE FROM priorities WHERE id=?');
      let imported=0,read=0,last=cursor.get(path)??{class_id:0,local_key:Buffer.alloc(0)};
      const proofs=legacy.prepare(`SELECT a.g,a.k,a.path,a.shortest,c.example FROM assets a JOIN classes c ON c.id=a.g
        WHERE (a.g,a.k)>(?,?) ORDER BY a.g,a.k LIMIT ?`);
      log.step(`証明済み盤面の照合を開始（上限 ${limit} 件）`);
      search.db.exec('BEGIN IMMEDIATE');
      try{
        for(const row of proofs.iterate(last.class_id,last.local_key,limit)){
          last={class_id:row.g,local_key:row.k};read++;
          if(read%100===0)log.step(`証明済み盤面 ${read} 件照合中`);
          const root=ordinaryClassCodec(keyString(row.example)).decode(keyString(row.k));
          if(root.charCodeAt(0)<4)continue;
          const proof=decodeOrdinaryAsset(root,row.path);
          if(proof.shortest!==row.shortest)throw Error('catalogue proof length mismatch');
          imported+=Number(put.run(blob(root),row.path,row.shortest).changes);
          const job=status.get(blob(root));
          if(job){cleanNodes.run(job.id);cleanPriority.run(job.id);}
        }
        if(read)mark.run(path,last.class_id,last.local_key);
        search.db.exec('COMMIT');
      }catch(e){search.db.exec('ROLLBACK');throw e;}
      log.step(`証明済み盤面 ${read} 件照合完了・取り込み ${imported} 件`);
      const recovered=sizes.map(size=>{
        log.step(`${size}×${size}：旧配置を復元中`);
        const result=search.recover({size,limit,scanLimit:limit});
        log.step(`${size}×${size}：${result.layouts} 配置の確認完了・新規盤面 ${result.added}`);
        return {size,...result};
      });
      console.log(JSON.stringify({catalogue:path,proofsScanned:read,imported,recovered}));
    }finally{log.phase('DB',()=>legacy.close(),{start:'旧カタログの終了処理中',end:'旧カタログの終了処理完了'});}
  }

  const {search,catalogue}=log.phase('DB',()=>{
    log.step('生成DBを開く');
    return openPipeline(o,{create:true,useCatalogue:true});
  });
  try{
    if(catalogue){
      if(['target','seed','pairs','minPieces','maxPieces','minDensity','maxDensity'].some(k=>o[k]!==undefined))
        throw Error('generation settings cannot be used with --catalogue');
      log.phase('取り込み',()=>importCatalogue(search,catalogue));
    }else{
      if(o.limit!==undefined)throw Error('--limit is for catalogue import');
      log.phase('生成',()=>generate(search));
    }
  }finally{log.phase('DB',()=>search.close(),{start:'終了処理中',end:'終了処理完了'});}
});

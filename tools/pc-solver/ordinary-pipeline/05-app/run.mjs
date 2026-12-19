import {runProgress} from '../progress.mjs';
import {closeSync,openSync,readFileSync,readSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {options} from '../database.mjs';
import {certifiedStage,readCatalogue,writeExport} from '../export-data.mjs';

runProgress(log=>{
  const o=options(process.argv.slice(2),['dir','selected']);
  readCatalogue(o.dir,log,(db,dir)=>log.phase('アプリ用出力',()=>{
    log.step('採用IDの読み込み中');
    const source=o.selected?resolve(o.selected):join(dir,'04-selection','selected.json');
    const selection=JSON.parse(readFileSync(source,'utf8').replace(/^\uFEFF/,''));
    if(!Array.isArray(selection?.ids)||!selection.ids.length)throw Error('selected.json needs a nonempty ids array');
    log.step(`対象 ${selection.ids.length} 盤面`);
    const seen=new Set();
    const get=db.prepare(`SELECT p.root,p.best,p.shortest,a.result,a.status FROM pipeline_proofs p
      LEFT JOIN pipeline_audit a ON p.root=a.root WHERE p.root=?`);
    const output=join(dir,'05-app','stages.json'), module=join(dir,'05-app','ordinary-selected-stages.mjs');
    writeExport(output,append=>{
      append('[\n');
      for(const [i,value] of selection.ids.entries()){
        if(typeof value!=='string'||!/^(?:[0-9a-f]{2})+$/i.test(value))throw Error('invalid board ID at position '+(i+1));
        const id=value.toLowerCase();
        if(seen.has(id))throw Error('duplicate board ID '+id);
        seen.add(id);
        const root=Buffer.from(id,'hex'), size=root[0];
        if(size<4||size>12)throw Error('unsupported board size '+id);
        const row=get.get(root);
        if(!row){
          if(db.prepare('SELECT 1 FROM jobs WHERE root=?').get(root))throw Error('board has no shortest proof '+id);
          throw Error('unknown board ID '+id);
        }
        if(row.status!=='passed')throw Error('board has not passed the audit '+id);
        const {stage,level,shortest}=certifiedStage(row);
        const item={...stage,natural:true,id,name:`通常 ${stage.n}×${stage.n} ${i+1}`,level,shortest};
        append((i?',\n  ':'  ')+JSON.stringify(item));
        if((i+1)%100===0||i+1===selection.ids.length)log.step(`${i+1} / ${selection.ids.length} 完了`);
      }
      append('\n]\n');
    });
    log.step('取込用モジュールを出力中');
    writeExport(module,append=>{
      const input=openSync(output,'r'), buffer=Buffer.alloc(64*1024);
      try{
        append('export const ordinarySelectedStages = ');
        let bytes;
        while((bytes=readSync(input,buffer,0,buffer.length,null))>0)append(buffer.subarray(0,bytes));
        append(';\n');
      }finally{closeSync(input);}
    });
    console.log(JSON.stringify({output,module,selected:source,count:selection.ids.length}));
  }));
});

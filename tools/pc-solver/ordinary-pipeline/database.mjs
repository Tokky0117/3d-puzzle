import {mkdirSync,realpathSync,existsSync,statSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openSearch} from '../ordinary-persistent-search.mjs';

export const blob = key => Buffer.from(key,'latin1');
export const keyString = bytes => Buffer.from(bytes).toString('latin1');

export function options(args,allowed){
  const out = {};
  for(let i=0;i<args.length;i+=2){
    const [flag,value]=args.slice(i,i+2), name=flag.slice(2);
    if(!flag.startsWith('--')||!allowed.includes(name)||value===undefined||
      value.startsWith('--')||Object.hasOwn(out,name))throw Error('invalid option '+flag);
    out[name]=value;
  }
  if(!out.dir)throw Error('--dir is required');
  return out;
}

export function integer(opts,name,fallback,min,max=Number.MAX_SAFE_INTEGER){
  const value=Number(opts[name]??fallback);
  if(!Number.isSafeInteger(value)||value<min||value>max)throw Error('invalid --'+name);
  return value;
}

export function openPipeline(opts,{create=false,useCatalogue=false,size=null}={}){
  const dir=resolve(opts.dir), path=join(dir,'boards.sqlite');
  if(create)mkdirSync(dir,{recursive:true});
  else if(!existsSync(path))throw Error('run 01-generate first');
  const catalogue=useCatalogue&&opts.catalogue?realpathSync(opts.catalogue):null;
  if(catalogue&&existsSync(path)&&catalogue===realpathSync(path))throw Error('catalogue must be a separate file');
  if(existsSync(path)&&statSync(path).size>0){
    const check=new DatabaseSync(path,{readOnly:true});
    try{
      const signature=check.prepare("SELECT v FROM metadata WHERE k='signature'").get();
      if(JSON.parse(signature?.v??'null')?.heuristic!=='support')
        throw Error('boards.sqlite must be a support search database; import an existing catalogue with --catalogue');
    }finally{check.close();}
  }
  const search=openSearch(path,{catalogue,heuristic:'support',size});
  try{
    search.db.exec(`
      CREATE TABLE IF NOT EXISTS pipeline_generation (
        settings TEXT PRIMARY KEY, next_index INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS pipeline_catalogue (
        path TEXT PRIMARY KEY, class_id INTEGER NOT NULL, local_key BLOB NOT NULL
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS pipeline_imported (
        root BLOB PRIMARY KEY, best BLOB NOT NULL, shortest INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE VIEW IF NOT EXISTS pipeline_proofs AS
        SELECT root,best,shortest FROM pipeline_imported
        UNION ALL
        SELECT root,best,shortest FROM jobs WHERE status='solved'
          AND NOT EXISTS (SELECT 1 FROM pipeline_imported WHERE pipeline_imported.root=jobs.root);
      CREATE TABLE IF NOT EXISTS pipeline_audit (
        root BLOB PRIMARY KEY, status TEXT NOT NULL, result TEXT NOT NULL, cap INTEGER NOT NULL
      ) WITHOUT ROWID;
    `);
    return {search,dir,catalogue};
  }catch(e){search.close();throw e;}
}

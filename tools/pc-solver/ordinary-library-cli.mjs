// Node >=22.13: durable, indexed binary state/asset catalogue.
// Run one writer per database. Each layout is committed as one transaction.
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {assetSettings,generateLayout} from './ordinary-assets.mjs';
import {OrdinaryCache,solveCachedOrdinary,encodeOrdinaryAsset,decodeOrdinaryAsset} from './ordinary-cache.mjs';
const args=process.argv.slice(2),opts={qualityCap:0};let dbPath='ordinary-assets.sqlite',from=0,count=100,learnBounds=0,exportLimit=null;
if(args.includes('--help')){console.log('node ordinary-library-cli.mjs --db FILE --from 0 --count 100 [--learnBounds 0|1] [--exportLimit N] [ordinary asset options]');process.exit(0);}
const allowed=new Set(Object.keys(assetSettings()));
for(let i=0;i<args.length;i+=2){
 const a=args[i],v=args[i+1],name=a.replace(/^--/,'');if(!a.startsWith('--')||v===undefined||v.startsWith('--'))throw Error('expected --option value');
 if(name==='db')dbPath=v;else if(name==='from')from=Number(v);else if(name==='count')count=Number(v);else if(name==='learnBounds')learnBounds=Number(v);else if(name==='exportLimit')exportLimit=Number(v);else if(allowed.has(name))opts[name]=Number(v);else throw Error('unknown option '+name);
}
if(!Number.isSafeInteger(from)||from<0||!Number.isSafeInteger(count)||count<1||from+count>0xffffffff||![0,1].includes(learnBounds)||exportLimit!==null&&(!Number.isSafeInteger(exportLimit)||exportLimit<1))throw Error('bad arguments');
const settings=assetSettings(opts);
if(settings.qualityCap!==0)throw Error('library generation separates quality checks; use --qualityCap 0');
const hash=createHash('sha256');for(const name of ['../layered-test/natural-move-resolution.mjs','../layered-test/natural-physics.mjs','../layered-test/natural-game.mjs','./ordinary-cache.mjs','./ordinary-assets.mjs'])hash.update(readFileSync(new URL(name,import.meta.url)));
const signature=JSON.stringify({schema:1,source:hash.digest('hex')});
const db=new DatabaseSync(dbPath);db.exec(`
 PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
 PRAGMA cache_size=-32768;
 CREATE TABLE IF NOT EXISTS metadata(k TEXT PRIMARY KEY,v TEXT NOT NULL) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS distances(k BLOB PRIMARY KEY,d INTEGER NOT NULL,action INTEGER NOT NULL) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS assets(k BLOB PRIMARY KEY,path BLOB NOT NULL,shortest INTEGER NOT NULL,origin TEXT NOT NULL) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS layouts(run TEXT NOT NULL,idx INTEGER NOT NULL,summary TEXT NOT NULL,PRIMARY KEY(run,idx)) WITHOUT ROWID;
`);
const meta=db.prepare('SELECT v FROM metadata WHERE k=?'),putMeta=db.prepare('INSERT OR IGNORE INTO metadata VALUES(?,?)');
putMeta.run('signature',signature);if(meta.get('signature').v!==signature)throw Error('library version differs; migrate or use another database');
const get=db.prepare('SELECT d,action FROM distances WHERE k=?'),put=db.prepare('INSERT INTO distances VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET d=excluded.d,action=excluded.action');
const blob=k=>Buffer.from(k,'latin1'),cache=new OrdinaryCache();cache.records={get:k=>get.get(blob(k)),set:(k,r)=>put.run(blob(k),r.d,r.action)};
const getLayout=db.prepare('SELECT summary FROM layouts WHERE run=? AND idx=?'),putLayout=db.prepare('INSERT INTO layouts VALUES(?,?,?)'),putAsset=db.prepare('INSERT OR IGNORE INTO assets VALUES(?,?,?,?)');
const run=JSON.stringify({settings,learnBounds});let generated=0,reused=0,newAssets=0,expanded=0,exactHits=0,boundPrunes=0;
if(exportLimit!==null){
 for(const r of db.prepare('SELECT k,path,shortest,origin FROM assets ORDER BY shortest DESC,k LIMIT ?').iterate(exportLimit)){
  const a=decodeOrdinaryAsset(Buffer.from(r.k).toString('latin1'),r.path);
  if(a.shortest!==r.shortest)throw Error('stored length mismatch');
  console.log(JSON.stringify({...a,origin:JSON.parse(r.origin)}));
 }
 db.close();process.exit(0);
}
for(let i=from;i<from+count;i++){
 db.exec('BEGIN IMMEDIATE');
 try{
  const existing=getLayout.get(run,i);
  if(existing){reused++;db.exec('COMMIT');continue;}
  const stats={expanded:0,exactHits:0,boundPrunes:0};
  const row=generateLayout(i,settings,(s,cap,o)=>{const p=solveCachedOrdinary(s,cap,{...o,cache,learnBounds:!!learnBounds});for(const k of Object.keys(stats))stats[k]+=p[k];return p;});
  let added=0;
  for(const a of row.assets){const b=encodeOrdinaryAsset(a.stage,a.proof.path);added+=Number(putAsset.run(blob(b.key),b.bytes,a.shortest,JSON.stringify({id:a.id,seed:settings.seed,index:i})).changes);}
  const summary={status:row.status,counts:row.counts,attempted:row.attempted??0,added,...stats};
  putLayout.run(run,i,JSON.stringify(summary));db.exec('COMMIT');generated++;newAssets+=added;expanded+=stats.expanded;exactHits+=stats.exactHits;boundPrunes+=stats.boundPrunes;console.log(JSON.stringify({index:i,...summary}));
 }catch(e){db.exec('ROLLBACK');throw e;}
}
const totalAssets=db.prepare('SELECT count(*) AS n FROM assets').get().n,totalDistances=db.prepare('SELECT count(*) AS n FROM distances').get().n;
console.log(JSON.stringify({summary:{generated,reused,newAssets,totalAssets,totalDistances,expanded,exactHits,boundPrunes}}));db.close();

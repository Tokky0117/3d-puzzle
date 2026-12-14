// Explicit offline integration of proven sidecar assets into the v2 catalogue.
// Never run while the legacy writer is active. No schema/signature changes.
import {DatabaseSync} from 'node:sqlite';
import {openSearch} from './ordinary-persistent-search.mjs';
import {ordinaryClassCodec} from './ordinary-class-codec.mjs';
import {ordinaryBinaryKey,encodeOrdinaryAsset} from './ordinary-cache.mjs';
import {actionCode} from './ordinary-search-kernel.mjs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
const game=createNaturalGame(),blob=k=>Buffer.from(k,'latin1');
export function mergeProven(sidecar,catalogue,{stopped=false,heuristic='pdb'}={}){
 if(!stopped)throw Error('stop every catalogue writer before merge');
 const search=openSearch(sidecar,{catalogue,heuristic});let db;
 try{
  db=new DatabaseSync(catalogue);db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
  const getClass=db.prepare('SELECT id FROM classes WHERE header=?'),addClass=db.prepare('INSERT OR IGNORE INTO classes(header,example) VALUES(?,?)');
  const find=db.prepare('SELECT d,action FROM distances WHERE g=? AND k=?'),put=db.prepare('INSERT INTO distances VALUES(?,?,?,?) ON CONFLICT(g,k) DO UPDATE SET d=excluded.d,action=excluded.action');
  const findAsset=db.prepare('SELECT shortest FROM assets WHERE g=? AND k=?'),putAsset=db.prepare('INSERT OR IGNORE INTO assets VALUES(?,?,?,?,?)'),delPending=db.prepare('DELETE FROM pending WHERE g=? AND k=?');
  let inserted=0,duplicates=0,distances=0,clearedPending=0;
  for(const a of search.exportSolved()){
   const encoded=encodeOrdinaryAsset(a.stage,a.path),codec=ordinaryClassCodec(encoded.key),header=blob(codec.header);
   db.exec('BEGIN IMMEDIATE');
   try{
    addClass.run(header,blob(encoded.key));const g=getClass.get(header).id,k=blob(codec.encode(encoded.key)),existing=findAsset.get(g,k);
    if(existing&&existing.shortest!==a.shortest)throw Error('inconsistent merged shortest');
    let s=game.initial(a.stage);
    for(let i=0;i<a.path.length;i++){
     const raw=ordinaryBinaryKey(s),key=blob(codec.encode(raw)),d=a.path.length-i,old=find.get(g,key);
     if(old&&(old.d>d||old.action!==65535&&old.d!==d))throw Error('inconsistent merged suffix');
     if(!old||old.action===65535){put.run(g,key,d,actionCode(s,a.path[i]));distances++;}
     s=game.apply(s,a.path[i]).state;
    }
    if(!s.clear)throw Error('merged witness not clear');
    const origin=JSON.stringify({id:'ordinary-unrestricted-'+Buffer.from(encoded.key,'latin1').toString('hex'),proof:'unrestricted-exact-a-star-v1',source:a.origin});
    const added=Number(putAsset.run(g,k,encoded.bytes,a.shortest,origin).changes);
    inserted+=added;duplicates+=1-added;clearedPending+=Number(delPending.run(g,k).changes);
    db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e;}
  }
  return {inserted,duplicates,distances,clearedPending,integrity:db.prepare('PRAGMA integrity_check').get().integrity_check};
 }finally{db?.close();search.close();}
}

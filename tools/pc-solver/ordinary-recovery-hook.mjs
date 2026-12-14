// Test-only preload: intercept the real SQLite COMMIT boundary in a child.
// Never imported by the production CLI. Parent kills the blocked child.
import {DatabaseSync} from 'node:sqlite';
import {writeSync} from 'node:fs';
const phase=process.env.ORDINARY_RECOVERY_PHASE;
const target=Number(process.env.ORDINARY_RECOVERY_COMMIT);
if(!['before','after'].includes(phase)||!Number.isSafeInteger(target)||target<1)throw Error('invalid recovery hook configuration');
const original=DatabaseSync.prototype.exec;
let commits=0,inside=false;
function stop(){
 writeSync(2,'ORDINARY_RECOVERY_READY '+phase+' '+target+'\n');
 // Bounded guard: if the parent cannot kill the child, fail instead of
 // letting it continue into the next transaction.
 Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,30000);
 throw Error('recovery test parent did not terminate child');
}
DatabaseSync.prototype.exec=function(sql,...args){
 const command=String(sql).trim().toUpperCase();
 if(command==='BEGIN IMMEDIATE'){
  const r=original.call(this,sql,...args);inside=true;return r;
 }
 if(command==='COMMIT'&&inside){
  commits++;
  if(commits===target&&phase==='before')stop();
  const r=original.call(this,sql,...args);inside=false;
  if(commits===target&&phase==='after')stop();
  return r;
 }
 if(command==='ROLLBACK')inside=false;
 return original.call(this,sql,...args);
};

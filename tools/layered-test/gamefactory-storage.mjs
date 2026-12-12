// Keep prototype-24 storage availability semantics while delegating JSON I/O to GameFactory.
import {createJsonStorage} from './vendor/gamefactory/core.mjs';
export function createGameStorage(storage,key,{invalidReadUnavailable=false}={}){
 const backend=storage?{getItem:k=>storage.getItem(k)||null,setItem:(k,v)=>storage.setItem(k,v)}:null;
 const io=createJsonStorage(backend,key);
 let available=!!storage;
 return {
  get available(){return available;},
  read(){
   const r=io.read();
   if(r.status==='unavailable'||(r.status==='invalid'&&invalidReadUnavailable))available=false;
   return r.status==='ok'?r.value:null;
  },
  write(value){available=io.write(value).status==='ok';return available;}
 };
}

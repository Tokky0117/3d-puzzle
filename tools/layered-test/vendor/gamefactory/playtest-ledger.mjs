// Generic, local-only playtest ledger. A visit records active wall-clock
// time and caller-supplied events. Rating policy and UI stay with the game.
const clone=x=>JSON.parse(JSON.stringify(x));
export function createPlaytestLedger(io,allowedIds,{clock=()=>Date.now()}={}){
 const allowed=new Set(allowedIds),data={version:1,records:Object.create(null)};
 const loaded=io.read();
 if(loaded?.version===1&&loaded.records&&typeof loaded.records==='object'){
  for(const id of allowed){
   const row=loaded.records[id];
   if(row&&Array.isArray(row.visits)&&row.visits.every(v=>v&&Array.isArray(v.events)&&Number.isFinite(v.elapsedMs))){
    data.records[id]=clone(row);
   }
  }
 }
 let id=null,visit=null,since=null;
 const persist=()=>io.write(data);
 const elapsed=()=>visit?visit.elapsedMs+(since===null?0:Math.max(0,clock()-since)):0;
 function pause(){
  if(visit&&since!==null){visit.elapsedMs=elapsed();since=null;persist();}
 }
 function resume(){if(visit&&since===null)since=clock();}
 function record(type,payload={}){
  if(!visit)return false;
  const ms=elapsed();visit.events.push({type,ms,payload:clone(payload)});
  // Persist a durable elapsed checkpoint without double counting active time.
  if(since!==null){visit.elapsedMs=ms;since=clock();}
  return persist();
 }
 function stop(){if(visit){pause();record('leave');}id=null;visit=null;since=null;}
 function start(next){
  stop();if(!allowed.has(next))return false;
  id=next;const row=data.records[id]??={visits:[],rating:null};
  visit={number:row.visits.length+1,blind:row.rating==null,elapsedMs:0,events:[]};
  row.visits.push(visit);resume();record('enter');return true;
 }
 function rating(target){const r=data.records[target]?.rating;return r?clone(r):null;}
 function submit(payload){
  if(!visit||rating(id))return false;
  pause();
  return saveRating({...clone(payload),visit:visit.number,elapsedMs:visit.elapsedMs,blind:visit.blind},'rating-submitted');
 }
 function revise(changes){
  if(!visit||!rating(id))return false;
  const previous=rating(id);
  return saveRating({...previous,...clone(changes),visit:previous.visit,elapsedMs:previous.elapsedMs,blind:previous.blind},'rating-revised');
 }
 function saveRating(next,type){
  const row=data.records[id],previous=row.rating;
  row.rating=next;
  if(record(type))return true;
  visit.events.pop();
  row.rating=previous;
  return false;
 }
 function snapshot(){
  const result=clone(data);
  if(visit)result.records[id].visits[visit.number-1].elapsedMs=elapsed();
  return result;
 }
 return {start,stop,pause,resume,record,submit,revise,rating,snapshot,elapsed,
  get available(){return io.available;},get current(){return id;}};
}

// Trial evaluation. Ratio is provisional until playtesting/calibration is complete.
export const trialShortest=Object.freeze({
 'current-policy-1094':11,'current-policy-7005':14,'current-policy-20008':18,
 'current-policy-22015':22,'current-policy-top-38014':22,'current-policy-38120':25,
 'current-policy-top-38120':27,'current-policy-twelve-38120':25,'current-policy-twelve-top-38120':27,
 'reference-400':53,'reference-600':59,'dry-12-2layer-56':56,'dry-12-3layer-98':98
});
export const STORAGE_KEY='layered-puzzle:trial-progress:v1';
export function thresholds(id){
 if(!Object.hasOwn(trialShortest,id))return null;
 const shortest=trialShortest[id];
 return {shortest,star2:Math.ceil(shortest*13/10)};
}
export function rateClear(id,moves){
 const t=thresholds(id);
 if(!t||!Number.isSafeInteger(moves)||moves<t.shortest)return 0;
 return moves===t.shortest?3:moves<=t.star2?2:1;
}
export function readProgress(raw){
 const out=Object.create(null);
 if(!raw)return out;
 try{
  const parsed=JSON.parse(raw);
  if(parsed?.version!==1||!parsed.records||typeof parsed.records!=='object')return out;
  for(const id of Object.keys(trialShortest)){
   const r=parsed.records[id],t=thresholds(id);
   if(!r||!Number.isSafeInteger(r.bestMoves)||r.bestMoves<t.shortest||!Number.isInteger(r.bestStars)||r.bestStars<1||r.bestStars>3)continue;
   // Derive current rating from best moves but never remove an earned star
   // or a disclosed threshold if calibration changes in a later version.
   out[id]={bestMoves:r.bestMoves,bestStars:Math.max(r.bestStars,rateClear(id,r.bestMoves)),
    reveal2:true,reveal3:r.reveal3===true||r.bestStars>=2||rateClear(id,r.bestMoves)>=2};
  }
 }catch{}
 return out;
}
export function recordClear(records,id,moves){
 const stars=rateClear(id,moves);if(!stars)return null;
 const old=records[id];
 const next={bestMoves:Math.min(old?.bestMoves??moves,moves),bestStars:Math.max(old?.bestStars??0,stars),
  reveal2:true,reveal3:old?.reveal3===true||stars>=2};
 const changed=!old||JSON.stringify(old)!==JSON.stringify(next);
 if(changed)records[id]=next;
 return {stars,record:next,changed};
}
export function visibleGoals(records,id){
 const t=thresholds(id);if(!t)return null;
 const r=records[id];
 return {bestMoves:r?.bestMoves??null,bestStars:r?.bestStars??0,
  star2:r?.reveal2?t.star2:null,star3:r?.reveal3?t.shortest:null};
}
export function createProgressStore(storage){
 let records=Object.create(null),available=!!storage;
 try{if(storage)records=readProgress(storage.getItem(STORAGE_KEY));}catch{available=false;}
 return {
  goals:id=>visibleGoals(records,id),
  get available(){return available;},
  clear(id,moves){
   const result=recordClear(records,id,moves);
   if(result?.changed){
    try{if(!storage)throw Error('storage unavailable');storage.setItem(STORAGE_KEY,JSON.stringify({version:1,records}));available=true;}
    catch{available=false;}
   }
   return result;
  }
 };
}

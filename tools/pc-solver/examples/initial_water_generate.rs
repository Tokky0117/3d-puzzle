//! Fixed-water candidate search. Legacy insertion certificates are never reused.
use puzzle_pc::{ice::{IceStage,IceState,IceRestrictions,solve_ice,solve_ice_restricted},InitialWater};
use serde_json::{json,Value};
use std::{env,fs,collections::BTreeMap};
fn main(){
 let args:Vec<String>=env::args().collect();
 let input:Value=serde_json::from_str(&fs::read_to_string(&args[1]).unwrap()).unwrap();
 let mut base:IceStage=serde_json::from_value(input["stage"].clone()).unwrap();
 let attempts:usize=args[2].parse().unwrap();let cap:usize=args[3].parse().unwrap();let min:usize=args[4].parse().unwrap();
 base.water_enabled=false;base.initial_waters=Some(vec![]);
 let mut stats=BTreeMap::<String,usize>::new();let mut candidates=Vec::new();
 let mut bump=|s:&str|*stats.entry(s.to_string()).or_default()+=1;
 let dry=IceState::new(&base).map(|s|solve_ice(s,cap,true));
 if let Ok(ref proof)=dry{bump(match proof.status{"unsolvable"=>"dry_unsolvable","solved"=>"dry_solved",_=>"dry_limit"});}
 else{bump("dry_invalid");}
 // The dry counterfactual must be a valid settled board, with a complete proof.
 // No-water search is not equivalent to forbidding insert actions in this mode.
 if dry.as_ref().is_ok_and(|s|s.status=="unsolvable"){
  let dry=dry.unwrap();let mut positions=Vec::new();
  for y in (0..base.n).rev(){for x in 0..base.n{for z in 0..base.layers.len(){
   let p=[x,y];if !base.layers[z].blocks.iter().any(|b|b.cells.contains(&p)){positions.push(InitialWater{z,p});}
  }}}
  for w in positions.into_iter().take(attempts){
   bump("attempted");let mut stage=base.clone();
   stage.name=format!("{}-initial-water-{}-{}-{}",base.name,w.z,w.p[0],w.p[1]);
   stage.initial_waters=Some(vec![w]);
   let Ok(root)=IceState::new(&stage)else{bump("unstable_or_invalid");continue;};
   let sol=solve_ice(root.clone(),cap,true);
   if sol.status!="solved"{bump(sol.status);continue;}
   if sol.path.len()<min{bump("short");continue;}
   let mut s=root.clone();let mut rises=0;let mut falls=0;let mut breaks=0;
   for &a in &sol.path{s=s.apply_traced(a,true,|_,k|match k{"rise"=>rises+=1,"fall"=>falls+=1,"ice-break"=>breaks+=1,_=>{}}).unwrap();}
   assert!(s.is_clear());
   if rises==0{bump("no_witness_rise");continue;}
   let no_rise=solve_ice_restricted(root,cap,IceRestrictions{forbid_rise:true,..Default::default()});
   if no_rise.status!="unsolvable"{bump(if no_rise.status=="limit"{"rise_proof_limit"}else{"rise_optional"});continue;}
   bump("accepted");
   candidates.push(json!({"stage":stage,"shortest":sol.path.len(),"witness":sol.path,"normal":sol,
    "without_initial_water":&dry,"without_rise":no_rise,"rises":rises,"falls":falls,"breaks":breaks,"strict_hole_audit":"not-run"}));
   if candidates.len()>=2{break;}
  }
 }
 println!("{}",serde_json::to_string_pretty(&json!({"mode":"initial-water","cap":cap,"min":min,"stats":stats,"candidates":candidates,"status":if candidates.is_empty(){"no-candidate"}else{"experimental-candidates"}})).unwrap());
}

use puzzle_pc::gamefactory_generation::{necessity,Necessity};
use puzzle_pc::{Action,dense_candidate,ice::{IceStage,IceState,IceBlock,IceLayer,IceRestrictions,solve_ice,solve_ice_restricted}};
use serde_json::{json,Value};
use std::{fs,env};
fn convert(s:puzzle_pc::Stage)->IceStage{
 IceStage{name:s.name,n:s.n,start:s.start,water_enabled:s.water_enabled,initial_waters:None,layers:s.layers.into_iter().map(|l|IceLayer{holes:l.holes,blocks:l.blocks.into_iter().map(|b|IceBlock{fixed:b.fixed,cells:b.cells,ice:false}).collect()}).collect()}
}
fn check(stage:&IceStage,cap:usize,min:usize,wet:bool,stats:&mut Value)->Option<Value>{
 let bump=|s:&mut Value,k:&str|s[k]=json!(s[k].as_u64().unwrap_or(0)+1);
 bump(stats,"attempted");
 let Ok(root)=IceState::new(stage)else{bump(stats,"invalid");return None;};
 let sol=solve_ice(root.clone(),cap,true);
 if sol.status!="solved"{bump(stats,sol.status);return None;}
 if sol.path.len()<min{bump(stats,"short");return None;}
 let mut s=root.clone();let mut breaks=0;let mut falls=0;let mut rises=0;
 for &a in &sol.path{
  s=s.apply_traced(a,true,|_,kind|match kind{"ice-break"=>breaks+=1,"fall"=>falls+=1,"rise"=>rises+=1,_=>{}}).unwrap();
 }
 if !s.is_clear()||breaks==0{bump(stats,"no_witness_break");return None;}
 let no_break=solve_ice_restricted(root.clone(),cap,IceRestrictions{forbid_break:true,..Default::default()});
 match necessity(no_break.status){Necessity::Required=>{},Necessity::Unknown=>{bump(stats,"break_proof_limit");return None;},Necessity::Optional=>{bump(stats,"break_optional");return None;}}
 let mut water=None;let mut rise=None;
 if wet{
  let w=solve_ice_restricted(root.clone(),cap,IceRestrictions{forbid_water:true,..Default::default()});
  match necessity(w.status){Necessity::Required=>{},Necessity::Unknown=>{bump(stats,"water_proof_limit");return None;},Necessity::Optional=>{bump(stats,"water_optional");return None;}}
  let r=solve_ice_restricted(root,cap,IceRestrictions{forbid_rise:true,..Default::default()});
  match necessity(r.status){Necessity::Required=>{},Necessity::Unknown=>{bump(stats,"rise_proof_limit");return None;},Necessity::Optional=>{bump(stats,"rise_optional");return None;}}
  water=Some(w);rise=Some(r);
 }
 let inserts=sol.path.iter().filter(|a|matches!(a,Action::Insert{..})).count();
 Some(json!({"stage":stage,"shortest":sol.path.len(),"witness":sol.path,"normal":sol,"without_break":no_break,"without_water":water,"without_rise":rise,"breaks":breaks,"falls":falls,"rises":rises,"water_inserts":inserts,"strict_hole_audit":"not-run"}))
}
fn main(){
 let args:Vec<_>=env::args().collect();
 let mode=args.get(1).expect("dry N SEED ATTEMPTS CAP MIN | wet SOURCE ATTEMPTS CAP MIN");
 let mut stats=json!({});let mut candidates=Vec::new();
 if mode=="dry"{
  let n:usize=args[2].parse().unwrap();let seed:u64=args[3].parse().unwrap();let attempts:usize=args[4].parse().unwrap();let cap:usize=args[5].parse().unwrap();let min:usize=args[6].parse().unwrap();
  for i in 0..attempts{
   let mut stage=convert(dense_candidate(n,80,seed.wrapping_add(i as u64)).unwrap());
   // Freeze some ordinary blocks; convert one singleton into movable ice.
   let blocks=&mut stage.layers[0].blocks;
   let singles:Vec<_>=blocks.iter().enumerate().filter(|(_,b)|b.cells.len()==1).map(|(j,_)|j).collect();
   if singles.is_empty(){continue;}
   let j=singles[i%singles.len()];
   for (k,b) in blocks.iter_mut().enumerate(){b.fixed=k!=j&&(k+i)%3!=0;}
   blocks[j].ice=true;blocks[j].fixed=false;
   stage.name=format!("ice-dry-{n}-{}",seed.wrapping_add(i as u64));
   if let Some(v)=check(&stage,cap,min,false,&mut stats){candidates.push(v);if candidates.len()>=3{break;}}
  }
 }else if mode=="wet"{
  let source:Value=serde_json::from_str(&fs::read_to_string(&args[2]).unwrap()).unwrap();
  let base:IceStage=serde_json::from_value(source["stage"].clone()).unwrap();
  assert!(base.water_enabled&&base.initial_waters.is_none(),"legacy insertion generator only");
  let attempts:usize=args[3].parse().unwrap();let cap:usize=args[4].parse().unwrap();let min:usize=args[5].parse().unwrap();
  // First try replacing existing fixed/ordinary singleton obstacles.
  // Re-prove the full combined rules; prior wet certificates do not transfer.
  let mut locations=Vec::new();
  for (z,l) in base.layers.iter().enumerate(){for (i,b) in l.blocks.iter().enumerate(){if b.cells.len()==1{locations.push((z,i));}}}
  // Interleave floors instead of exhausting the first floor first.
  locations.sort_by_key(|&(z,i)|(i,z));
  for (z,i) in locations.into_iter().take(attempts){
   let mut stage=base.clone();let b=&mut stage.layers[z].blocks[i];b.fixed=false;b.ice=true;
   stage.name=format!("{}-ice-{z}-{i}",base.name);
   if let Some(v)=check(&stage,cap,min,true,&mut stats){candidates.push(v);if candidates.len()>=2{break;}}
  }
 }else{panic!("unknown mode");}
 println!("{}",serde_json::to_string_pretty(&json!({"status":if candidates.is_empty(){"no-candidate"}else{"experimental-candidates"},"mode":mode,"stats":stats,"candidates":candidates})).unwrap());
}

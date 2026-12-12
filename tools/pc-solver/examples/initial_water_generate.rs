//! Fixed-water candidate search. Legacy insertion certificates are never reused.
use puzzle_pc::{ice::{IceStage,IceState,IceBlock,IceLayer,IceRestrictions,solve_ice,solve_ice_restricted},InitialWater,Point,gamefactory_generation::SeededRng};
use serde_json::{json,Value};
use std::{env,fs,collections::BTreeMap};

type Stats=BTreeMap<String,usize>;
fn bump(stats:&mut Stats,k:&str){*stats.entry(k.into()).or_default()+=1;}
fn prove(stage:&IceStage,cap:usize,min:usize,stats:&mut Stats)->Option<Value>{
 bump(stats,"attempted");
 let waters=stage.initial_waters.as_ref().unwrap();
 assert!(!stage.water_enabled&&!waters.is_empty());
 let Ok(root)=IceState::new(stage)else{bump(stats,"unstable_or_invalid");return None;};
 // Each counterfactual must start from a valid settled board, and exhaust its
 // reachable states. No inference from a limit or invalid start.
 let mut dry=stage.clone();dry.initial_waters=Some(vec![]);
 let Ok(dry)=IceState::new(&dry)else{bump(stats,"dry_invalid");return None;};
 let dry=solve_ice(dry,cap,true);
 if dry.status!="unsolvable"{bump(stats,if dry.status=="limit"{"dry_limit"}else{"dry_solved"});return None;}
 let sol=solve_ice(root.clone(),cap,true);
 if sol.status!="solved"{bump(stats,sol.status);return None;}
 if sol.path.len()<min{bump(stats,"short");return None;}
 let mut s=root.clone();let mut rises=0;let mut falls=0;let mut breaks=0;
 for &a in &sol.path{s=s.apply_traced(a,true,|_,k|match k{"rise"=>rises+=1,"fall"=>falls+=1,"ice-break"=>breaks+=1,_=>{}}).unwrap();}
 assert!(s.is_clear());
 if rises==0{bump(stats,"no_witness_rise");return None;}
 let no_rise=solve_ice_restricted(root,cap,IceRestrictions{forbid_rise:true,..Default::default()});
 if no_rise.status!="unsolvable"{bump(stats,if no_rise.status=="limit"{"rise_proof_limit"}else{"rise_optional"});return None;}
 let mut individual=Vec::new();
 for i in 0..waters.len(){
  let result=if waters.len()==1{serde_json::to_value(&dry).unwrap()}else{
   let mut reduced=stage.clone();reduced.initial_waters.as_mut().unwrap().remove(i);
   let Ok(root)=IceState::new(&reduced)else{bump(stats,"individual_invalid");return None;};
   let proof=solve_ice(root,cap,true);
   if proof.status!="unsolvable"{bump(stats,if proof.status=="limit"{"individual_limit"}else{"individual_optional"});return None;}
   serde_json::to_value(proof).unwrap()
  };
  individual.push(json!({"index":i,"removed":waters[i],"result":result}));
 }
 bump(stats,"accepted");
 Some(json!({"stage":stage,"shortest":sol.path.len(),"witness":sol.path,"normal":sol,
 "without_initial_water":dry,"without_each_water":individual,"without_rise":no_rise,"rises":rises,"falls":falls,"breaks":breaks,"strict_hole_audit":"not-run"}))
}
fn empty(layer:&IceLayer,p:Point)->bool{!layer.blocks.iter().any(|b|b.cells.contains(&p))}
fn positions(base:&IceStage)->Vec<InitialWater>{
 let mut out=Vec::new();
 for y in (0..base.n).rev(){for x in 0..base.n{for z in 0..base.layers.len(){
  let p=[x,y];if empty(&base.layers[z],p){out.push(InitialWater{z,p});}
 }}}
 out
}
fn fresh(n:usize,depth:usize,seed:u64,count:usize)->Option<IceStage>{
 let mut rng=SeededRng::new(seed);
 // Small rotating mazes with mostly fixed obstacles and occasional movable
 // singletons. Upper floors have two exits; the last floor only one.
 let mut layers=Vec::new();
 for z in 0..depth{
  let mut blocks=Vec::new();
  for y in 0..n{for x in 0..n{
   if rng.index(100)<45 {blocks.push(IceBlock{fixed:rng.index(100)<90,cells:vec![[x,y]],ice:false});}
  }}
  let mut holes=Vec::new();
  while holes.len()<if z+1==depth{1}else{2}{
   let p=[rng.index(n),rng.index(n)];if !holes.contains(&p){holes.push(p);}
  }
  layers.push(IceLayer{holes,blocks});
 }
 let start=[rng.index(n),n-1];
 // Keep the ball's start valid without silently modifying a supplied stage.
 layers[0].blocks.retain(|b|!b.cells.contains(&start));
 let mut stage=IceStage{name:format!("fixed-water-{n}-{depth}-{seed}-{count}"),n,start,layers,water_enabled:false,initial_waters:Some(vec![])};
 let mut free=positions(&stage);
 // Prefer lower-layer stable placements. Full initializer rejects movement.
 free.retain(|w|w.z>0&&(w.p[1]+1==n||!empty(&stage.layers[w.z],[w.p[0],w.p[1]+1])));
 if free.len()<count{return None;}
 for _ in 0..count{
  let i=rng.index(free.len());stage.initial_waters.as_mut().unwrap().push(free.swap_remove(i));
 }
 Some(stage)
}
fn main(){
 let args:Vec<String>=env::args().collect();
 let mut stats=Stats::new();let mut candidates=Vec::new();
 let (cap,min)=if args[1]=="fresh"{
  let n:usize=args[2].parse().unwrap();let depth:usize=args[3].parse().unwrap();let seed:u64=args[4].parse().unwrap();let attempts:usize=args[5].parse().unwrap();
  let cap:usize=args[6].parse().unwrap();let min:usize=args[7].parse().unwrap();let count:usize=args[8].parse().unwrap();
  assert!((2..=5).contains(&n)&&(2..=3).contains(&depth)&&(1..=2).contains(&count)&&attempts<=2048&&cap<=30000);
  for i in 0..attempts{
   let Some(stage)=fresh(n,depth,seed.wrapping_add(i as u64),count)else{bump(&mut stats,"no_positions");continue;};
   if let Some(c)=prove(&stage,cap,min,&mut stats){candidates.push(c);if candidates.len()>=2{break;}}
  }
  (cap,min)
 }else{
  let input:Value=serde_json::from_str(&fs::read_to_string(&args[1]).unwrap()).unwrap();
  let mut base:IceStage=serde_json::from_value(input["stage"].clone()).unwrap();
  let attempts:usize=args[2].parse().unwrap();let cap:usize=args[3].parse().unwrap();let min:usize=args[4].parse().unwrap();
  base.water_enabled=false;base.initial_waters=Some(vec![]);
  for w in positions(&base).into_iter().take(attempts){
   let mut stage=base.clone();stage.name=format!("{}-initial-water-{}-{}-{}",base.name,w.z,w.p[0],w.p[1]);stage.initial_waters=Some(vec![w]);
   if let Some(c)=prove(&stage,cap,min,&mut stats){candidates.push(c);if candidates.len()>=2{break;}}
  }
  (cap,min)
 };
 println!("{}",serde_json::to_string_pretty(&json!({"mode":"initial-water","cap":cap,"min":min,"stats":stats,"candidates":candidates,"status":if candidates.is_empty(){"no-candidate"}else{"experimental-candidates"}})).unwrap());
}

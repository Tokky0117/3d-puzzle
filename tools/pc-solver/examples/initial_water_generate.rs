//! Fixed-water candidate search. Legacy insertion certificates are never reused.
use puzzle_pc::{ice::{IceStage,IceState,IceBlock,IceLayer,IceRestrictions,solve_ice,solve_ice_restricted,solve_ice_within,audit_ice_shortest_strict},InitialWater,Point,gamefactory_generation::SeededRng};
use serde_json::{json,Value};
use std::{env,fs,collections::BTreeMap};

type Stats=BTreeMap<String,usize>;
fn bump(stats:&mut Stats,k:&str){*stats.entry(k.into()).or_default()+=1;}
// Game-specific adoption policy: the restriction must rule out every
// equally short or shorter clear. A longer alternative is welcome.
#[derive(Debug,PartialEq,Eq)]
enum Advantage{Essential,Shortens,Optional,Unknown}
fn advantage(status:&str,restricted:usize,normal:usize)->Advantage{
 match status{
  "unsolvable"=>Advantage::Essential,
  "no_clear_within"=>Advantage::Shortens,
  "solved" if restricted>normal=>Advantage::Shortens,
  "solved"=>Advantage::Optional,
  _=>Advantage::Unknown
 }
}
fn water_advantage(proof:&puzzle_pc::Solution,normal:usize,stats:&mut Stats,label:&str)->bool{
 match advantage(proof.status,proof.path.len(),normal){
  Advantage::Essential|Advantage::Shortens=>true,
  Advantage::Optional=>{bump(stats,&format!("{label}_optional"));false},
  Advantage::Unknown=>{bump(stats,&format!("{label}_limit"));false}
 }
}
#[cfg(test)]
mod adoption_policy_tests{
 use super::*;
 #[test]fn only_proven_shortest_advantage_counts(){
  assert_eq!(advantage("unsolvable",0,5),Advantage::Essential);
  assert_eq!(advantage("solved",6,5),Advantage::Shortens);
  assert_eq!(advantage("solved",5,5),Advantage::Optional);
  assert_eq!(advantage("solved",4,5),Advantage::Optional);
  assert_eq!(advantage("limit",0,5),Advantage::Unknown);
  assert_eq!(advantage("no_clear_within",0,5),Advantage::Shortens);
  assert_eq!(advantage("invalid",0,5),Advantage::Unknown);
 }
}
// Preserve exact alternate lengths where available; if the unbounded
// counterfactual hits the state cap, attempt the sufficient optimality window.
fn compare_water(root:IceState,cap:usize,normal:usize,r:IceRestrictions)->puzzle_pc::Solution{
 let full=solve_ice_restricted(root.clone(),cap,r);
 if full.status!="limit"{return full;}
 solve_ice_within(root,cap,normal,r)
}
fn prove(stage:&IceStage,cap:usize,min:usize,stats:&mut Stats,strict:bool,require_break:bool,outer_requirement:Option<(usize,usize,usize)>)->Option<Value>{
 bump(stats,"attempted");
 let waters=stage.initial_waters.as_ref().unwrap();
 assert!(!stage.water_enabled&&!waters.is_empty());
 let Ok(root)=IceState::new(stage)else{bump(stats,"unstable_or_invalid");return None;};
 // Each counterfactual must start from a valid settled board. It must
 // be proved unsolvable, have a longer exact solution, or be exhaustively
 // excluded within the certified normal shortest depth. A cap is not proof.
 let mut dry=stage.clone();dry.initial_waters=Some(vec![]);
 let Ok(dry)=IceState::new(&dry)else{bump(stats,"dry_invalid");return None;};
 let sol=solve_ice(root.clone(),cap,true);
 if sol.status!="solved"{bump(stats,sol.status);return None;}
 if sol.path.len()<min{bump(stats,"short");return None;}
 // Coverage of one actual shortest witness; not a claim about all paths.
 let coverage=if let Some((core,cells,layers))=outer_requirement{
  let v=outer_usage(stage,&sol.path,core).unwrap();
  if v["outer_cells"].as_u64().unwrap()<(cells as u64)||v["outer_layers"].as_u64().unwrap()<(layers as u64){
   bump(stats,"outer_coverage_short");return None;
  }
  Some(v)
 }else{None};
 let dry=compare_water(dry,cap,sol.path.len(),IceRestrictions::default());
 if !water_advantage(&dry,sol.path.len(),stats,"dry"){return None;}
 let mut s=root.clone();let mut rises=0;let mut falls=0;let mut breaks=0;
 for &a in &sol.path{s=s.apply_traced(a,true,|_,k|match k{"rise"=>rises+=1,"fall"=>falls+=1,"ice-break"=>breaks+=1,_=>{}}).unwrap();}
 assert!(s.is_clear());
 if rises==0{bump(stats,"no_witness_rise");return None;}
 let no_rise=compare_water(root.clone(),cap,sol.path.len(),IceRestrictions{forbid_rise:true,..Default::default()});
 if !water_advantage(&no_rise,sol.path.len(),stats,"rise"){return None;}
 let mut individual=Vec::new();
 for i in 0..waters.len(){
  let result=if waters.len()==1{serde_json::to_value(&dry).unwrap()}else{
   let mut reduced=stage.clone();reduced.initial_waters.as_mut().unwrap().remove(i);
   let Ok(root)=IceState::new(&reduced)else{bump(stats,"individual_invalid");return None;};
   let proof=compare_water(root,cap,sol.path.len(),IceRestrictions::default());
   if !water_advantage(&proof,sol.path.len(),stats,"individual"){return None;}
   serde_json::to_value(proof).unwrap()
  };
  individual.push(json!({"index":i,"removed":waters[i],"result":result}));
 }
 let without_break=if require_break{
  if breaks==0{bump(stats,"no_witness_break");return None;}
  let result=solve_ice_restricted(root.clone(),cap,IceRestrictions{forbid_break:true,..Default::default()});
  if result.status!="unsolvable"{bump(stats,if result.status=="limit"{"break_limit"}else{"break_optional"});return None;}
  Some(result)
 }else{None};
 let audit=if strict{
  let result=audit_ice_shortest_strict(root,sol.path.len(),60000);
  if result.status!="pass"{bump(stats,match result.status{"limit"=>"audit_limit","counterexample"=>"audit_counterexample",_=>"audit_unverified"});return None;}
  Some(result)
 }else{None};
 if dry.status=="solved"{bump(stats,"accepted_dry_longer");}
 if no_rise.status=="solved"{bump(stats,"accepted_no_rise_longer");}
 if individual.iter().any(|v|v["result"]["status"]=="solved"){bump(stats,"accepted_individual_longer");}
 if dry.status=="no_clear_within"||no_rise.status=="no_clear_within"||individual.iter().any(|v|v["result"]["status"]=="no_clear_within"){bump(stats,"accepted_window_proof");}
 bump(stats,"accepted");
 Some(json!({"stage":stage,"shortest":sol.path.len(),"witness":sol.path,"normal":sol,
 "water_proof_window":sol.path.len(),"outer_usage":coverage,"without_initial_water":dry,"without_each_water":individual,"without_rise":no_rise,"without_break":without_break,"rises":rises,"falls":falls,"breaks":breaks,"strict_hole_audit":if strict{"pass"}else{"not-run"},"audit":audit}))
}
fn empty(layer:&IceLayer,p:Point)->bool{!layer.blocks.iter().any(|b|b.cells.contains(&p))}
fn positions(base:&IceStage)->Vec<InitialWater>{
 let mut out=Vec::new();
 for y in (0..base.n).rev(){for x in 0..base.n{for z in 0..base.layers.len(){
  let p=[x,y];if empty(&base.layers[z],p){out.push(InitialWater{z,p});}
 }}}
 out
}
fn fresh(n:usize,depth:usize,seed:u64,count:usize,single_hole:bool)->Option<IceStage>{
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
  while holes.len()<if single_hole||z+1==depth{1}else{2}{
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
fn outer_usage(stage:&IceStage,witness:&[puzzle_pc::Action],core:usize)->Option<Value>{
 let off=(stage.n-core)/2;let n=stage.n;let mut turns=vec![0i8;stage.layers.len()];
 let mut used=std::collections::BTreeSet::new();let mut outer=std::collections::BTreeSet::new();
 let mut s=IceState::new(stage).ok()?;
 let mut mark=|st:&IceState,turns:&[i8]|{
  let snap=st.snapshot();let z=snap["ball"]["z"].as_u64().unwrap() as usize;
  let p=snap["ball"]["p"].as_array().unwrap();
  let (mut x,mut y)=(p[0].as_u64().unwrap() as usize,p[1].as_u64().unwrap() as usize);
  for _ in 0..turns[z]{(x,y)=(y,n-1-x);}
  used.insert((z,x,y));
  if x<off||y<off||x>=off+core||y>=off+core{outer.insert((z,x,y));}
 };
 mark(&s,&turns);
 for &a in witness{
  if let puzzle_pc::Action::Rotate{z,d}=a{turns[z]=(turns[z]+d).rem_euclid(4);}
  s=s.apply_traced(a,true,|t,_|mark(t,&turns))?;
 }
 if !s.is_clear(){return None;}
 Some(json!({"core":core,"offset":off,"visited_cells":used.len(),"outer_cells":outer.len(),"outer_layers":outer.iter().map(|&(z,_,_)|z).collect::<std::collections::BTreeSet<_>>().len(),"outer_positions":outer}))
}
fn expand(base:&IceStage,seed:u64,open:usize,preserve_upper:bool)->Option<IceStage>{
 let mut rng=SeededRng::new(seed);
 let n=base.n+2;let mut st=base.clone();st.n=n;
 st.name=format!("{}-expand-{n}-{seed}",base.name);
 st.start=[base.start[0]+1,base.start[1]+1];
 for w in st.initial_waters.as_mut().unwrap(){w.p=[w.p[0]+1,w.p[1]+1];}
 let mut ring=Vec::new();
 for y in 0..n{for x in 0..n{if x==0||y==0||x==n-1||y==n-1{ring.push([x,y]);}}}
 for (z,l) in st.layers.iter_mut().enumerate(){
  for p in &mut l.holes{*p=[p[0]+1,p[1]+1];}
  for b in &mut l.blocks{for p in &mut b.cells{*p=[p[0]+1,p[1]+1];}}
  let mut closed=ring.clone();
  // In the preservation experiment, upper floors retain their original
  // wall boundary exactly. Only the goal floor is enlarged locally.
  if preserve_upper&&z+1<base.layers.len(){
   l.blocks.extend(closed.into_iter().map(|p|IceBlock{fixed:true,ice:false,cells:vec![p]}));
   continue;
  }
  // Open a contiguous border segment where it touches the central core.
  let mut choices:Vec<_>=closed.iter().copied().filter(|p|(p[0]==0||p[0]==n-1)^(p[1]==0||p[1]==n-1)).collect();
  if choices.is_empty(){return None;}
  let first=choices.swap_remove(rng.index(choices.len()));
  let mut opened=vec![first];
  while opened.len()<open{
   let options:Vec<_>=closed.iter().copied().filter(|p|!opened.contains(p)&&opened.iter().any(|q|p[0].abs_diff(q[0])+p[1].abs_diff(q[1])==1)).collect();
   if options.is_empty(){break;}
   opened.push(options[rng.index(options.len())]);
  }
  closed.retain(|p|!opened.contains(p));
  // Ring obstacles are singleton fixed blocks, not movable padding.
  l.blocks.extend(closed.into_iter().map(|p|IceBlock{fixed:true,ice:false,cells:vec![p]}));
  if z+1==base.layers.len(){
   // New goal on opened border forces actual use of the enlargement.
   l.holes=vec![opened[rng.index(opened.len())]];
  }
 }
 Some(st)
}
fn main(){
 let args:Vec<String>=env::args().collect();
 let mut stats=Stats::new();let mut candidates=Vec::new();
 let strict=matches!(args[1].as_str(),"strict-fresh"|"repair"|"compound"|"expand"|"expand-covered"|"expand-preserve");
 let expanding=matches!(args[1].as_str(),"expand"|"expand-covered"|"expand-preserve");
 let require_break=args[1]=="compound"||(expanding&&args[2]=="ice");
 let (cap,min)=if args[1]=="fresh"||args[1]=="strict-fresh"{
  let n:usize=args[2].parse().unwrap();let depth:usize=args[3].parse().unwrap();let seed:u64=args[4].parse().unwrap();let attempts:usize=args[5].parse().unwrap();
  let cap:usize=args[6].parse().unwrap();let min:usize=args[7].parse().unwrap();let count:usize=args[8].parse().unwrap();
  assert!((2..=5).contains(&n)&&(2..=3).contains(&depth)&&(1..=2).contains(&count)&&attempts<=2048&&cap<=30000);
  for i in 0..attempts{
   let Some(stage)=fresh(n,depth,seed.wrapping_add(i as u64),count,strict)else{bump(&mut stats,"no_positions");continue;};
   if let Some(c)=prove(&stage,cap,min,&mut stats,strict,require_break,None){candidates.push(c);if candidates.len()>=2{break;}}
  }
  (cap,min)
 }else if expanding{
  let seed:u64=args[3].parse().unwrap();let attempts:usize=args[4].parse().unwrap();
  let cap:usize=args[5].parse().unwrap();let min:usize=args[6].parse().unwrap();let open:usize=args[7].parse().unwrap();
  assert!(matches!(args[2].as_str(),"water"|"ice")&&attempts<=128&&cap<=30000&&(1..=5).contains(&open));
  let mut tried=0;
  let mut bases=Vec::new();
  for path in &args[8..]{
   let input:Value=serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap();
   for source in input["candidates"].as_array().unwrap(){
    if source["strict_hole_audit"]!="pass"{continue;}
    let base:IceStage=serde_json::from_value(source["stage"].clone()).unwrap();
    let ice=base.layers.iter().flat_map(|l|&l.blocks).any(|b|b.ice);
    if ice==require_break&&base.n<=10&&base.initial_waters.as_ref().is_some_and(|w|!w.is_empty()){bases.push(base);}
   }
  }
  assert!(!bases.is_empty());
  for i in 0..attempts{
   let base=&bases[i%bases.len()];tried+=1;
   let Some(stage)=expand(base,seed.wrapping_add(i as u64),open,args[1]=="expand-preserve")else{bump(&mut stats,"no_positions");continue;};
   let requirement=if args[1]=="expand-covered"{(base.n,3,2)}else{(base.n,1,1)};
   if let Some(mut c)=prove(&stage,cap,min,&mut stats,strict,require_break,Some(requirement)){
    c["outer_requirement"]=json!({"cells":requirement.1,"layers":requirement.2});
    c["parent"]=json!(base.name);candidates.push(c);
    if candidates.len()>=2{break;}
   }
  }
  assert!(tried<=attempts);
  (cap,min)
 }else if args[1]=="repair"||args[1]=="compound"{
  // Re-prove every modification. Never inherit the source certificate.
  let attempts:usize=args[2].parse().unwrap();let cap:usize=args[3].parse().unwrap();let min:usize=args[4].parse().unwrap();
  assert!(attempts<=512&&cap<=30000);
  let mut tried=0;
  'files:for path in &args[5..]{
   let input:Value=serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap();
   for source in input["candidates"].as_array().unwrap(){
    let base:IceStage=serde_json::from_value(source["stage"].clone()).unwrap();
    let mut variants=Vec::new();
    if require_break{
     if source["strict_hole_audit"]!="pass"{continue;}
     for (z,l) in base.layers.iter().enumerate(){
      for (i,b) in l.blocks.iter().enumerate(){
       if b.cells.len()!=1||b.ice{continue;}
       let mut st=base.clone();st.layers[z].blocks[i].ice=true;st.layers[z].blocks[i].fixed=false;
       st.name=format!("{}-ice-replace-{z}-{i}",base.name);variants.push(st);
      }
     }
     // Also add ice to originally vacant cells, excluding initial objects.
     for w in positions(&base){
      if (w.z==0&&w.p==base.start)||base.initial_waters.as_ref().unwrap().iter().any(|q|q.z==w.z&&q.p==w.p){continue;}
      let mut st=base.clone();st.layers[w.z].blocks.push(IceBlock{fixed:false,cells:vec![w.p],ice:true});
      st.name=format!("{}-ice-add-{}-{}-{}",base.name,w.z,w.p[0],w.p[1]);variants.push(st);
     }
    }else{
     // Enumerate all non-empty subsets of original holes on every floor.
     // Last floor has only one hole. Small source boards have <=2 per floor.
     let mut stages=vec![base.clone()];
     for z in 0..base.layers.len(){
      let holes=&base.layers[z].holes;
      assert!(holes.len()<=4);
      let mut next=Vec::new();
      for st in stages{
       for mask in 1..(1usize<<holes.len()){
        let mut t=st.clone();
        t.layers[z].holes=holes.iter().enumerate().filter(|(i,_)|mask&(1<<i)!=0).map(|(_,p)|*p).collect();
        t.name=format!("{}-h{z}-{mask}",st.name);next.push(t);
       }
      }
      stages=next;
     }
     variants=stages.into_iter().filter(|s|s.layers.iter().zip(&base.layers).any(|(a,b)|a.holes.len()<b.holes.len())).collect();
    }
    for stage in variants{
     if tried>=attempts{break 'files;}
     tried+=1;
     if let Some(c)=prove(&stage,cap,min,&mut stats,strict,require_break,None){candidates.push(c);if candidates.len()>=4{break 'files;}}
    }
   }
  }
  (cap,min)
 }else{
  let input:Value=serde_json::from_str(&fs::read_to_string(&args[1]).unwrap()).unwrap();
  let mut base:IceStage=serde_json::from_value(input["stage"].clone()).unwrap();
  let attempts:usize=args[2].parse().unwrap();let cap:usize=args[3].parse().unwrap();let min:usize=args[4].parse().unwrap();
  base.water_enabled=false;base.initial_waters=Some(vec![]);
  for w in positions(&base).into_iter().take(attempts){
   let mut stage=base.clone();stage.name=format!("{}-initial-water-{}-{}-{}",base.name,w.z,w.p[0],w.p[1]);stage.initial_waters=Some(vec![w]);
   if let Some(c)=prove(&stage,cap,min,&mut stats,strict,require_break,None){candidates.push(c);if candidates.len()>=2{break;}}
  }
  (cap,min)
 };
 println!("{}",serde_json::to_string_pretty(&json!({"mode":"initial-water","water_policy":"optimal-only","strict":strict,"require_break":require_break,"audit_cap":60000,"cap":cap,"min":min,"stats":stats,"candidates":candidates,"status":if candidates.is_empty(){"no-candidate"}else{"experimental-candidates"}})).unwrap());
}

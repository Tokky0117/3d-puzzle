use puzzle_pc::{dense_candidate,solve,solve_astar,State,Stage,Action};
use serde_json::Value;
#[test]
fn astar_exact_on_reference_cases(){
 let data:Value=serde_json::from_str(include_str!("../fixtures.json")).unwrap();
 for c in data["cases"].as_array().unwrap(){
   let stage:Stage=serde_json::from_value(c["stage"].clone()).unwrap();
   let root=State::new(&stage).unwrap();
   if let Some(expected)=c["shortest"].as_u64(){
     let q=solve_astar(root.clone(),100_000);
     assert_eq!(q.status,"solved","{}",c["name"]);
     assert_eq!(q.path.len(),expected as usize);
     let mut s=root;for a in q.path{s=s.apply(a).unwrap();}
     assert_eq!(s.snapshot()["clear"],true);
   }
 }
}
#[test]
fn astar_agrees_with_bfs(){
 for (n,p,count) in [(3,65,60),(4,75,20),(5,80,8)]{
  for seed in 42..42+count{
   let stage=dense_candidate(n,p,seed).unwrap();
   let root=State::new(&stage).unwrap();
   let a=solve(root.clone(),50000);let b=solve_astar(root.clone(),50000);
   if a.status!="limit"&&b.status!="limit"{
     assert_eq!(a.status,b.status,"{n} {seed}");
     assert_eq!(a.path.len(),b.path.len(),"{n} {seed}");
   }
   if b.status=="solved"{let mut s=root;for action in b.path{s=s.apply(action).unwrap();}assert_eq!(s.snapshot()["clear"],true);}
  }
 }
}
#[test]
fn constructed_multilayer_witness(){
 let data:Value=serde_json::from_str(include_str!("../dense-2layer-witness.json")).unwrap();
 let stage:Stage=serde_json::from_value(data["stage"].clone()).unwrap();
 let path:Vec<Action>=serde_json::from_value(data["witness"].clone()).unwrap();
 let mut s=State::new(&stage).unwrap();
 for a in path{s=s.apply(a).expect("JS witness invalid in Rust");}
 assert_eq!(s.snapshot()["clear"],true);
 let a=solve_astar(State::new(&stage).unwrap(),1);
 assert_eq!(a.status,"limit");
}
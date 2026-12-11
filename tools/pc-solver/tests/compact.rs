use puzzle_pc::{dense_candidate,solve,solve_baseline,State};
use serde_json::{Value,json};
#[test]
fn compact_matches_baseline(){
 let data:Value=serde_json::from_str(include_str!("../fixtures.json")).unwrap();
 for c in data["cases"].as_array().unwrap(){
   let stage=serde_json::from_value(c["stage"].clone()).unwrap();
   let root=State::new(&stage).unwrap();
   for cap in [1,50,5000]{
     let a=solve_baseline(root.clone(),cap);let b=solve(root.clone(),cap);
     assert_eq!(json!(a),json!(b),"fixture {} cap {}",c["name"],cap);
   }
 }
 for (n,p) in [(5,80),(6,80),(8,90)]{for seed in 42..46{
   let root=State::new(&dense_candidate(n,p,seed).unwrap()).unwrap();
   let a=solve_baseline(root.clone(),10000);let b=solve(root,10000);
   assert_eq!(json!(a),json!(b),"dense {n} {p} {seed}");
 }}
}
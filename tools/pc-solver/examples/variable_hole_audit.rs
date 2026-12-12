use puzzle_pc::ice::{IceStage,IceState,audit_ice_shortest_strict,solve_ice};
use serde_json::{json,Value};
use std::{env,fs};
fn main(){
 let args:Vec<_>=env::args().collect();
 let cap:usize=args[1].parse().unwrap();
 assert!((1..=100000).contains(&cap));
 let mut rows=Vec::new();
 for path in &args[2..]{
  let input:Value=serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap();
  for c in input["candidates"].as_array().unwrap(){
   let stage:IceStage=serde_json::from_value(c["stage"].clone()).unwrap();
   let shortest=c["shortest"].as_u64().unwrap() as usize;
   let root=IceState::new(&stage).unwrap();
   let sol=solve_ice(root.clone(),cap,true);
   if sol.status!="solved"||sol.path.len()!=shortest{
    rows.push(json!({"stage":stage,"shortest":shortest,"source":path,"status":"unverified-shortest","normal":sol}));
    continue;
   }
   let audit=audit_ice_shortest_strict(root,shortest,cap);
   rows.push(json!({"stage":stage,"shortest":shortest,"source":path,"status":audit.status,"normal":sol,"audit":audit}));
  }
 }
 println!("{}",serde_json::to_string_pretty(&json!({"mode":"variable-hole-audit","cap":cap,"rows":rows})).unwrap());
}

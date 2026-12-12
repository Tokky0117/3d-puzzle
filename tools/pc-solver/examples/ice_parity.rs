use puzzle_pc::{Action,ice::{IceStage,IceState,solve_ice}};
use serde::Deserialize;
use serde_json::{json,Value};
#[derive(Deserialize)]
struct Input{cases:Vec<Case>}
#[derive(Deserialize)]
#[serde(rename_all="camelCase")]
struct Case{stage:IceStage,path:Vec<Action>,check_solve:bool}
fn main(){
 let path=std::env::args().nth(1).expect("ice_parity INPUT.json");
 let input:Input=serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
 let mut cases=Vec::<Value>::new();
 for c in input.cases{
  let root=IceState::new(&c.stage).unwrap();
  let mut s=root.clone();let initial=s.snapshot();let mut steps=Vec::new();
  for a in c.path{
   let mut frames=Vec::new();
   s=s.apply_traced(a,true,|state,kind|frames.push(json!({"kind":kind,"state":state.snapshot()}))).unwrap_or_else(||panic!("illegal {}",c.stage.name));
   steps.push(json!({"action":a,"frames":frames}));
  }
  let solved=if c.check_solve{Some(solve_ice(root.clone(),20000,true))}else{None};
  let no_break=if c.check_solve{Some(solve_ice(root,20000,false))}else{None};
  cases.push(json!({"stage":c.stage,"initial":initial,"steps":steps,"solution":solved,"no_break":no_break}));
 }
 println!("{}",json!({"cases":cases}));
}

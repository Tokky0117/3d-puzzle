use puzzle_pc::{State,Stage,Solution,solve,solve_astar};
use serde_json::{json,Value};
use std::time::Instant;

fn main(){
    let data:Value=serde_json::from_str(include_str!("../fixtures.json")).unwrap();
    let mut stages:Vec<Stage>=data["cases"].as_array().unwrap().iter()
        .filter(|c|c["shortest"].is_number()&&c["stage"]["waterEnabled"]==true)
        .map(|c|serde_json::from_value(c["stage"].clone()).unwrap()).collect();
    // Dense wet search stress: not a claim that water is required.
    let mut dense:Stage=serde_json::from_str(include_str!("../dense-5x5.json")).unwrap();
    dense.name="dense-5x5 wet enabled".into();dense.water_enabled=true;stages.push(dense);
    let mut multi:Stage=serde_json::from_str(include_str!("../dense-2layer.json")).unwrap();
    multi.name="dense-6x6 two layers wet enabled".into();multi.water_enabled=true;stages.push(multi);
    let cap=100_000;
    for stage in stages{
        let root=State::new(&stage).unwrap();
        let mut rows=Vec::new();
        for (mode,solver) in [("bfs",solve as fn(State,usize)->Solution),("astar",solve_astar as fn(State,usize)->Solution)]{
            let start=Instant::now();
            let sol=solver(root.clone(),cap);
            let elapsed_us=start.elapsed().as_micros();
            if sol.status=="solved"{
                let mut s=root.clone();for &a in &sol.path{s=s.apply(a).unwrap();}
                assert_eq!(s.snapshot()["clear"],true);
            }
            rows.push(json!({"mode":mode,"status":sol.status,"shortest":if sol.status=="solved"{Some(sol.path.len())}else{None},"visited":sol.visited,"expanded":sol.expanded,"elapsed_us":elapsed_us}));
        }
        if rows[0]["status"]!="limit"&&rows[1]["status"]!="limit"{
            assert_eq!(rows[0]["status"],rows[1]["status"]);
            assert_eq!(rows[0]["shortest"],rows[1]["shortest"]);
        }
        println!("{}",json!({"stage":stage.name,"cap":cap,"rows":rows}));
    }
}

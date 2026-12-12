use puzzle_pc::{solve_without_rise_within,solve_without_rise,State,Stage,Action};
use serde_json::{json,Value};
use std::{env,fs,time::Instant};

fn main()->Result<(),Box<dyn std::error::Error>>{
    let a:Vec<_>=env::args().collect();
    if a.len()!=5{return Err("rise_retry REPORT.json SEED BOUNDED_CAP FULL_CAP (0 skips full)".into());}
    let report:Value=serde_json::from_str(&fs::read_to_string(&a[1])?)?;
    let seed:u64=a[2].parse()?;
    let cap:usize=a[3].parse()?;
    let full_cap:usize=a[4].parse()?;
    let candidate=report["pending"].as_array().ok_or("missing pending")?.iter()
        .find(|x|x["seed"].as_u64()==Some(seed)).ok_or("unknown seed")?;
    let stage:Stage=serde_json::from_value(candidate["stage"].clone())?;
    let root=State::new(&stage)?;
    let shortest=candidate["shortest"].as_u64().ok_or("missing shortest")? as usize;
    let witness:Vec<Action>=serde_json::from_value(candidate["witness"].clone())?;
    let mut state=root.clone();
    for &action in &witness{state=state.apply(action).ok_or("invalid stored witness")?;}
    if state.snapshot()["clear"]!=true||witness.len()!=shortest{return Err("invalid stored certificate".into());}
    let t=Instant::now();
    let bounded=solve_without_rise_within(root.clone(),cap,shortest);
    let bounded_ms=t.elapsed().as_millis();
    if bounded.status=="solved"&&bounded.path.len()<shortest{return Err("stored shortest contradicted".into());}
    let t=Instant::now();
    let full=if full_cap>0&&bounded.status!="solved"{Some(solve_without_rise(root.clone(),full_cap))}else{None};
    let full_ms=t.elapsed().as_millis();
    for sol in std::iter::once(&bounded).chain(full.iter()){
        if sol.status!="solved"{continue;}
        let mut state=root.clone();let mut rises=0;
        for &action in &sol.path{
            state=state.apply_traced(action,|_,kind|{if kind=="rise"{rises+=1;}}).ok_or("illegal restricted witness")?;
        }
        if state.snapshot()["clear"]!=true||rises!=0||sol.path.len()<shortest{return Err("invalid restricted witness".into());}
    }
    let necessity=match full.as_ref().map(|s|s.status){
        Some("unsolvable")=>"all_solutions",
        Some("solved")=>if full.as_ref().unwrap().path.len()>shortest{"all_shortest"}else{"not_required_for_shortest"},
        _=>match bounded.status{"no_solution_within"=>"all_shortest","solved"=>"not_required_for_shortest",_=>"unknown"},
    };
    println!("{}",serde_json::to_string_pretty(&json!({"seed":seed,"stage":stage,
        "shortest":shortest,"witness":witness,"bounded":bounded,"bounded_ms":bounded_ms,
        "full":full,"full_ms":full_ms,"rise_necessity":necessity,
        "status":if necessity=="all_solutions"{"candidate"}else{"pending"},
        "water_necessity":candidate["water_necessity"],"strict_audit":candidate["strict_audit"],
        "normal":candidate["normal"],"without_water":candidate["without_water"],
        "outer_ball_layers":candidate["outer_ball_layers"],
        "water_inserts":candidate["water_inserts"],"rises":candidate["rises"],
        "without_rise":full.as_ref().map(|r|json!({"status":r.status,"shortest":if r.status=="solved"{Some(r.path.len())}else{None},"visited":r.visited,"expanded":r.expanded})).unwrap_or_else(||candidate["without_rise"].clone())}))?);
    Ok(())
}

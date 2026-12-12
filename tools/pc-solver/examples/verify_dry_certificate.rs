use puzzle_pc::{Action,Stage,State,Point,solve_astar_with_witness};
use serde_json::{json,Value};
use std::{env,fs,time::Instant};
fn main()->Result<(),Box<dyn std::error::Error>>{
    let a:Vec<_>=env::args().collect();
    if a.len()!=3{return Err("verify_dry_certificate SOURCE.json CAP".into());}
    let src:Value=serde_json::from_str(&fs::read_to_string(&a[1])?)?;
    let stage:Stage=serde_json::from_value(src["stage"].clone())?;
    let witness:Vec<Action>=serde_json::from_value(src["witness"].clone())?;
    let cap:usize=a[2].parse()?;
    let reports=src["layers"].as_array().ok_or("missing reports")?;
    if stage.water_enabled||reports.len()!=stage.layers.len()||cap==0{return Err("invalid certificate".into());}
    let mut i=0;let mut rows=Vec::new();let mut all_exact=true;
    for (z,r) in reports.iter().enumerate(){
        let entrance:Point=serde_json::from_value(r["entrance"].clone())?;
        let len=r["local_shortest"].as_u64().ok_or("missing shortest")? as usize;
        let path=witness.get(i..i+len).ok_or("missing path")?.iter().map(|a|match *a{
            Action::Move{z:az,i,d} if az==z=>Ok(Action::Move{z:0,i,d}),
            Action::Rotate{z:az,d} if az==z=>Ok(Action::Rotate{z:0,d}),
            _=>Err("invalid local action"),
        }).collect::<Result<Vec<_>,_>>()?;
        i+=len;
        let local=Stage{name:format!("{}-local-{z}",stage.name),n:stage.n,start:entrance,layers:vec![stage.layers[z].clone()],water_enabled:false};
        let root=State::new(&local)?;
        let mut state=root.clone();for &a in &path{state=state.apply(a).ok_or("illegal local witness")?;}
        if state.snapshot()["clear"]!=true||state.snapshot()["ball"]["p"]!=r["exit"]{return Err("local replay mismatch".into());}
        let t=Instant::now();
        let exact=solve_astar_with_witness(root,cap,&path);
        if exact.status=="solved"&&exact.path.len()!=len{return Err("local optimum mismatch".into());}
        all_exact&=exact.status=="solved";
        rows.push(json!({"z":z,"certified_shortest":len,"astar_status":exact.status,
            "astar_shortest":if exact.status=="solved"{Some(exact.path.len())}else{None},
            "visited":exact.visited,"elapsed_ms":t.elapsed().as_millis()}));
    }
    if i!=witness.len()||src["shortest"].as_u64()!=Some(i as u64){return Err("certificate length mismatch".into());}
    println!("{}",serde_json::to_string_pretty(&json!({"name":stage.name,"status":if all_exact{"verified"}else{"incomplete"},
        "shortest":i,"rows":rows}))?);
    Ok(())
}

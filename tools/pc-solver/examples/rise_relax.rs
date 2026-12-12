use puzzle_pc::{relaxed_no_rise,solve_without_rise_within,Stage,State,Action};
use serde_json::{json,Value};
use std::{env,fs,time::Instant};

fn main()->Result<(),Box<dyn std::error::Error>>{
    let a:Vec<_>=env::args().collect();
    if a.len()!=3{return Err("rise_relax REPORT.json CAP".into());}
    let src:Value=serde_json::from_str(&fs::read_to_string(&a[1])?)?;
    let cap:usize=a[2].parse()?;
    let candidates=src["pending"].as_array().ok_or("missing pending")?;
    let mut rows=Vec::new();
    for c in candidates{
        let stage:Stage=serde_json::from_value(c["stage"].clone())?;
        let witness:Vec<Action>=serde_json::from_value(c["witness"].clone())?;
        let mut s=State::new(&stage)?;let mut rises=0;
        for &a in &witness{s=s.apply_traced(a,|_,k|{if k=="rise"{rises+=1;}}).ok_or("illegal source witness")?;}
        if s.snapshot()["clear"]!=true||rises==0||c["shortest"].as_u64()!=Some(witness.len() as u64){return Err("invalid source witness".into());}
        let now=Instant::now();let proof=relaxed_no_rise(&stage,cap)?;
        let mut out=c.clone();
        out["relaxation"]=proof.clone();out["relaxation_ms"]=json!(now.elapsed().as_millis());
        if proof["status"]=="unsolvable"{
            out["rise_necessity"]=json!("all_solutions");
            out["without_rise"]=json!({"status":"unsolvable","shortest":null,"proof":"relaxed-no-rise-v1"});
            if out["water_necessity"]=="all_solutions"&&out["strict_audit"]["status"]=="pass"{out["status"]=json!("candidate");}
        }else{
            let bounded=solve_without_rise_within(State::new(&stage)?,cap,witness.len());
            out["bounded"]=json!(bounded);
            out["rise_necessity"]=json!(match bounded.status{
                "no_solution_within"=>"all_shortest","solved"=>"not_required_for_shortest",_=>"unknown"
            });
            out["status"]=json!("pending");
        }
        eprintln!("{}",json!({"seed":out["seed"],"status":out["status"],"relaxation":proof,"elapsed_ms":out["relaxation_ms"]}));
        rows.push(out);
    }
    println!("{}",serde_json::to_string_pretty(&json!({"cap_per_layer":cap,"reports":rows}))?);
    Ok(())
}

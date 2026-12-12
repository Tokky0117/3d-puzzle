use puzzle_pc::{dense_candidate,dry_goal_scan,solve_astar_with_witness,State,Stage,Action};
use serde_json::{json,Value};
use std::time::Instant;

fn main()->Result<(),Box<dyn std::error::Error>>{
    let a:Vec<_>=std::env::args().collect();
    if a.len()!=7{return Err("dry_goal_generate N PERCENT FIXED_PERCENT SEED ATTEMPTS CAP".into());}
    let n:usize=a[1].parse()?;
    let pct:usize=a[2].parse()?;
    let fixed:usize=a[3].parse()?;
    let seed:u64=a[4].parse()?;
    let attempts:usize=a[5].parse()?;
    let cap:usize=a[6].parse()?;
    if fixed>100||attempts==0||cap==0{return Err("invalid scan arguments".into());}
    let mut rows=Vec::new();let mut best:Option<Value>=None;
    let mut rank=(0,0);let start=Instant::now();
    for i in 0..attempts{
        let s=seed.wrapping_add(i as u64);
        let mut stage=dense_candidate(n,pct,s)?;
        let blocks=&mut stage.layers[0].blocks;
        let mut order:Vec<usize>=(0..blocks.len()).collect();
        let mut rng=s^0x9e3779b97f4a7c15;
        for j in (1..order.len()).rev(){
            rng=rng.wrapping_mul(6364136223846793005).wrapping_add(1);
            order.swap(j,((rng>>32)as usize)%(j+1));
        }
        let fixed_count=blocks.len()*fixed/100;
        for &j in &order[..fixed_count]{blocks[j].fixed=true;}
        let t=Instant::now();
        let mut scan=dry_goal_scan(&stage,cap)?;
        scan["seed"]=json!(s);scan["elapsed_ms"]=json!(t.elapsed().as_millis());
        scan["fixed_pieces"]=json!(fixed_count);
        if let Some(b)=scan.get_mut("best").filter(|b|!b.is_null()){
            b["seed"]=json!(s);
            let score=(b["shortest"].as_u64().unwrap(),b["block_moves"].as_u64().unwrap());
            if score>rank{rank=score;best=Some(b.clone());}
        }
        eprintln!("{}",json!({"seed":s,"status":scan["status"],"visited":scan["visited"],
            "reachable_goals":scan["reachable_goals"],"best_shortest":scan["best"]["shortest"],"elapsed_ms":scan["elapsed_ms"]}));
        rows.push(scan);
    }
    let mut astar_check=Value::Null;
    if let Some(b)=&best{
        let stage:Stage=serde_json::from_value(b["stage"].clone())?;
        let path:Vec<Action>=serde_json::from_value(b["path"].clone())?;
        let r=solve_astar_with_witness(State::new(&stage)?,cap,&path);
        if r.status=="solved"&&r.path.len()!=path.len(){return Err("independent A-star optimum mismatch".into());}
        astar_check=json!({"status":r.status,"shortest":if r.status=="solved"{Some(r.path.len())}else{None},"visited":r.visited});
    }
    println!("{}",serde_json::to_string_pretty(&json!({"cap":cap,"fixed_percent":fixed,"astar_check":astar_check,
        "elapsed_ms":start.elapsed().as_millis(),"groups":[{"n":n,"target_percent":pct,"rows":rows,"best":best}]}))?);
    Ok(())
}

use puzzle_pc::{dense_candidate_at,dry_goal_scan,solve_astar_with_witness,Action,Stage,State,Point,Layer};
use serde_json::{json,Value};
use std::{env,fs,time::Instant};

fn unique_entry(n:usize,upper:&Layer,lower:&Layer,entry:Point)->bool{
    let mut available=Vec::new();
    for &h in &upper.holes{
        let mut p=h;
        for _ in 0..4{
            if !lower.blocks.iter().any(|b|b.cells.contains(&p))&&!available.contains(&p){available.push(p);}
            p=[n-1-p[1],p[0]];
        }
    }
    available==vec![entry]
}
fn local_exit(stage:&Stage,path:&[Action])->Result<Point,String>{
    let mut s=State::new(stage)?;
    for &a in path{s=s.apply(a).ok_or("invalid local witness")?;}
    let snap=s.snapshot();
    if snap["clear"]!=true{return Err("local witness failed".into());}
    serde_json::from_value(snap["ball"]["p"].clone()).map_err(|e|e.to_string())
}
fn append_path(out:&mut Vec<Action>,path:&[Action],z:usize)->Result<(),String>{
    for &a in path{out.push(match a{
        Action::Move{i,d,..}=>Action::Move{z,i,d},
        Action::Rotate{d,..}=>Action::Rotate{z,d},
        _=>return Err("wet action in dry certificate".into()),
    });}Ok(())
}
fn report(stage:&Stage,path:&[Action],z:usize,seed:u64,exit:Point,visited:usize)->Value{
    json!({"z":z,"seed":seed,"entrance":stage.start,"exit":exit,
        "local_shortest":path.len(),"block_moves":path.iter().filter(|a|matches!(a,Action::Move{..})).count(),
        "occupied_cells":stage.layers[0].blocks.iter().map(|b|b.cells.len()).sum::<usize>(),
        "fixed_pieces":stage.layers[0].blocks.iter().filter(|b|b.fixed).count(),"visited":visited})
}
fn main()->Result<(),Box<dyn std::error::Error>>{
    let a:Vec<_>=env::args().collect();
    if a.len()!=9{return Err("dry_goal_extend SOURCE.json DEPTH PERCENT FIXED SEED ATTEMPTS CAP MIN".into());}
    let src:Value=serde_json::from_str(&fs::read_to_string(&a[1])?)?;
    let mut stage:Stage=serde_json::from_value(src["stage"].clone())?;
    let source_path:Vec<Action>=serde_json::from_value(src["path"].clone())?;
    let depth:usize=a[2].parse()?;let pct:usize=a[3].parse()?;let fixed:usize=a[4].parse()?;
    let seed:u64=a[5].parse()?;let attempts:usize=a[6].parse()?;let cap:usize=a[7].parse()?;let min:usize=a[8].parse()?;
    if stage.water_enabled||stage.layers.len()!=1||!(2..=3).contains(&depth)||fixed>100||attempts==0||cap==0||min==0{return Err("invalid arguments".into());}
    let now=Instant::now();
    let source_exact=solve_astar_with_witness(State::new(&stage)?,cap,&source_path);
    if source_exact.status!="solved"||source_exact.path.len()!=source_path.len()||src["shortest"].as_u64()!=Some(source_path.len() as u64){
        return Err("source shortest not independently confirmed".into());
    }
    let n=stage.n;
    let mut arrival=local_exit(&stage,&source_path)?;
    let mut reports=vec![report(&stage,&source_path,0,src["seed"].as_u64().unwrap_or(0),arrival,source_exact.visited)];
    let mut witness=source_path;
    let mut diagnostics=Vec::new();
    let mut cursor=seed;
    for z in 1..depth{
        let mut selected=None;
        for _ in 0..attempts{
            let s=cursor;cursor=cursor.wrapping_add(1);
            let mut candidate=dense_candidate_at(n,pct,s,Some(arrival))?;
            let blocks=&mut candidate.layers[0].blocks;
            let mut order:Vec<_>=(0..blocks.len()).collect();
            let mut rng=s^0x9e3779b97f4a7c15;
            for i in (1..order.len()).rev(){rng=rng.wrapping_mul(6364136223846793005).wrapping_add(1);order.swap(i,((rng>>32)as usize)%(i+1));}
            for &i in &order[..blocks.len()*fixed/100]{blocks[i].fixed=true;}
            if !unique_entry(n,&stage.layers[z-1],&candidate.layers[0],arrival){
                diagnostics.push(json!({"z":z,"seed":s,"status":"nonunique"}));continue;
            }
            match State::new(&candidate){Ok(_)=>{},Err(e) if e=="unstable start"=>{diagnostics.push(json!({"z":z,"seed":s,"status":"unstable"}));continue;},Err(e)=>return Err(e.into())}
            let scan=dry_goal_scan(&candidate,cap)?;
            diagnostics.push(json!({"z":z,"seed":s,"status":scan["status"],"reachable_goals":scan["reachable_goals"],
                "visited":scan["visited"],"best_shortest":scan["best"]["shortest"]}));
            let b=&scan["best"];
            if b["shortest"].as_u64().unwrap_or(0)<min as u64{continue;}
            let local:Stage=serde_json::from_value(b["stage"].clone())?;
            let path:Vec<Action>=serde_json::from_value(b["path"].clone())?;
            let exit=local_exit(&local,&path)?;
            let r=report(&local,&path,z,s,exit,scan["visited"].as_u64().unwrap() as usize);
            selected=Some((local,path,exit,r));break;
        }
        let Some((local,path,exit,r))=selected else{
            println!("{}",serde_json::to_string_pretty(&json!({"status":"no-candidate","failed_layer":z,
                "completed_layers":reports,"diagnostics":diagnostics,"elapsed_ms":now.elapsed().as_millis()}))?);return Ok(());
        };
        append_path(&mut witness,&path,z)?;
        stage.layers.extend(local.layers);
        reports.push(r);arrival=exit;
    }
    stage.name=format!("dry-goal-{}-{}layer-{}",n,depth,seed);
    let mut state=State::new(&stage)?;
    let mut i=0;
    for (z,r) in reports.iter().enumerate(){
        let snap=state.snapshot();
        if snap["ball"]["z"]!=json!(z)||snap["ball"]["p"]!=r["entrance"]||snap["clear"]!=false{return Err("wrong combined entrance".into());}
        let count=r["local_shortest"].as_u64().unwrap() as usize;
        for &a in &witness[i..i+count]{state=state.apply(a).ok_or("illegal combined action")?;}
        i+=count;
        let snap=state.snapshot();
        if snap["ball"]["p"]!=r["exit"]||snap["clear"]!=json!(z+1==depth)||(z+1<depth&&snap["ball"]["z"]!=json!(z+1)){
            return Err("combined boundary mismatch".into());
        }
    }
    println!("{}",serde_json::to_string_pretty(&json!({"status":"candidate","stage":stage,"witness":witness,
        "shortest":witness.len(),"verifiedMoves":witness.len(),"proof":"dry-unique-entry-v1","layers":reports,
        "diagnostics":diagnostics,"elapsed_ms":now.elapsed().as_millis()}))?);
    Ok(())
}

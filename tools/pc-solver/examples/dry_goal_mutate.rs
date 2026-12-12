use puzzle_pc::{dry_goal_scan,solve_astar_with_witness,Action,Stage,State,Point};
use serde_json::{json,Value};
use std::{env,fs,time::Instant,collections::HashSet};

fn next(rng:&mut u64,max:usize)->usize{
    *rng=rng.wrapping_mul(6364136223846793005).wrapping_add(1);
    ((*rng>>32)as usize)%max
}
fn replay(stage:&Stage,path:&[Action])->Result<HashSet<Point>,String>{
    let mut state=State::new(stage)?;
    let mut turn=0i8;
    let mut cells=HashSet::from([stage.start]);
    for &a in path{
        if let Action::Rotate{d,..}=a{turn=(turn+d).rem_euclid(4);}
        state=state.apply_traced(a,|frame,_|{
            let snap=frame.snapshot();
            let mut p:Point=serde_json::from_value(snap["ball"]["p"].clone()).unwrap();
            for _ in 0..turn{p=[p[1],stage.n-1-p[0]];}
            cells.insert(p);
        }).ok_or("illegal seed witness")?;
    }
    if state.snapshot()["clear"]!=true{return Err("seed witness does not clear".into());}
    Ok(cells)
}
fn mutate(stage:&Stage,path:&[Action],trace:&HashSet<Point>,seed:u64,trial:usize)->Stage{
    let mut candidate=stage.clone();
    let moved:HashSet<usize>=path.iter().filter_map(|a|if let Action::Move{i,..}=a{Some(*i)}else{None}).collect();
    let blocks=&mut candidate.layers[0].blocks;
    let mut unused:Vec<_>=blocks.iter().enumerate().filter_map(|(i,b)|(!b.fixed&&!moved.contains(&i)).then_some(i)).collect();
    let mut boundary:Vec<_>=blocks.iter().enumerate().filter_map(|(i,b)|{
        (b.fixed&&b.cells.iter().any(|p|trace.iter().any(|q|p[0].abs_diff(q[0])+p[1].abs_diff(q[1])==1))).then_some(i)
    }).collect();
    if boundary.is_empty(){boundary=blocks.iter().enumerate().filter_map(|(i,b)|b.fixed.then_some(i)).collect();}
    let mut rng=seed;
    for i in (1..unused.len()).rev(){let j=next(&mut rng,i+1);unused.swap(i,j);}
    for i in (1..boundary.len()).rev(){let j=next(&mut rng,i+1);boundary.swap(i,j);}
    // Never freeze a piece used by the known solution. Unfreezing does not
    // change settling, so every mutation preserves the legal seed path.
    let freeze=match trial%3{0=>unused.len(),1=>unused.len()*2/3,_=>unused.len()/2};
    for &i in &unused[..freeze]{blocks[i].fixed=true;}
    let open=if trial==0{0}else{1+(trial%2)};
    for &i in boundary.iter().take(open){blocks[i].fixed=false;}
    candidate.name=format!("{}-mut-{seed}",stage.name);
    candidate
}

fn main()->Result<(),Box<dyn std::error::Error>>{
    let a:Vec<_>=env::args().collect();
    if a.len()!=5{return Err("dry_goal_mutate SOURCE.json SEED ATTEMPTS CAP".into());}
    let src:Value=serde_json::from_str(&fs::read_to_string(&a[1])?)?;
    let source:Stage=serde_json::from_value(src["stage"].clone())?;
    let path:Vec<Action>=serde_json::from_value(src["path"].clone())?;
    let seed:u64=a[2].parse()?;let attempts:usize=a[3].parse()?;let cap:usize=a[4].parse()?;
    if source.layers.len()!=1||source.water_enabled||attempts==0||cap==0{return Err("invalid arguments".into());}
    let trace=replay(&source,&path)?;
    let mut rows=Vec::new();let mut best:Option<Value>=None;
    let mut rank=(0u64,0u64,0u64);
    for trial in 0..attempts{
        let s=seed.wrapping_add(trial as u64);
        let stage=mutate(&source,&path,&trace,s,trial);
        assert_eq!(replay(&stage,&path)?,trace,"seed path changed");
        let t=Instant::now();
        let mut scan=dry_goal_scan(&stage,cap)?;
        scan["seed"]=json!(s);scan["elapsed_ms"]=json!(t.elapsed().as_millis());
        scan["fixed_pieces"]=json!(stage.layers[0].blocks.iter().filter(|b|b.fixed).count());
        let reach=scan["reachable_goals"].as_u64().unwrap();
        if let Some(b)=scan.get_mut("best").filter(|b|!b.is_null()){
            let candidate:Stage=serde_json::from_value(b["stage"].clone())?;
            let witness:Vec<Action>=serde_json::from_value(b["path"].clone())?;
            let visited=replay(&candidate,&witness)?.len();
            b["seed"]=json!(s);b["witness_cells"]=json!(visited);
            let score=(b["shortest"].as_u64().unwrap(),reach,visited as u64);
            if score>rank{rank=score;best=Some(b.clone());}
        }
        eprintln!("{}",json!({"seed":s,"status":scan["status"],"visited":scan["visited"],
            "reachable_goals":reach,"best_shortest":scan["best"]["shortest"],"elapsed_ms":scan["elapsed_ms"]}));
        rows.push(scan);
    }
    let mut astar=Value::Null;
    if let Some(b)=&best{
        let stage:Stage=serde_json::from_value(b["stage"].clone())?;
        let witness:Vec<Action>=serde_json::from_value(b["path"].clone())?;
        let r=solve_astar_with_witness(State::new(&stage)?,cap,&witness);
        if r.status=="solved"&&r.path.len()!=witness.len(){return Err("independent A-star mismatch".into());}
        astar=json!({"status":r.status,"shortest":if r.status=="solved"{Some(r.path.len())}else{None},"visited":r.visited});
    }
    let pct=source.layers[0].blocks.iter().map(|b|b.cells.len()).sum::<usize>()*100/(source.n*source.n);
    println!("{}",serde_json::to_string_pretty(&json!({"source":src["seed"],"source_shortest":src["shortest"],
        "source_witness_cells":trace.len(),"cap":cap,"astar_check":astar,
        "groups":[{"n":source.n,"target_percent":pct,"rows":rows,"best":best}]}))?);
    Ok(())
}

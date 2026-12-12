use puzzle_pc::{Action,Stage,State,Point,solve_astar,solve_astar_with_witness,solve_astar_with_witness_window_hint,solve_depth_with_witness_window,solve_without_rise,relaxed_no_rise,audit_shortest_strict,Solution};
use serde_json::{json,Value};
use std::{env,fs,time::Instant,collections::HashSet};

fn result(s:&Solution)->Value{
    json!({"status":s.status,"shortest":if s.status=="solved"{Some(s.path.len())}else{None},"visited":s.visited,"expanded":s.expanded})
}
fn replay(stage:&Stage,path:&[Action],core:usize)->Result<(usize,usize,usize,usize),String>{
    let mut s=State::new(stage)?;
    let mut water=0;let mut rises=0;let mut moves=0;
    let mut bottom=HashSet::<Point>::new();
    let z=stage.layers.len()-1;
    for &a in path{
        if matches!(a,Action::Insert{..}){water+=1;}
        if matches!(a,Action::Move{z:zz,..} if zz==z){moves+=1;}
        s=s.apply_traced(a,|f,k|{
            if k=="rise"{rises+=1;}
            let snap=f.snapshot();
            if snap["ball"]["z"]==json!(z){
                let p:Point=serde_json::from_value(snap["ball"]["p"].clone()).unwrap();
                bottom.insert(p);
            }
        }).ok_or("illegal witness")?;
    }
    if s.snapshot()["clear"]!=true{return Err("witness did not clear".into());}
    let pad=(stage.n-core)/2;
    let outside=bottom.iter().filter(|p|p.iter().any(|&v|v<pad||v>=stage.n-pad)).count();
    Ok((water,rises,moves,outside))
}
fn main()->Result<(),Box<dyn std::error::Error>>{
    let a:Vec<_>=env::args().collect();
    if !(7..=8).contains(&a.len()){return Err("wet_witness_retry REPORT.json SEED raw|freeze|window|window-freeze|window-freeze-all|depth|depth-freeze CAP STRICT_CAP MIN [PRIOR_REPORT.json]".into());}
    let src:Value=serde_json::from_str(&fs::read_to_string(&a[1])?)?;
    let seed:u64=a[2].parse()?;let freeze=match a[3].as_str(){"raw"|"window"|"depth"=>false,"freeze"|"window-freeze"|"window-freeze-all"|"depth-freeze"=>true,_=>return Err("invalid mode".into())};
    let window=a[3].starts_with("window");
    let depth=a[3].starts_with("depth");
    let cap:usize=a[4].parse()?;let strict_cap:usize=a[5].parse()?;let min:usize=a[6].parse()?;
    if cap==0||strict_cap==0||min==0{return Err("positive limits required".into());}
    let c=src["witness_only"].as_array().ok_or("missing witnesses")?.iter()
        .find(|r|r["seed"].as_u64()==Some(seed)).ok_or("unknown seed")?;
    let mut stage:Stage=serde_json::from_value(c["stage"].clone())?;
    let path:Vec<Action>=serde_json::from_value(c["witness"].clone())?;
    let core=src["core_size"].as_u64().ok_or("missing core")? as usize;
    if !stage.water_enabled||stage.layers.len()!=3||core>=stage.n||(stage.n-core)%2!=0{return Err("invalid stage/core".into());}
    let z=stage.layers.len()-1;
    let source_counts=replay(&stage,&path,core)?;
    let mut frozen=0;
    let mut frozen_by_layer=vec![0;stage.layers.len()];
    let freeze_all=a[3]=="window-freeze-all";
    if freeze{
        // This changes the puzzle, not the legal-action set of the old one.
        // The known witness remains legal; every optimum is reproved.
        for zz in (if freeze_all{0}else{z})..stage.layers.len(){
            let moved:HashSet<_>=path.iter().filter_map(|a|match *a{Action::Move{z,i,..} if z==zz=>Some(i),_=>None}).collect();
            for (i,b) in stage.layers[zz].blocks.iter_mut().enumerate(){
                if !b.fixed&&!moved.contains(&i){b.fixed=true;frozen+=1;frozen_by_layer[zz]+=1;}
            }
        }
        stage.name.push_str(if freeze_all{"-freeze-all-unused"}else{"-freeze-unused"});
    }
    if replay(&stage,&path,core)?!=source_counts{return Err("seed path changed".into());}
    let mut first_min=0;
    if let Some(file)=a.get(7){
        if !window{return Err("prior report is supported for A-star windows only".into());}
        let prior:Value=serde_json::from_str(&fs::read_to_string(file)?)?;
        let stage_value=serde_json::to_value(&stage)?;
        for r in prior["reports"].as_array().ok_or("missing prior reports")?{
            if r["seed"].as_u64()!=Some(seed)||r["mode"]!=json!(a[3]){continue;}
            let Some(c)=r["witness_only"].as_array().and_then(|v|v.first())else{continue;};
            if c["stage"]!=stage_value{continue;}
            if let Some(probes)=r["window_proof"]["probes"].as_array(){
                for p in probes{
                    if p["status"]=="unsolvable"{
                        if let Some(m)=p["max_moves"].as_u64(){first_min=first_min.max((m as usize).saturating_add(1));}
                    }
                }
            }
        }
        if first_min==0{return Err("no matching prior exclusion for this exact stage".into());}
    }
    let start=Instant::now();
    let root=State::new(&stage)?;
    let (full,window_proof)=if depth{
        let p=solve_depth_with_witness_window(root.clone(),cap,500_000,&path);
        let report=json!({"lower_bound":p.lower_bound,"upper_bound":p.solution.path.len(),"probes":p.probes,"table_cap":500_000,"work_cap":cap});
        (p.solution,report)
    }else if window{
        let p=solve_astar_with_witness_window_hint(root.clone(),cap,&path,first_min);
        let report=json!({"lower_bound":p.lower_bound,"probes":p.probes,"first_min_hint":first_min});
        (p.solution,report)
    }else{(solve_astar_with_witness(root.clone(),cap,&path),Value::Null)};
    let out=if full.status!="solved"{
        let path=if depth&&!full.path.is_empty(){full.path.clone()}else{path};
        let (w,r,m,outer)=replay(&stage,&path,core)?;
        json!({"status":"no-candidate","reason":"shortest-unverified","seed":seed,"frozen":frozen,"normal":result(&full),
            "witness_only":[{"stage":stage,"seed":seed,"witness":path,"verifiedMoves":path.len(),"shortest":null,"water_inserts":w,"rises":r,"bottom_moves":m,"bottom_outer_cells":outer}]})
    }else{
        let (w,r,m,outer)=replay(&stage,&full.path,core)?;
        let mut dry=stage.clone();dry.water_enabled=false;
        let d=solve_astar(State::new(&dry)?,cap);
        let relax=relaxed_no_rise(&stage,200_000)?;
        let restricted=if relax["status"]=="unsolvable"{
            json!({"status":"unsolvable","shortest":null,"proof":"relaxed-no-rise-v1"})
        }else{result(&solve_without_rise(root.clone(),cap))};
        let strict=audit_shortest_strict(root,full.path.len(),strict_cap);
        let water_need=d.status=="unsolvable";
        let rise_need=restricted["status"]=="unsolvable";
        let eligible=full.path.len()>=min&&m>=3&&outer>0&&w>0&&r>0;
        let proven=eligible&&water_need&&rise_need&&strict.status=="pass";
        json!({"status":if proven{"candidate"}else{"pending"},"stage":stage,"seed":seed,
            "mode":a[3],"frozen":frozen,"core_size":core,"shortest":full.path.len(),
            "witness":full.path,"normal":result(&full),"without_water":result(&d),"without_rise":restricted,
            "water_necessity":if water_need{"all_solutions"}else{"unknown"},
            "rise_necessity":if rise_need{"all_solutions"}else{"unknown"},
            "strict_audit":strict,"relaxation":relax,"water_inserts":w,"rises":r,
            "bottom_moves":m,"bottom_outer_cells":outer,"generation_eligible":eligible})
    };
    let mut out=out;out["window_proof"]=window_proof;out["mode"]=json!(a[3]);out["frozen_by_layer"]=json!(frozen_by_layer);out["elapsed_ms"]=json!(start.elapsed().as_millis());
    println!("{}",serde_json::to_string_pretty(&out)?);Ok(())
}

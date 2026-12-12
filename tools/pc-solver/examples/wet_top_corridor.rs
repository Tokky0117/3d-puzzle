use puzzle_pc::{Action,Stage,State,Point,solve_astar,solve_without_rise,relaxed_no_rise,audit_shortest_strict,Solution};
use serde_json::{json,Value};
use std::{env,fs,time::Instant,collections::HashSet};
fn result(s:&Solution)->Value{json!({"status":s.status,"shortest":if s.status=="solved"{Some(s.path.len())}else{None},"visited":s.visited,"expanded":s.expanded})}

// Track cells in initial floor coordinates, not world coordinates. Rotation
// alone must never be counted as exploration of additional floor cells.
fn profile(stage:&Stage,path:&[Action])->Result<Value,String>{
    let n=stage.n;let count=stage.layers.len();
    let mut s=State::new(stage)?;
    let mut rot=vec![0i8;count];let mut cells=vec![HashSet::<Point>::new();count];
    let mut moves=vec![0;count];let mut distinct=vec![HashSet::<usize>::new();count];
    let mut turns=vec![0;count];let mut water=0;let mut rises=0;
    cells[0].insert(stage.start);
    for &a in path{
        match a{
            Action::Rotate{z,d}=>{rot[z]=(rot[z]+d).rem_euclid(4);turns[z]+=1;},
            Action::Move{z,i,..}=>{moves[z]+=1;distinct[z].insert(i);},
            Action::Insert{..}=>water+=1,
        }
        s=s.apply_traced(a,|f,k|{
            if k=="rise"{rises+=1;}
            let snap=f.snapshot();let z=snap["ball"]["z"].as_u64().unwrap() as usize;
            let mut p:Point=serde_json::from_value(snap["ball"]["p"].clone()).unwrap();
            for _ in 0..rot[z]{p=[p[1],n-1-p[0]];}
            cells[z].insert(p);
        }).ok_or("illegal witness")?;
    }
    if s.snapshot()["clear"]!=true{return Err("witness does not clear".into());}
    let rows:Vec<_>=cells.iter().enumerate().map(|(z,set)|{
        let mut positions:Vec<_>=set.iter().copied().collect();positions.sort_unstable();
        let fixed_cells=stage.layers[z].blocks.iter().filter(|b|b.fixed).map(|b|b.cells.len()).sum::<usize>();
        json!({"z":z,"cells":positions,"unique_cells":set.len(),"fixed_cells":fixed_cells,
            "movable_pieces":stage.layers[z].blocks.iter().filter(|b|!b.fixed).count(),"moves":moves[z],
            "distinct_moved":distinct[z].len(),"rotations":turns[z]})
    }).collect();
    Ok(json!({"layers":rows,"water_inserts":water,"rises":rises}))
}
fn inside(n:usize,core:usize,p:Point)->bool{let pad=(n-core)/2;p.iter().all(|&v|v>=pad&&v<n-pad)}
fn line(a:Point,b:Point)->Vec<Point>{
    let mut p=a;let mut v=vec![p];
    while p!=b{
        for j in 0..2{if p[j]<b[j]{p[j]+=1;break;}if p[j]>b[j]{p[j]-=1;break;}}
        v.push(p);
    }v
}
fn main()->Result<(),Box<dyn std::error::Error>>{
    let a:Vec<_>=env::args().collect();
    if a.len()<3{return Err("wet_top_corridor profile SOURCE.json | generate SOURCE.json CORE ATTEMPTS CAP AUDIT_CAP MIN".into());}
    let src:Value=serde_json::from_str(&fs::read_to_string(&a[2])?)?;
    let base:Stage=serde_json::from_value(src["stage"].clone())?;
    let witness:Vec<Action>=serde_json::from_value(src["witness"].clone())?;
    let baseline=profile(&base,&witness)?;
    if a[1]=="profile"{println!("{}",serde_json::to_string_pretty(&baseline)?);return Ok(());}
    if a[1]!="generate"||a.len()!=8{return Err("invalid arguments".into());}
    let core:usize=a[3].parse()?;let attempts:usize=a[4].parse()?;let cap:usize=a[5].parse()?;
    let audit_cap:usize=a[6].parse()?;let min:usize=a[7].parse()?;
    let n=base.n;
    if core<2||core>=n||(n-core)%2!=0||base.layers.len()!=3||!base.water_enabled||attempts==0||cap==0||audit_cap<cap{return Err("invalid bounds".into());}
    let top=&base.layers[0];
    let mut occ=vec![None;n*n];
    for (i,b) in top.blocks.iter().enumerate(){for &[x,y] in &b.cells{occ[y*n+x]=Some(i);}}
    // Begin with a free anchor in the old center. Enumerate short straight
    // and bent corridors toward stable exterior starts. Preserve all original
    // movable pieces, multi-cell fixed shapes, and all hole coordinates.
    let mut options=Vec::new();let mut seen=HashSet::new();
    for y in 0..n{for x in 0..n{
        let anchor=[x,y];
        if !inside(n,core,anchor)||occ[y*n+x].is_some(){continue;}
        for sy in 0..n{for sx in 0..n{
            let start=[sx,sy];if inside(n,core,start){continue;}
            let distance=x.abs_diff(sx)+y.abs_diff(sy);if !(2..=5).contains(&distance){continue;}
            for corner in [[sx,y],[x,sy]]{
                let mut route=line(anchor,corner);route.extend(line(corner,start).into_iter().skip(1));
                if route.iter().any(|p|top.holes.contains(p)){continue;}
                let mut remove=Vec::new();let mut ok=true;
                for &[px,py] in &route{
                    if let Some(i)=occ[py*n+px]{
                        if !top.blocks[i].fixed||top.blocks[i].cells.len()!=1{ok=false;break;}
                        remove.push(i);
                    }
                }
                if !ok||remove.len()<2{continue;}
                remove.sort_unstable();remove.dedup();
                if seen.insert((start,remove.clone())){options.push((start,remove));}
            }
        }}
    }}
    // Prefer a compact opening with a large distance from the center, then
    // deterministic tie order. These are generation proposals, not proofs.
    options.sort_by_key(|(p,r)|(r.len(),std::cmp::Reverse(p[0].abs_diff(base.start[0])+p[1].abs_diff(base.start[1])),*p,r.clone()));
    let started=Instant::now();let mut rows=Vec::new();let mut pending=Vec::new();
    let mut invalid=0;let mut tested=0;
    for (id,(start,remove)) in options.iter().enumerate(){
        let mut stage=base.clone();stage.start=*start;stage.name=format!("wet-top-corridor-{n}-{id}");
        stage.layers[0].blocks=top.blocks.iter().enumerate().filter_map(|(i,b)|(!remove.contains(&i)).then_some(b.clone())).collect();
        let root=match State::new(&stage){Ok(s)=>s,Err(_)=>{invalid+=1;continue;}};
        if tested>=attempts{break;}tested+=1;
        let mut dry=stage.clone();dry.water_enabled=false;
        let d=solve_astar(State::new(&dry)?,cap);
        if d.status!="unsolvable"{rows.push(json!({"id":id,"status":if d.status=="solved"{"dry-solved"}else{"dry-limit"}}));continue;}
        let full=solve_astar(root.clone(),cap);
        if full.status!="solved"{rows.push(json!({"id":id,"status":full.status,"normal":result(&full)}));continue;}
        let p=profile(&stage,&full.path)?;
        let cells:Vec<Point>=serde_json::from_value(p["layers"][0]["cells"].clone())?;
        let outer=cells.iter().filter(|&&q|!inside(n,core,q)).count();
        let inner=cells.len()-outer;
        let base_count=baseline["layers"][0]["unique_cells"].as_u64().unwrap() as usize;
        let water=p["water_inserts"].as_u64().unwrap();let rises=p["rises"].as_u64().unwrap();
        if full.path.len()<min||outer<2||inner<2||cells.len()<=base_count||water==0||rises==0{
            rows.push(json!({"id":id,"status":"quality-target-missed","shortest":full.path.len(),"outer":outer,"inner":inner,"profile":p}));continue;
        }
        let relaxation=relaxed_no_rise(&stage,200_000)?;
        let rise=if relaxation["status"]=="unsolvable"{json!({"status":"unsolvable","shortest":null,"proof":"relaxed-no-rise-v1"})}else{result(&solve_without_rise(root.clone(),audit_cap))};
        let strict=audit_shortest_strict(root,full.path.len(),audit_cap);
        if rise["status"]=="solved"||strict.status=="counterexample"||strict.status=="shorter-than-expected"{
            rows.push(json!({"id":id,"status":"proof-rejected","rise":rise,"strict":strict}));continue;
        }
        let proven=rise["status"]=="unsolvable"&&strict.status=="pass";
        let report=json!({"status":if proven{"candidate"}else{"pending"},"stage":stage,"witness":full.path,
            "shortest":full.path.len(),"seed":id,"normal":result(&full),"without_water":result(&d),"without_rise":rise,
            "water_necessity":"all_solutions","rise_necessity":if rise["status"]=="unsolvable"{"all_solutions"}else{"unknown"},
            "strict_audit":strict,"water_inserts":water,"rises":rises,"profile":p,"baseline_profile":baseline,
            "core_size":core,"top_outer_cells":outer,"top_inner_cells":inner,"removed_fixed":remove.len()});
        if proven{
            let mut out=report;out["attempted"]=json!(tested);out["invalid"]=json!(invalid);out["diagnostics"]=json!(rows);
            out["pending"]=json!(pending);out["elapsed_ms"]=json!(started.elapsed().as_millis());
            println!("{}",serde_json::to_string_pretty(&out)?);return Ok(());
        }
        pending.push(report);
    }
    println!("{}",serde_json::to_string_pretty(&json!({"status":"no-candidate","attempted":tested,"invalid":invalid,"options":options.len(),
        "baseline_profile":baseline,"diagnostics":rows,"pending":pending,"elapsed_ms":started.elapsed().as_millis()}))?);
    Ok(())
}

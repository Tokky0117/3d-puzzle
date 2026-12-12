// PC-only generator and exact necessity audit. All search is global.
use puzzle_pc::{Action,Stage,State,Solution,dense_candidate,solve_astar,solve_without_rise};
use serde_json::{json,Value};
use std::{env,fs,time::Instant};

fn result(s:&Solution)->Value{
    json!({"status":s.status,"shortest":if s.status=="solved"{Some(s.path.len())}else{None},
        "visited":s.visited,"expanded":s.expanded})
}
fn necessity(full:&Solution,restricted:&Solution)->&'static str{
    if full.status!="solved"{return "unknown";}
    match restricted.status{
        "unsolvable"=>"all_solutions",
        "solved" if restricted.path.len()>full.path.len()=>"all_shortest",
        "solved" if restricted.path.len()==full.path.len()=>"not_required_for_shortest",
        "limit"=>"unknown",
        _=>panic!("restriction cannot make a shorter solution")
    }
}
fn replay(stage:&Stage,solution:&Solution,forbid_rise:bool)->Result<(usize,usize),String>{
    let mut s=State::new(stage)?;let mut inserts=0;let mut rises=0;
    for &a in &solution.path{
        if matches!(a,Action::Insert{..}){inserts+=1;}
        s=s.apply_traced(a,|_,kind|{if kind=="rise"{rises+=1;}}).ok_or("illegal replay")?;
    }
    if s.snapshot()["clear"]!=true||forbid_rise&&rises>0{return Err("invalid replay".into());}
    Ok((inserts,rises))
}
fn audit(stage:&Stage,cap:usize)->Result<Value,String>{
    let root=State::new(stage)?;
    let full=solve_astar(root.clone(),cap);
    if full.status!="solved"{return Ok(json!({"status":full.status,"normal":result(&full)}));}
    let (water,rises)=replay(stage,&full,false)?;
    let mut dry=stage.clone();dry.water_enabled=false;
    let dry_sol=solve_astar(State::new(&dry)?,cap);
    let no_rise=solve_without_rise(root,cap);
    if dry_sol.status=="solved"{replay(&dry,&dry_sol,true)?;}
    if no_rise.status=="solved"{replay(stage,&no_rise,true)?;}
    let water_need=necessity(&full,&dry_sol);let rise_need=necessity(&full,&no_rise);
    Ok(json!({"status":"solved","normal":result(&full),"without_water":result(&dry_sol),
      "without_rise":result(&no_rise),"water_necessity":water_need,"rise_necessity":rise_need,
      "water_inserts":water,"rises":rises,"witness":full.path}))
}
fn next(rng:&mut u64,max:usize)->usize{
    *rng=rng.wrapping_mul(6364136223846793005).wrapping_add(1);
    ((*rng>>32)as usize)%max
}
fn candidate(n:usize,depth:usize,pct:usize,fixed:usize,seed:u64)->Result<Stage,String>{
    let mut rng=seed^0x1c69b3f74ac4ae35;
    let mut stage=dense_candidate(n,pct,seed)?;
    stage.name=format!("wet-{n}-{depth}layer-{pct}-{fixed}-{seed}");
    stage.water_enabled=true;
    for z in 1..depth{
        stage.layers.extend(dense_candidate(n,pct,seed.wrapping_add((z as u64).wrapping_mul(1_000_003)))?.layers);
    }
    for (z,l) in stage.layers.iter_mut().enumerate(){
        let mut order:Vec<usize>=(0..l.blocks.len()).collect();
        for i in (1..order.len()).rev(){let j=next(&mut rng,i+1);order.swap(i,j);}
        for &i in &order[..l.blocks.len()*fixed/100]{l.blocks[i].fixed=true;}
        // Vary one/two holes on upper floors. Last layer still has exactly one.
        if z+1<depth&&seed%2==1{
            let points:Vec<_>=(0..n*n).map(|i|[i%n,i/n])
                .filter(|p|!l.holes.contains(p)&&(z!=0||*p!=stage.start)).collect();
            if !points.is_empty(){l.holes.push(points[next(&mut rng,points.len())]);}
        }
    }
    Ok(stage)
}
fn generate(n:usize,depth:usize,pct:usize,fixed:usize,seed:u64,attempts:usize,cap:usize,min:usize,proof_cap:usize)->Result<Value,String>{
    if !(2..=12).contains(&n)||!(2..=5).contains(&depth)||!(50..=95).contains(&pct)||fixed>100||attempts==0||cap==0||min==0||proof_cap<cap{
        return Err("invalid generation arguments".into());
    }
    let now=Instant::now();
    let(mut unstable,mut dry_solved,mut dry_limit,mut full_limit,mut unsolvable,mut short,mut rise_solved,mut rise_limit)=(0,0,0,0,0,0,0,0);
    let mut pending=Vec::new();let mut limited_seeds=Vec::new();
    for i in 0..attempts{
        let seed=seed.wrapping_add(i as u64);
        let stage=candidate(n,depth,pct,fixed,seed)?;
        let root=match State::new(&stage){Ok(s)=>s,Err(e) if e=="unstable start"=>{unstable+=1;continue;},Err(e)=>return Err(e)};
        // For all-solution necessity we can reject dry solutions before expensive wet search.
        let mut dry=stage.clone();dry.water_enabled=false;
        let d=solve_astar(State::new(&dry)?,cap);
        match d.status{"solved"=>{dry_solved+=1;continue;},"limit"=>{dry_limit+=1;limited_seeds.push(json!({"seed":seed,"phase":"dry"}));continue;},"unsolvable"=>{},_=>unreachable!()}
        let full=solve_astar(root.clone(),cap);
        match full.status{"limit"=>{full_limit+=1;limited_seeds.push(json!({"seed":seed,"phase":"normal"}));continue;},"unsolvable"=>{unsolvable+=1;continue;},"solved"=>{},_=>unreachable!()}
        if full.path.len()<min{short+=1;continue;}
        let (water,rises)=replay(&stage,&full,false)?;
        // An actual shortest witness without a rise is already a counterexample.
        if rises==0{rise_solved+=1;continue;}
        let mut restricted=solve_without_rise(root.clone(),cap);
        if restricted.status=="limit"&&proof_cap>cap{
            eprintln!("retry promising seed {seed} with {proof_cap} states");
            restricted=solve_without_rise(root,proof_cap);
        }
        match restricted.status{
            "solved"=>{rise_solved+=1;continue;},
            "limit"=>{
                rise_limit+=1;
                pending.push(json!({"status":"pending","stage":stage,"witness":full.path,"shortest":full.path.len(),
                  "water_necessity":"all_solutions","rise_necessity":"unknown","water_inserts":water,"rises":rises,
                  "normal":result(&full),"without_water":result(&d),"without_rise":result(&restricted),"seed":seed}));
                continue;
            },
            "unsolvable"=>{},_=>unreachable!()
        }
        if water==0||rises==0{return Err("necessity contradicts witness".into());}
        return Ok(json!({"status":"candidate","stage":stage,"witness":full.path,"shortest":full.path.len(),
           "water_necessity":"all_solutions","rise_necessity":"all_solutions","water_inserts":water,"rises":rises,
           "normal":result(&full),"without_water":result(&d),"without_rise":result(&restricted),
           "seed":seed,"attempted":i+1,"elapsed_ms":now.elapsed().as_millis(),"pending":pending,"limited_seeds":limited_seeds}));
    }
    Ok(json!({"status":"no-candidate","attempted":attempts,"unstable":unstable,"dry_solved":dry_solved,"dry_limit":dry_limit,
       "full_limit":full_limit,"unsolvable":unsolvable,"short":short,"rise_solved":rise_solved,"rise_limit":rise_limit,"pending":pending,"limited_seeds":limited_seeds,"elapsed_ms":now.elapsed().as_millis()}))
}
fn run()->Result<(),Box<dyn std::error::Error>>{
    let a:Vec<_>=env::args().collect();
    let output=match a.get(1).map(String::as_str){
        Some("audit") if a.len()==4=>{let s:Stage=serde_json::from_str(&fs::read_to_string(&a[2])?)?;audit(&s,a[3].parse()?)?},
        Some("fixtures") if a.len()==3=>{
            let data:Value=serde_json::from_str(include_str!("../fixtures.json"))?;
            let mut rows=Vec::new();
            for c in data["cases"].as_array().unwrap(){
                if c["stage"]["waterEnabled"]!=true||!c["shortest"].is_number(){continue;}
                let stage:Stage=serde_json::from_value(c["stage"].clone())?;
                let report=audit(&stage,a[2].parse()?)?;
                rows.push(json!({"stage":stage,"report":report}));
            }
            json!({"rows":rows})
        },
        Some("generate") if a.len()==10||a.len()==11=>generate(a[2].parse()?,a[3].parse()?,a[4].parse()?,a[5].parse()?,a[6].parse()?,a[7].parse()?,a[8].parse()?,a[9].parse()?,a.get(10).unwrap_or(&a[8]).parse()?)?,
        _=>return Err("Usage: wet_generate audit STAGE.json CAP | fixtures CAP | generate N DEPTH OCCUPANCY FIXED_PERCENT SEED ATTEMPTS CAP MIN [PROOF_CAP]".into())
    };
    println!("{}",serde_json::to_string_pretty(&output)?);
    Ok(())
}
fn main(){if let Err(e)=run(){eprintln!("{e}");std::process::exit(1);}}

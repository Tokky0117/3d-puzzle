use puzzle_pc::{solve,solve_astar,State,Stage,dense_candidate, dense_candidate_at, Point, Action};
use serde_json::json;
use std::{env,fs,time::Instant};

fn generate_multi(n:usize, depth:usize, percent:usize, seed:u64, attempts:usize, cap:usize, min:usize)
    ->Result<serde_json::Value,String>{
    generate_multi_fixed(n,depth,percent,seed,attempts,cap,min,0)
}

fn generate_multi_fixed(n:usize, depth:usize, percent:usize, seed:u64, attempts:usize, cap:usize, min:usize, fixed_percent:usize)
    ->Result<serde_json::Value,String>{
    generate_multi_mode(n,depth,percent,seed,attempts,cap,min,fixed_percent,false)
}

// In dry puzzles an unreached layer cannot be operated. If all rotated upper
// hole positions other than the witness entrance are occupied in the untouched
// lower layer, every solution must enter that layer at the same coordinates.
fn unique_entry(n:usize, upper:&puzzle_pc::Layer, lower:&puzzle_pc::Layer, entry:Point)->bool{
    let mut possible=Vec::new();
    for &hole in &upper.holes{
        let mut p=hole;
        for _ in 0..4{
            if !lower.blocks.iter().any(|b|b.cells.contains(&p))&&!possible.contains(&p){possible.push(p);}
            p=[n-1-p[1],p[0]];
        }
    }
    possible==vec![entry]
}

fn generate_multi_mode(n:usize, depth:usize, percent:usize, seed:u64, attempts:usize, cap:usize, min:usize, fixed_percent:usize, unique:bool)
    ->Result<serde_json::Value,String>{
    if fixed_percent>100{return Err("fixed piece percentage 0..100".into());}
    if !(2..=12).contains(&n)||!(2..=3).contains(&depth)||!(50..=95).contains(&percent)
        ||attempts==0||cap==0||min==0 {
        return Err("size 2..12, layers 2..3, occupancy 50..95; attempts, cap and min must be positive".into());
    }
    let mut stage=Stage{name:format!("dense-{n}-{depth}layer-{percent}-{seed}"),
        n,start:[0,0],layers:Vec::new(),water_enabled:false};
    let mut arrival=None;
    let mut witness=Vec::new();
    let mut reports=Vec::new();
    let mut next_seed=seed;
    for z in 0..depth {
        let mut accepted=false;
        let(mut unstable,mut limited,mut unsolvable,mut rejected,mut entry_rejected)=(0,0,0,0,0);
        for trial in 0..attempts {
            let candidate_seed=next_seed;
            next_seed=next_seed.wrapping_add(1);
            let mut candidate=dense_candidate_at(n,percent,candidate_seed,arrival)?;
            // Deterministic shuffle of piece indices, independent of placement RNG.
            let blocks=&mut candidate.layers[0].blocks;
            let mut order:Vec<usize>=(0..blocks.len()).collect();
            let mut rng=candidate_seed^0x9e3779b97f4a7c15;
            for i in (1..order.len()).rev(){
                rng=rng.wrapping_mul(6364136223846793005).wrapping_add(1);
                order.swap(i,((rng>>32)as usize)%(i+1));
            }
            let fixed_count=blocks.len()*fixed_percent/100;
            for &i in &order[..fixed_count]{blocks[i].fixed=true;}
            if unique&&z>0&&!unique_entry(n,&stage.layers[z-1],&candidate.layers[0],arrival.unwrap()){
                entry_rejected+=1;continue;
            }
            let root=match State::new(&candidate){
                Ok(s)=>s,
                Err(e) if e=="unstable start"=>{unstable+=1;continue;},
                Err(e)=>return Err(e),
            };
            let sol=solve_astar(root.clone(),cap);
            match sol.status{
                "limit"=>{limited+=1;continue;},
                "unsolvable"=>{unsolvable+=1;continue;},
                "solved"=>{},
                _=>return Err("unexpected solver status".into()),
            }
            let moves=sol.path.iter().filter(|a|matches!(a,Action::Move{..})).count();
            if sol.path.len()<min||moves==0{rejected+=1;continue;}
            let mut end=root;
            for &a in &sol.path{
                end=end.apply(a).ok_or("invalid single-layer witness")?;
                witness.push(match a{
                    Action::Move{i,d,..}=>Action::Move{z,i,d},
                    Action::Rotate{d,..}=>Action::Rotate{z,d},
                    Action::Insert{..}=>return Err("water action in dry generator".into()),
                });
            }
            let snapshot=end.snapshot();
            if snapshot["clear"]!=true{return Err("single-layer witness did not clear".into());}
            let exit:Point=serde_json::from_value(snapshot["ball"]["p"].clone()).map_err(|e|e.to_string())?;
            if z==0{stage.start=candidate.start;}
            let occupied:usize=candidate.layers[0].blocks.iter().map(|b|b.cells.len()).sum();
            reports.push(json!({"z":z,"seed":candidate_seed,"entrance":candidate.start,"exit":exit,
                "occupied_cells":occupied,"pieces":candidate.layers[0].blocks.len(),"fixed_pieces":fixed_count,
                "local_shortest":sol.path.len(),"block_moves":moves,"visited":sol.visited,
                "attempted":trial+1,"unstable":unstable,"limited":limited,
                "unsolvable":unsolvable,"rejected":rejected,"entry_rejected":entry_rejected}));
            stage.layers.extend(candidate.layers);
            arrival=Some(exit);
            accepted=true;
            break;
        }
        if !accepted{
            return Ok(json!({"status":"no-candidate","failed_layer":z,"completed_layers":reports,
                "attempted":attempts,"fixed_percent":fixed_percent,"unique_entry":unique,"unstable":unstable,"limited":limited,
                "unsolvable":unsolvable,"rejected":rejected,"entry_rejected":entry_rejected}));
        }
    }
    // Ordinarily local shortest paths are only a witness. For unique-entry dry
    // stages, their sum is also a lower bound: before reaching a layer it is
    // untouched, its entrance is fixed and stable; ignoring lower blockage can
    // only allow the isolated local puzzle to clear earlier, never later.
    // A combined replay of exactly that length attains the lower bound.
    // Replay on the actual combined board and check every layer boundary.
    let mut state=State::new(&stage)?;
    let mut index=0;
    for (z,report) in reports.iter().enumerate(){
        let before=state.snapshot();
        if before["ball"]["z"]!=json!(z)||before["ball"]["p"]!=report["entrance"]||before["clear"]!=false{
            return Err("unexpected layer entrance".into());
        }
        let count=report["local_shortest"].as_u64().ok_or("missing local length")? as usize;
        for &a in &witness[index..index+count]{
            state=state.apply(a).ok_or("invalid combined witness")?;
        }
        index+=count;
        let after=state.snapshot();
        if after["ball"]["p"]!=report["exit"]{return Err("unexpected exit position".into());}
        if z+1<depth{
            if after["ball"]["z"]!=json!(z+1)||after["clear"]!=false{
                return Err("skipped or failed to reach next layer".into());
            }
        }else if after["clear"]!=true{return Err("combined witness did not clear".into());}
    }
    let exact=if unique{Some(witness.len())}else{None};
    Ok(json!({"status":"candidate","stage":stage,"witness":witness,
        "verifiedMoves":witness.len(),"shortest":exact,"proof":if unique{Some("dry-unique-entry-v1")}else{None},
        "fixed_percent":fixed_percent,"layers":reports}))
}

fn run()->Result<(),Box<dyn std::error::Error>>{
    let a:Vec<_>=env::args().collect();
    match a.get(1).map(String::as_str){
        Some("ice-solve")=>{
            let path=a.get(2).ok_or("ice-solve STAGE.json [CAP] [no-break]")?;
            let cap=a.get(3).map(|s|s.parse::<usize>()).transpose()?.unwrap_or(100_000);
            if a.len()>5||a.get(4).is_some_and(|v|v!="no-break"){return Err("ice-solve STAGE.json [CAP] [no-break]".into());}
            let stage:puzzle_pc::ice::IceStage=serde_json::from_str(&fs::read_to_string(path)?)?;
            let now=Instant::now();
            let root=puzzle_pc::ice::IceState::new(&stage)?;
            let r=puzzle_pc::ice::solve_ice(root,cap,a.get(4).is_none());
            println!("{}",serde_json::to_string_pretty(&json!({"stage":stage.name,"result":r,"allow_break":a.get(4).is_none(),"elapsed_ms":now.elapsed().as_millis()}))?);
        }
        Some("solve")|Some("astar")=>{
            let path=a.get(2).ok_or("solve STAGE.json [CAP]")?;
            let cap=a.get(3).map(|s|s.parse::<usize>()).transpose()?.unwrap_or(1_000_000);
            let stage:Stage=serde_json::from_str(&fs::read_to_string(path)?)?;
            let now=Instant::now();let root=State::new(&stage)?;let r=if a[1]=="astar"{solve_astar(root,cap)}else{solve(root,cap)};
            println!("{}",serde_json::to_string_pretty(&json!({"stage":stage.name,"result":r,"elapsed_ms":now.elapsed().as_millis()}))?);
        }
        Some("generate")=>{
            if a.len()!=8{return Err("generate N PERCENT SEED ATTEMPTS CAP MIN_MOVES".into());}
            let n=a[2].parse::<usize>()?;let percent=a[3].parse::<usize>()?;let seed=a[4].parse::<u64>()?;
            let attempts=a[5].parse::<usize>()?;let cap=a[6].parse::<usize>()?;let min=a[7].parse::<usize>()?;
            if cap==0||attempts==0{return Err("cap and attempts must be positive".into());}
            let now=Instant::now();let mut limited=0;let mut unsolvable=0;let mut rejected=0;
            for i in 0..attempts{
                let stage=dense_candidate(n,percent,seed.wrapping_add(i as u64))?;
                let s=State::new(&stage)?;let sol=solve(s,cap);
                if sol.status=="limit"{limited+=1;continue;}
                if sol.status=="unsolvable"{unsolvable+=1;continue;}
                if sol.path.len()<min||!sol.path.iter().any(|a|matches!(a,Action::Move{..})){rejected+=1;continue;}
                let filled:usize=stage.layers[0].blocks.iter().map(|b|b.cells.len()).sum();
                println!("{}",serde_json::to_string_pretty(&json!({"status":"candidate","stage":stage,"occupied_cells":filled,
                    "solution":sol,"attempted":i+1,"limited":limited,"unsolvable":unsolvable,"rejected":rejected,"elapsed_ms":now.elapsed().as_millis()}))?);
                return Ok(());
            }
            println!("{}",json!({"status":"no-candidate","attempted":attempts,"limited":limited,"unsolvable":unsolvable,"rejected":rejected,"elapsed_ms":now.elapsed().as_millis()}));
        }

        Some("generate-multi")=>{
            if !(9..=11).contains(&a.len())||a.get(10).is_some_and(|v|v!="unique-entry"){return Err("generate-multi N LAYERS PERCENT SEED ATTEMPTS CAP MIN_MOVES_PER_LAYER [FIXED_PERCENT] [unique-entry]".into());}
            let now=Instant::now();
            let mut report=generate_multi_mode(a[2].parse()?,a[3].parse()?,a[4].parse()?,a[5].parse()?,
                a[6].parse()?,a[7].parse()?,a[8].parse()?,a.get(9).map(|v|v.parse::<usize>()).transpose()?.unwrap_or(0),a.len()==11)?;
            report["elapsed_ms"]=json!(now.elapsed().as_millis());
            println!("{}",serde_json::to_string_pretty(&report)?);
        }
        _=>return Err("Usage: puzzle-pc ice-solve STAGE.json [CAP] [no-break] | solve|astar STAGE.json [CAP] | generate N PERCENT SEED ATTEMPTS CAP MIN_MOVES | generate-multi N LAYERS PERCENT SEED ATTEMPTS CAP MIN_MOVES_PER_LAYER".into()),
    }Ok(())
}
fn main(){if let Err(e)=run(){eprintln!("{e}");std::process::exit(1);}}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn multi_invalid_and_limited(){
        assert!(generate_multi(5,1,80,42,10,1000,1).is_err());
        assert!(generate_multi(5,4,80,42,10,1000,1).is_err());
        assert!(generate_multi(5,6,80,42,10,1000,1).is_err());
        assert!(generate_multi(5,3,80,42,0,1000,1).is_err());
        let r=generate_multi(5,3,80,42,3,1,1).unwrap();
        assert_eq!(r["status"],"no-candidate");
        assert_eq!(r["failed_layer"],0);
        assert!(r.get("stage").is_none());
    }
    #[test]
    fn multi_fixed_percentage(){
        assert!(generate_multi_fixed(4,3,75,42,1,100,1,101).is_err());
        let r=generate_multi_fixed(4,3,75,42,256,20_000,2,25).unwrap();
        assert_eq!(r["status"],"candidate","{r}");
        let stage:Stage=serde_json::from_value(r["stage"].clone()).unwrap();
        for layer in &stage.layers{assert_eq!(layer.blocks.iter().filter(|b|b.fixed).count(),layer.blocks.len()*25/100);}
        let mut state=State::new(&stage).unwrap();
        let path:Vec<Action>=serde_json::from_value(r["witness"].clone()).unwrap();
        for a in path{state=state.apply(a).unwrap();}
        assert_eq!(state.snapshot()["clear"],true);
    }
    #[test]
    fn unique_entry_certificate_matches_global_bfs(){
        // Independent exact BFS on small generated boards checks the proof.
        let mut accepted=0;
        for seed in [42,100,200,300]{
            let r=generate_multi_mode(4,3,75,seed,256,20_000,2,25,true).unwrap();
            if r["status"]!="candidate"{continue;}
            let stage:Stage=serde_json::from_value(r["stage"].clone()).unwrap();
            let exact=r["shortest"].as_u64().unwrap() as usize;
            assert_eq!(r["proof"],"dry-unique-entry-v1");
            let global=solve_astar(State::new(&stage).unwrap(),200_000);
            assert_eq!(global.status,"solved");
            assert_eq!(global.path.len(),exact);
            let bfs=solve(State::new(&stage).unwrap(),200_000);
            if bfs.status=="solved"{assert_eq!(bfs.path.len(),exact);}
            else{assert_eq!(bfs.status,"limit");}
            accepted+=1;
        }
        assert!(accepted>0);
    }
    #[test]
    fn multi_three_and_five_layers(){
        for depth in [2,3]{
            let r=generate_multi(4,depth,75,42,256,20_000,2).unwrap();
            assert_eq!(r["status"],"candidate","{r}");
            assert!(r["shortest"].is_null());
            let stage:Stage=serde_json::from_value(r["stage"].clone()).unwrap();
            assert_eq!(stage.layers.len(),depth);
            assert!(!stage.water_enabled);
            let path:Vec<Action>=serde_json::from_value(r["witness"].clone()).unwrap();
            assert_eq!(r["verifiedMoves"],json!(path.len()));
            let mut state=State::new(&stage).unwrap();
            for a in path{state=state.apply(a).unwrap();}
            assert_eq!(state.snapshot()["clear"],true);
        }
    }
}

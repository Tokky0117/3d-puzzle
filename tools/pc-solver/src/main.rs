use puzzle_pc::{solve,solve_astar,State,Stage,dense_candidate,Action};
use serde_json::json;
use std::{env,fs,time::Instant};
fn run()->Result<(),Box<dyn std::error::Error>>{
    let a:Vec<_>=env::args().collect();
    match a.get(1).map(String::as_str){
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
        _=>return Err("Usage: puzzle-pc solve|astar STAGE.json [CAP] | generate N PERCENT SEED ATTEMPTS CAP MIN_MOVES".into()),
    }Ok(())
}
fn main(){if let Err(e)=run(){eprintln!("{e}");std::process::exit(1);}}

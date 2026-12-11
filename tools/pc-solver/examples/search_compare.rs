use puzzle_pc::{dense_candidate,solve,solve_baseline,solve_astar,State,Action};
use serde_json::json;
use std::time::Instant;
fn main()->Result<(),Box<dyn std::error::Error>>{
 let args:Vec<_>=std::env::args().collect();
 let mode=args.get(1).ok_or("search_compare baseline|compact N PERCENT SEED CAP")?;
 let n=args.get(2).ok_or("N")?.parse::<usize>()?;
 let percent=args.get(3).ok_or("PERCENT")?.parse::<usize>()?;
 let seed=args.get(4).ok_or("SEED")?.parse::<u64>()?;
 let cap=args.get(5).ok_or("CAP")?.parse::<usize>()?;
 let stage=dense_candidate(n,percent,seed)?;
 let root=State::new(&stage)?;
 let now=Instant::now();
 let result=match mode.as_str(){"baseline"=>solve_baseline(root.clone(),cap),"compact"=>solve(root.clone(),cap),"astar"=>solve_astar(root.clone(),cap),_=>return Err("unknown mode".into())};
 let elapsed_us=now.elapsed().as_micros();
 if result.status=="solved"{let mut s=root;for &a in &result.path{s=s.apply(a).expect("invalid path");}assert_eq!(s.snapshot()["clear"],true);}
 let shortest=if result.status=="solved"{Some(result.path.len())}else{None};
 let block_moves=if shortest.is_some(){Some(result.path.iter().filter(|a|matches!(a,Action::Move{..})).count())}else{None};
 println!("{}",json!({"mode":mode,"n":n,"percent":percent,"seed":seed,"cap":cap,"status":result.status,"shortest":shortest,"block_moves":block_moves,"visited":result.visited,"expanded":result.expanded,"elapsed_us":elapsed_us,"stage":stage,"path":result.path}));
 Ok(())
}
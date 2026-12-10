use puzzle_pc::{dense_candidate,solve,Action,State};
use serde_json::{json,Value};
use std::time::Instant;

fn main()->Result<(),Box<dyn std::error::Error>>{
    // Fixed seeds and equal state caps; one candidate at a time to bound memory.
    let cap=std::env::args().nth(1).map(|x|x.parse::<usize>()).transpose()?.unwrap_or(100_000);
    if cap==0{return Err("cap must be positive".into());}
    let mut groups=Vec::new();
    for (n,percent) in [(5,80),(6,80),(6,90),(8,80),(8,90)]{
        let mut rows=Vec::new();let mut best:Option<Value>=None;let mut best_rank=(0,0);
        for seed in 42..50 {
            let stage=dense_candidate(n,percent,seed)?;
            let initial=State::new(&stage)?;
            let start=Instant::now();
            let result=solve(initial.clone(),cap);
            let elapsed_us=start.elapsed().as_micros();
            let moves=result.path.iter().filter(|a|matches!(a,Action::Move{..})).count();
            let occupied:usize=stage.layers[0].blocks.iter().map(|b|b.cells.len()).sum();
            let steps=if result.status=="solved"{Some(result.path.len())}else{None};
            if let Some(steps)=steps{
                let mut s=initial;for &a in &result.path{s=s.apply(a).expect("invalid solution");}
                assert_eq!(s.snapshot()["clear"],true);
                if moves>0&&(steps,moves)>best_rank{
                    best_rank=(steps,moves);
                    best=Some(json!({"stage":stage,"path":result.path,"shortest":steps,"block_moves":moves,"seed":seed}));
                }
            }
            rows.push(json!({"seed":seed,"pieces":stage.layers[0].blocks.len(),"occupied":occupied,
                "status":result.status,"shortest":steps,"block_moves":if steps.is_some(){Some(moves)}else{None},
                "visited":result.visited,"expanded":result.expanded,"elapsed_us":elapsed_us}));
        }
        let solved=rows.iter().filter(|x|x["status"]=="solved").count();
        let limits=rows.iter().filter(|x|x["status"]=="limit").count();
        groups.push(json!({"n":n,"target_percent":percent,"solved":solved,"limit":limits,
            "unsolvable":rows.len()-solved-limits,"rows":rows,"best":best}));
    }
    println!("{}",serde_json::to_string(&json!({"cap":cap,"groups":groups}))?);
    Ok(())
}

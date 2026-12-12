use puzzle_pc::{dense_candidate,solve_astar,Action,State};
use serde_json::{json,Value};
use std::time::Instant;

fn main()->Result<(),Box<dyn std::error::Error>>{
    let a:Vec<_>=std::env::args().collect();
    if a.len()!=7{return Err("dry_scan N PERCENT FIXED_PERCENT SEED ATTEMPTS CAP".into());}
    let n:usize=a[1].parse()?;
    let percent:usize=a[2].parse()?;
    let fixed_percent:usize=a[3].parse()?;
    let seed:u64=a[4].parse()?;
    let attempts:usize=a[5].parse()?;
    let cap:usize=a[6].parse()?;
    if !(2..=12).contains(&n)||!(50..=95).contains(&percent)||fixed_percent>100||attempts==0||cap==0{
        return Err("invalid scan arguments".into());
    }
    let mut rows=Vec::new();
    let mut best:Option<Value>=None;
    let mut rank=(0,0);
    let start=Instant::now();
    for trial in 0..attempts{
        let s=seed.wrapping_add(trial as u64);
        let mut stage=dense_candidate(n,percent,s)?;
        let blocks=&mut stage.layers[0].blocks;
        let mut order:Vec<usize>=(0..blocks.len()).collect();
        let mut rng=s^0x9e3779b97f4a7c15;
        for i in (1..order.len()).rev(){
            rng=rng.wrapping_mul(6364136223846793005).wrapping_add(1);
            order.swap(i,((rng>>32)as usize)%(i+1));
        }
        let fixed_count=blocks.len()*fixed_percent/100;
        for &i in &order[..fixed_count]{blocks[i].fixed=true;}
        let occupied:usize=blocks.iter().map(|b|b.cells.len()).sum();
        let pieces=blocks.len();
        let root=State::new(&stage)?;
        let t=Instant::now();
        let r=solve_astar(root.clone(),cap);
        let elapsed_ms=t.elapsed().as_millis();
        let mut shortest=None;
        let mut moves=None;
        match r.status{
            "solved"=>{
                let mut end=root;
                for &a in &r.path{end=end.apply(a).ok_or("invalid exact witness")?;}
                if end.snapshot()["clear"]!=true{return Err("witness did not clear".into());}
                let m=r.path.iter().filter(|a|matches!(a,Action::Move{..})).count();
                shortest=Some(r.path.len());moves=Some(m);
                if m>0&&(r.path.len(),m)>rank{
                    rank=(r.path.len(),m);
                    best=Some(json!({"stage":stage,"path":r.path,"shortest":r.path.len(),"block_moves":m,"seed":s}));
                }
            },
            "limit"|"unsolvable"=>{},
            _=>return Err("unexpected solver status".into()),
        }
        let row=json!({"seed":s,"status":r.status,"shortest":shortest,"block_moves":moves,
            "occupied":occupied,"pieces":pieces,"fixed_pieces":fixed_count,
            "visited":r.visited,"expanded":r.expanded,"elapsed_ms":elapsed_ms});
        eprintln!("{}",row);
        rows.push(row);
    }
    println!("{}",serde_json::to_string_pretty(&json!({"cap":cap,"fixed_percent":fixed_percent,
        "elapsed_ms":start.elapsed().as_millis(),"groups":[{"n":n,"target_percent":percent,
        "rows":rows,"best":best}]}))?);
    Ok(())
}

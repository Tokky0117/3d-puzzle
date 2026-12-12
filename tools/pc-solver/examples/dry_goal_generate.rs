use puzzle_pc::{dense_candidate,dry_goal_scan,solve_astar_with_witness,State,Stage,Action};
use serde_json::{json,Value};
use std::time::Instant;

// Generation heuristic: preserve a large connected region of the board
// when marking fixed blocks. Treat movable cells as traversable here;
// actual ball reachability is measured by the exact goal scan.
fn relaxed_component(stage:&Stage)->(usize,bool){
    let n=stage.n;
    let mut blocked=vec![false;n*n];
    for b in &stage.layers[0].blocks{
        if b.fixed{for &[x,y] in &b.cells{blocked[y*n+x]=true;}}
    }
    let start=stage.start[1]*n+stage.start[0];
    let mut seen=vec![false;n*n];seen[start]=true;
    let mut q=std::collections::VecDeque::from([start]);
    let mut count=0;let mut opposite=false;
    while let Some(p)=q.pop_front(){
        count+=1;let x=p%n;let y=p/n;opposite|=y==0;
        for t in [if x>0{Some(p-1)}else{None},if x+1<n{Some(p+1)}else{None},
            if y>0{Some(p-n)}else{None},if y+1<n{Some(p+n)}else{None}].into_iter().flatten(){
            if !seen[t]&&!blocked[t]{seen[t]=true;q.push_back(t);}
        }
    }
    (count,opposite)
}

fn set_fixed(stage:&mut Stage,order:&[usize],target:usize,connected:bool)->usize{
    let mut count=0;
    for &i in order{
        if count==target{break;}
        stage.layers[0].blocks[i].fixed=true;
        if connected{
            let (cells,opposite)=relaxed_component(stage);
            if cells*2<stage.n*stage.n||!opposite{
                stage.layers[0].blocks[i].fixed=false;continue;
            }
        }
        count+=1;
    }
    count
}

fn main()->Result<(),Box<dyn std::error::Error>>{
    let a:Vec<_>=std::env::args().collect();
    if !(7..=8).contains(&a.len())||a.get(7).is_some_and(|x|x!="connected"){return Err("dry_goal_generate N PERCENT FIXED_PERCENT SEED ATTEMPTS CAP [connected]".into());}
    let connected=a.len()==8;
    let n:usize=a[1].parse()?;
    let pct:usize=a[2].parse()?;
    let fixed:usize=a[3].parse()?;
    let seed:u64=a[4].parse()?;
    let attempts:usize=a[5].parse()?;
    let cap:usize=a[6].parse()?;
    if fixed>100||attempts==0||cap==0{return Err("invalid scan arguments".into());}
    let mut rows=Vec::new();let mut best:Option<Value>=None;
    let mut rank=(0,0);let start=Instant::now();
    for i in 0..attempts{
        let s=seed.wrapping_add(i as u64);
        let mut stage=dense_candidate(n,pct,s)?;
        let blocks=&mut stage.layers[0].blocks;
        let mut order:Vec<usize>=(0..blocks.len()).collect();
        let mut rng=s^0x9e3779b97f4a7c15;
        for j in (1..order.len()).rev(){
            rng=rng.wrapping_mul(6364136223846793005).wrapping_add(1);
            order.swap(j,((rng>>32)as usize)%(j+1));
        }
        let target=blocks.len()*fixed/100;
        let fixed_count=set_fixed(&mut stage,&order,target,connected);
        let t=Instant::now();
        let mut scan=dry_goal_scan(&stage,cap)?;
        scan["seed"]=json!(s);scan["elapsed_ms"]=json!(t.elapsed().as_millis());
        scan["fixed_pieces"]=json!(fixed_count);
        if let Some(b)=scan.get_mut("best").filter(|b|!b.is_null()){
            b["seed"]=json!(s);
            let score=(b["shortest"].as_u64().unwrap(),b["block_moves"].as_u64().unwrap());
            if score>rank{rank=score;best=Some(b.clone());}
        }
        eprintln!("{}",json!({"seed":s,"status":scan["status"],"visited":scan["visited"],
            "reachable_goals":scan["reachable_goals"],"best_shortest":scan["best"]["shortest"],"elapsed_ms":scan["elapsed_ms"]}));
        rows.push(scan);
    }
    let mut astar_check=Value::Null;
    if let Some(b)=&best{
        let stage:Stage=serde_json::from_value(b["stage"].clone())?;
        let path:Vec<Action>=serde_json::from_value(b["path"].clone())?;
        let r=solve_astar_with_witness(State::new(&stage)?,cap,&path);
        if r.status=="solved"&&r.path.len()!=path.len(){return Err("independent A-star optimum mismatch".into());}
        astar_check=json!({"status":r.status,"shortest":if r.status=="solved"{Some(r.path.len())}else{None},"visited":r.visited});
    }
    println!("{}",serde_json::to_string_pretty(&json!({"cap":cap,"fixed_percent":fixed,"connected":connected,"astar_check":astar_check,
        "elapsed_ms":start.elapsed().as_millis(),"groups":[{"n":n,"target_percent":pct,"rows":rows,"best":best}]}))?);
    Ok(())
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn connected_placement_preserves_relaxed_region(){
        for seed in 32000..32008{
            let mut stage=dense_candidate(12,85,seed).unwrap();
            let order:Vec<_>=(0..stage.layers[0].blocks.len()).collect();
            let count=set_fixed(&mut stage,&order,order.len()*55/100,true);
            assert!(count<=order.len()*55/100);
            assert_eq!(count,stage.layers[0].blocks.iter().filter(|b|b.fixed).count());
            let (cells,opposite)=relaxed_component(&stage);
            assert!(cells>=72&&opposite);
        }
    }
}

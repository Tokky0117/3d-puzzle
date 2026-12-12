use puzzle_pc::{dense_candidate,solve_astar,Action,State};
use serde_json::{json,Value};
use std::time::Instant;

// Rank possible exits by a relaxed route through free cells and movable pieces.
// This is a generation heuristic only; it never replaces exact A* proof.
fn guided_goal(stage:&puzzle_pc::Stage,seed:u64)->Option<puzzle_pc::Point>{
    let n=stage.n;
    let mut cell=vec![0usize;n*n];
    for (i,b) in stage.layers[0].blocks.iter().enumerate(){
        for &[x,y] in &b.cells{cell[y*n+x]=if b.fixed{usize::MAX}else{i+1};}
    }
    let start=stage.start[1]*n+stage.start[0];
    let mut dist=vec![usize::MAX;n*n];
    let mut q=std::collections::VecDeque::new();
    dist[start]=0;q.push_back(start);
    while let Some(p)=q.pop_front(){
        let x=p%n;let y=p/n;
        let ns=[if x>0{Some(p-1)}else{None},
            if x+1<n{Some(p+1)}else{None},
            if y>0{Some(p-n)}else{None},
            if y+1<n{Some(p+n)}else{None}];
        for t in ns.into_iter().flatten(){
            if cell[t]==usize::MAX{continue;}
            let w=usize::from(cell[t]!=0&&cell[t]!=cell[p]);
            let d=dist[p]+w;
            if d<dist[t]{dist[t]=d;if w==0{q.push_front(t);}else{q.push_back(t);}}
        }
    }
    let mut goals:Vec<_>=(0..n*n).filter(|&p|p!=start&&dist[p]!=usize::MAX).collect();
    goals.sort_unstable_by_key(|&p|std::cmp::Reverse((dist[p],
        (p%n).abs_diff(stage.start[0])+(p/n).abs_diff(stage.start[1]),p)));
    if goals.is_empty(){return None;}
    let p=goals[(seed as usize)%goals.len().min(8)];
    Some([p%n,p/n])
}

fn main()->Result<(),Box<dyn std::error::Error>>{
    let a:Vec<_>=std::env::args().collect();
    if !(7..=8).contains(&a.len())||a.get(7).is_some_and(|s|s!="guided"){return Err("dry_scan N PERCENT FIXED_PERCENT SEED ATTEMPTS CAP [guided]".into());}
    let guided=a.len()==8;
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
        let chosen=if guided{guided_goal(&stage,s)}else{None};
        if let Some(p)=chosen{stage.layers[0].holes=vec![p];}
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
            "occupied":occupied,"pieces":pieces,"fixed_pieces":fixed_count,"guided_goal":chosen,
            "visited":r.visited,"expanded":r.expanded,"elapsed_ms":elapsed_ms});
        eprintln!("{}",row);
        rows.push(row);
    }
    println!("{}",serde_json::to_string_pretty(&json!({"cap":cap,"fixed_percent":fixed_percent,
        "guided":guided,"elapsed_ms":start.elapsed().as_millis(),"groups":[{"n":n,"target_percent":percent,
        "rows":rows,"best":best}]}))?);
    Ok(())
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn guided_exit_avoids_fixed_cells_and_start(){
        for seed in 30000..30012{
            let mut s=dense_candidate(12,80,seed).unwrap();
            for (i,b) in s.layers[0].blocks.iter_mut().enumerate(){b.fixed=i%2==0;}
            if let Some(p)=guided_goal(&s,seed){
                assert_ne!(p,s.start);
                assert!(!s.layers[0].blocks.iter().any(|b|b.fixed&&b.cells.contains(&p)));
                s.layers[0].holes=vec![p];
                assert!(State::new(&s).is_ok());
            }
        }
    }
}

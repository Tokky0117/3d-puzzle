// PC-only generator and exact necessity audit. All search is global.
use puzzle_pc::{Action,Block,Stage,State,Solution,dense_candidate,dense_candidate_at,solve_astar,solve_without_rise,audit_shortest_strict,solve_astar_with_witness,relaxed_no_rise,dry_goal_scan};
use std::collections::HashSet;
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
    if !(2..=12).contains(&n)||!(2..=3).contains(&depth)||!(50..=95).contains(&pct)||fixed>100||attempts==0||cap==0||min==0||proof_cap<cap{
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
// Guided candidates preserve a proven puzzle as a starting point, not as
// a proof. All candidates are searched globally again. Expanding by an even
// number of cells preserves the old rotation center; outer-ring pieces
// are randomized rather than sealing off the old puzzle with a fixed wall.
fn guided_variant(base:&Stage,base_path:&[Action],n:usize,depth:usize,pct:usize,seed:u64,controlled_ring:bool)->Result<(Stage,Vec<Action>),String>{
    let mut rng=seed^0xc96c5795d7870f42;
    let mut s=base.clone();let pad=(n-base.n)/2;
    let mut path=base_path.to_vec();
    s.name=format!("guided-{}-{n}-{depth}-{seed}",base.name);
    if pad>0{
        s.n=n;s.start=[base.start[0]+pad,base.start[1]+pad];
        for l in &mut s.layers{
            for p in &mut l.holes{p[0]+=pad;p[1]+=pad;}
            for b in &mut l.blocks{for p in &mut b.cells{p[0]+=pad;p[1]+=pad;}}
            let mut ring:Vec<[usize;2]>=(0..n*n).map(|i|[i%n,i/n]).filter(|p|
                p[0]<pad||p[0]>=n-pad||p[1]<pad||p[1]>=n-pad).collect();
            for i in (1..ring.len()).rev(){let j=next(&mut rng,i+1);ring.swap(i,j);}
            let occupied:usize=l.blocks.iter().map(|b|b.cells.len()).sum();
            let add=(n*n*pct/100).saturating_sub(occupied).min(ring.len());
            if controlled_ring{
                // Start from a densely blocked but not sealed ring. Allow at
                // least one empty cell and movable ring piece on every layer.
                // Vary openings and mobility, then reject artificial padding
                // unless a globally shortest witness uses the expansion.
                let gaps=1+next(&mut rng,3);
                let count=add.max(ring.len().saturating_sub(gaps)).min(ring.len()-1);
                for (i,&p) in ring[..count].iter().enumerate(){
                    l.blocks.push(Block{fixed:i!=0&&next(&mut rng,5)!=0,cells:vec![p]});
                }
            }else{
                for &p in &ring[..add]{l.blocks.push(Block{fixed:next(&mut rng,3)!=0,cells:vec![p]});}
            }
        }
        for a in &mut path{if let Action::Insert{p,..}=a{p[0]+=pad;p[1]+=pad;}}
    }else if depth==base.layers.len()||seed%2==0{
        // One local edit: toggle mobility, shift a piece, or shift a hole.
        // State::new rejects overlaps, invalid starts, and unstable geometry.
        let z=next(&mut rng,s.layers.len());
        let l=&mut s.layers[z];
        match next(&mut rng,3){
            0 if !l.blocks.is_empty()=>{let i=next(&mut rng,l.blocks.len());l.blocks[i].fixed=!l.blocks[i].fixed;},
            1 if !l.blocks.is_empty()=>{
                let i=next(&mut rng,l.blocks.len());let [dx,dy]=[[0i32,-1],[1,0],[0,1],[-1,0]][next(&mut rng,4)];
                let moved:Vec<_>=l.blocks[i].cells.iter().map(|p|[p[0] as i32+dx,p[1] as i32+dy]).collect();
                if moved.iter().all(|p|p.iter().all(|&v|v>=0&&v<n as i32)){
                    l.blocks[i].cells=moved.into_iter().map(|p|[p[0]as usize,p[1]as usize]).collect();
                }
            },
            _=>{let i=next(&mut rng,l.holes.len());l.holes[i]=[next(&mut rng,n),next(&mut rng,n)];}
        }
    }
    if depth>base.layers.len(){
        // Reserve the original solution's exit in the first added layer.
        // This is only a generation hint, not a restriction on entrance.
        let mut t=State::new(base)?;
        for &a in base_path{t=t.apply(a).ok_or("invalid source witness")?;}
        if t.snapshot()["clear"]!=true{return Err("source witness did not clear".into());}
        let p:[usize;2]=serde_json::from_value(t.snapshot()["ball"]["p"].clone()).map_err(|e|e.to_string())?;
        for z in base.layers.len()..depth{
            let arrival=if z==base.layers.len(){Some([p[0]+pad,p[1]+pad])}else{None};
            let mut l=dense_candidate_at(n,pct,seed.wrapping_add(z as u64*100003),arrival)?.layers.remove(0);
            for b in &mut l.blocks{b.fixed=next(&mut rng,3)==0;}
            s.layers.push(l);
        }
    }
    Ok((s,path))
}
fn guided(base:&Stage,path:&[Action],n:usize,depth:usize,pct:usize,seed:u64,attempts:usize,cap:usize,proof_cap:usize,min:usize,controlled_ring:bool)->Result<Value,String>{
    if !base.water_enabled||n<base.n||n>12||(n-base.n)%2!=0||depth<base.layers.len()||depth>3||!(50..=95).contains(&pct)||attempts==0||cap==0||proof_cap<cap||min==0{return Err("invalid guided generation arguments".into());}
    let now=Instant::now();
    let mut seen=HashSet::new();
    let mut original=base.clone();original.name.clear();
    seen.insert(serde_json::to_string(&original).map_err(|e|e.to_string())?);
    let(mut invalid,mut duplicate,mut hint_pass,mut hint_fail,mut dry_solved,mut dry_limit,mut full_limit,mut unsolvable,mut short,mut rise_solved,mut rise_limit)=(0,0,0,0,0,0,0,0,0,0,0);
    let mut pending=Vec::new();let mut limited_seeds=Vec::new();let mut ring_unused=0;
    for i in 0..attempts{
        let seed=seed.wrapping_add(i as u64);
        let (stage,hint)=guided_variant(base,path,n,depth,pct,seed,controlled_ring)?;
        let root=match State::new(&stage){Ok(s)=>s,Err(_)=>{invalid+=1;continue;}};
        let mut identity=stage.clone();identity.name.clear();
        if !seen.insert(serde_json::to_string(&identity).map_err(|e|e.to_string())?){duplicate+=1;continue;}
        // Check whether the old route is still legal and reaches the old exit
        // or new layers. A failed hint does not prove impossibility: retain
        // a deterministic subset for full search to avoid excessive bias.
        let mut s=root.clone();let mut rises=0;let mut ok=true;
        for a in hint{
            match s.apply_traced(a,|_,k|{if k=="rise"{rises+=1;}}){Some(t)=>s=t,None=>{ok=false;break;}}
        }
        ok=ok&&rises>0&&(s.snapshot()["clear"]==true||s.snapshot()["ball"]["z"].as_u64().unwrap_or(0)>=base.layers.len() as u64);
        if ok{hint_pass+=1;}else{hint_fail+=1;if i%4!=0{continue;}}
        let mut dry=stage.clone();dry.water_enabled=false;
        let d=solve_astar(State::new(&dry)?,cap);
        match d.status{"solved"=>{dry_solved+=1;continue;},"limit"=>{dry_limit+=1;limited_seeds.push(seed);continue;},"unsolvable"=>{},_=>unreachable!()}
        let full=solve_astar(root.clone(),cap);
        match full.status{"limit"=>{full_limit+=1;limited_seeds.push(seed);continue;},"unsolvable"=>{unsolvable+=1;continue;},"solved"=>{},_=>unreachable!()}
        if full.path.len()<min{short+=1;continue;}
        let (water,rises)=replay(&stage,&full,false)?;
        if rises==0{rise_solved+=1;continue;}
        // A larger displayed board is not enough: in controlled expansion,
        // require a shortest path to actually use the newly available area.
        let mut ring_used=false;
        if controlled_ring&&n>base.n{
            let pad=(n-base.n)/2;let outside=|p:[usize;2]|p.iter().any(|&v|v<pad||v>=n-pad);
            let mut t=root.clone();
            for &a in &full.path{
                if let Action::Move{z,i,..}=a{
                    if z<base.layers.len()&&i>=base.layers[z].blocks.len(){ring_used=true;}
                }
                t=t.apply_traced(a,|s,_|{
                    let snap=s.snapshot();
                    let z=snap["ball"]["z"].as_u64().unwrap_or(0) as usize;
                    if z<base.layers.len(){
                        let p:[usize;2]=serde_json::from_value(snap["ball"]["p"].clone()).unwrap();
                        if outside(p){ring_used=true;}
                    }
                }).ok_or("invalid expansion witness")?;
            }
            if !ring_used{ring_unused+=1;continue;}
        }
        let restricted=solve_without_rise(root,proof_cap);
        match restricted.status{"solved"=>{rise_solved+=1;continue;},"limit"=>{rise_limit+=1;},"unsolvable"=>{},_=>unreachable!()}
        let proven=restricted.status=="unsolvable";
        if water==0||rises==0{return Err("necessity contradicts witness".into());}
        let report=json!({"status":if proven{"candidate"}else{"pending"},"stage":stage,
            "witness":full.path,"shortest":full.path.len(),"water_necessity":"all_solutions",
            "rise_necessity":if proven{"all_solutions"}else{"unknown"},"water_inserts":water,"rises":rises,
            "normal":result(&full),"without_water":result(&d),"without_rise":result(&restricted),
            "seed":seed,"source":base.name,"hint_preserved":ok,"ring_used":ring_used,
            "controlled_ring":controlled_ring});
        if proven{
            let mut out=report;out["attempted"]=json!(i+1);out["pending"]=json!(pending);
            out["elapsed_ms"]=json!(now.elapsed().as_millis());return Ok(out);
        }else{pending.push(report);}
    }
    Ok(json!({"status":"no-candidate","attempted":attempts,"invalid":invalid,"duplicate":duplicate,
        "hint_pass":hint_pass,"hint_fail":hint_fail,"ring_unused":ring_unused,"dry_solved":dry_solved,"dry_limit":dry_limit,
        "full_limit":full_limit,"unsolvable":unsolvable,"short":short,"rise_solved":rise_solved,"rise_limit":rise_limit,
        "pending":pending,"limited_seeds":limited_seeds,"elapsed_ms":now.elapsed().as_millis()}))
}
// Append exactly one layer to a verified source. A local solution is a
// generation hint only: require a complete replay before bounding global A*.
fn extend_one(base:&Stage,prefix:&[Action],pct:usize,seed:u64,attempts:usize,cap:usize,proof_cap:usize,min:usize,core_size:Option<usize>,replacement:Option<([usize;2],puzzle_pc::Layer)>,freeze_unused:bool)->Result<Value,String>{
    if !base.water_enabled||base.layers.len()>=3||!(50..=95).contains(&pct)||attempts==0||cap==0||proof_cap<cap||min==0{return Err("invalid extension arguments".into());}
    let started=Instant::now();let n=base.n;let z=base.layers.len();
    let arrival:[usize;2]=if let Some((p,_))=&replacement{*p}else{
        let mut end=State::new(base)?;
        for &a in prefix{end=end.apply(a).ok_or("illegal source witness")?;}
        let snap=end.snapshot();
        if snap["clear"]!=true{return Err("source witness must clear".into());}
        serde_json::from_value(snap["ball"]["p"].clone()).map_err(|e|e.to_string())?
    };
    let(mut prefix_fail,mut local_fail,mut replay_fail,mut short,mut dry_solved,mut dry_limit,mut full_limit,mut rise_limit,mut rise_solved,mut quality_fail,mut quality_limit)=(0,0,0,0,0,0,0,0,0,0,0);
    let mut witness_only=Vec::new();let mut pending=Vec::new();let mut unused_outer=0;let mut hole_trials=0;
    for i in 0..attempts{
        let seed=seed.wrapping_add(i as u64);
        let mut rng=seed^0xa0761d6478bd642f;
        let mut stage=base.clone();
        stage.name=format!("wet-extend-{n}-{}layer-{seed}",z+1);
        let mut layer=dense_candidate_at(n,pct,seed,Some(arrival))?.layers.remove(0);
        for b in &mut layer.blocks{b.fixed=next(&mut rng,3)==0;}
        if let Some((_,old_lower))=&replacement{
            // Retain the old occupancy on every rotated upper-hole position.
            // This preserves the initial geometric fall gate, not water
            // dynamics; full prefix replay is still mandatory.
            let mut must_free=HashSet::from([arrival]);let mut must_cover=HashSet::new();
            for &h in &base.layers[z-1].holes{
                let mut p=h;
                for _ in 0..4{
                    if old_lower.blocks.iter().any(|b|b.cells.contains(&p)){must_cover.insert(p);}
                    else{must_free.insert(p);}
                    p=[n-1-p[1],p[0]];
                }
            }
            if must_cover.contains(&arrival){prefix_fail+=1;continue;}
            layer.blocks.retain(|b|!b.cells.iter().any(|p|must_free.contains(p)));
            // Deterministic insertion order; HashSet iteration is randomized.
            let mut cover:Vec<_>=must_cover.into_iter().collect();cover.sort_unstable();
            for p in cover{
                if !layer.blocks.iter().any(|b|b.cells.contains(&p)){
                    layer.blocks.push(Block{fixed:true,cells:vec![p]});
                }
            }
        }
        stage.layers.push(layer);
        // A dry first-contact scan is only a proposal for the new exit.
        // Actual wet arrival, witness and all global proofs are checked below.
        let mut preferred=None;let mut guided_holes=Vec::new();
        if core_size.is_some(){
            // A temporarily covered hole cannot clear before the prefix ends.
            // Use the actual stable arrival after real wet settling to propose
            // an exit, rather than assuming the first fall cell is stable.
            let mut proposal_start=arrival;
            if replacement.is_some(){
                let Some(covered)=stage.layers[z].blocks.iter().find(|b|b.fixed).map(|b|b.cells[0]) else{prefix_fail+=1;continue;};
                let old=stage.layers[z].holes.clone();stage.layers[z].holes=vec![covered];
                let state=State::new(&stage);
                stage.layers[z].holes=old;
                let Ok(mut t)=state else{prefix_fail+=1;continue;};
                let mut ok=true;
                for &a in prefix{if let Some(next)=t.apply(a){t=next;}else{ok=false;break;}}
                let snap=t.snapshot();
                if !ok||snap["clear"]==true||snap["ball"]["z"].as_u64()!=Some(z as u64){prefix_fail+=1;continue;}
                proposal_start=serde_json::from_value(snap["ball"]["p"].clone()).map_err(|e|e.to_string())?;
            }
            let mut local=Stage{name:"exit-proposal".into(),n,start:proposal_start,
                layers:vec![stage.layers[z].clone()],water_enabled:false};
            // A covered placeholder prevents the random exit from making
            // the otherwise stable arrival invalid. First-contact BFS chooses
            // actual reachable goals, including outer-ring contacts.
            if freeze_unused{
                if let Some(b)=local.layers[0].blocks.iter().find(|b|b.fixed){
                    let p=b.cells[0];local.layers[0].holes=vec![p];
                }
            }
            if State::new(&local).is_ok(){
                let scan=dry_goal_scan(&local,cap.min(if freeze_unused{500_000}else{200_000}))?;
                if freeze_unused{
                    let core=core_size.unwrap();let pad=(n-core)/2;
                    let mut ranked=Vec::new();
                    for c in scan["cells"].as_array().unwrap(){
                        let p:[usize;2]=serde_json::from_value(c["goal"].clone()).map_err(|e|e.to_string())?;
                        let moves=c["block_moves"].as_u64().unwrap() as usize;
                        let depth=c["shortest"].as_u64().unwrap() as usize;
                        if moves>=3&&prefix.len()+depth>=min&&p.iter().any(|&v|v<pad||v>=n-pad){
                            ranked.push((depth,moves,p));
                        }
                    }
                    ranked.sort_unstable_by(|a,b|b.cmp(a));
                    guided_holes.extend(ranked.into_iter().take(4).map(|(_,_,p)|p));
                }
                if let Some(h)=scan["best"]["stage"]["layers"][0]["holes"][0].as_array(){
                    if h.len()==2{
                        preferred=Some([h[0].as_u64().unwrap() as usize,h[1].as_u64().unwrap() as usize]);
                    }
                }
            }
        }
        // Reuse the same packing for several exit holes on a large floor.
        // A local solution is only a hint; pick the longest verified one,
        // and perform the same full-state proof as before.
        let original_hole=stage.layers[z].holes[0];
        let mut holes=vec![original_hole];
        if let Some(p)=preferred{if p!=original_hole{holes.push(p);}}
        for p in guided_holes{if !holes.contains(&p){holes.push(p);}}
        if core_size.is_some(){
            let mut options:Vec<_>=(0..n*n).map(|i|[i%n,i/n])
                .filter(|&p|p!=arrival&&p!=original_hole).collect();
            for j in (1..options.len()).rev(){let k=next(&mut rng,j+1);options.swap(j,k);}
            options.sort_by_key(|p|std::cmp::Reverse(p[0].abs_diff(arrival[0])+p[1].abs_diff(arrival[1])));
            for p in options.into_iter().take(3){if !holes.contains(&p){holes.push(p);}}
        }
        let mut best:Option<(Stage,State,Vec<Action>,usize,usize)>=None;
        for hole in holes{
            hole_trials+=1;
            stage.layers[z].holes=vec![hole];
            let root=match State::new(&stage){Ok(s)=>s,Err(_)=>{prefix_fail+=1;continue;}};
            let mut s=root.clone();let mut ok=true;
            for &a in prefix{if let Some(t)=s.apply(a){s=t;}else{ok=false;break;}}
            let snap=s.snapshot();
            if !ok||snap["clear"]==true||snap["ball"]["z"].as_u64()!=Some(z as u64){prefix_fail+=1;continue;}
            let local=Stage{name:"suffix-hint".into(),n,
                start:serde_json::from_value(snap["ball"]["p"].clone()).map_err(|e|e.to_string())?,
                layers:vec![serde_json::from_value(snap["layers"][z].clone()).map_err(|e|e.to_string())?],water_enabled:false};
            let local_root=match State::new(&local){Ok(t)=>t,Err(_)=>{local_fail+=1;continue;}};
            let suffix=solve_astar(local_root,if core_size.is_some(){300_000}else{100_000});
            if suffix.status!="solved"{local_fail+=1;continue;}
            let mut witness=prefix.to_vec();
            witness.extend(suffix.path.into_iter().map(|a|match a{
                Action::Move{i,d,..}=>Action::Move{z,i,d},Action::Rotate{d,..}=>Action::Rotate{z,d},Action::Insert{..}=>unreachable!()
            }));
            let candidate_solution=Solution{status:"solved",path:witness.clone(),visited:0,expanded:0};
            let (water,rises)=match replay(&stage,&candidate_solution,false){
                Ok((w,r)) if w>0&&r>0=>(w,r),_=>{replay_fail+=1;continue;}
            };
            if witness.len()<min{short+=1;continue;}
            // In the guided generator, avoid spending a full proof on a
            // witness that already fails the required outer-use criterion.
            // The chosen shortest witness will be checked again below.
            if freeze_unused{
                let pad=(n-core_size.unwrap())/2;let mut outside=false;let mut moves=0;
                let mut t=root.clone();
                for &a in &witness{
                    if matches!(a,Action::Move{z:zz,..} if zz==z){moves+=1;}
                    t=t.apply_traced(a,|f,_|{
                        let snap=f.snapshot();
                        if snap["ball"]["z"].as_u64()==Some(z as u64){
                            let p:[usize;2]=serde_json::from_value(snap["ball"]["p"].clone()).unwrap();
                            if p.iter().any(|&v|v<pad||v>=n-pad){outside=true;}
                        }
                    }).ok_or("invalid guided witness")?;
                }
                if !outside||moves<3{unused_outer+=1;continue;}
            }
            if best.as_ref().is_none_or(|b|witness.len()>b.2.len()){
                best=Some((stage.clone(),root,witness,water,rises));
            }
        }
        let Some((mut stage,mut root,witness,water,rises))=best else{continue;};
        let mut frozen_by_layer=vec![0;stage.layers.len()];
        if freeze_unused{
            for (zz,layer) in stage.layers.iter_mut().enumerate(){
                let moved:HashSet<_>=witness.iter().filter_map(|a|match *a{Action::Move{z,i,..} if z==zz=>Some(i),_=>None}).collect();
                for (i,b) in layer.blocks.iter_mut().enumerate(){
                    if !b.fixed&&!moved.contains(&i){b.fixed=true;frozen_by_layer[zz]+=1;}
                }
            }
            stage.name.push_str("-freeze-all-unused");
            if replay(&stage,&Solution{status:"solved",path:witness.clone(),visited:0,expanded:0},false)?!=(water,rises){
                return Err("frozen stage changed witness physics".into());
            }
            root=State::new(&stage)?;
        }
        let mut dry=stage.clone();dry.water_enabled=false;
        let d=solve_astar(State::new(&dry)?,cap);
        match d.status{"solved"=>{dry_solved+=1;continue;},"limit"=>{dry_limit+=1;continue;},"unsolvable"=>{},_=>unreachable!()}
        let full=if freeze_unused{puzzle_pc::solve_astar_with_witness_window(root.clone(),cap,&witness).solution}else{solve_astar_with_witness(root.clone(),cap,&witness)};
        if full.status!="solved"{
            full_limit+=1;
            witness_only.push(json!({"stage":stage,"witness":witness,"verifiedMoves":witness.len(),"shortest":null,
                "normal":result(&full),"without_water":result(&d),"seed":seed,"water_inserts":water,"rises":rises,"frozen_by_layer":frozen_by_layer}));
            continue;
        }
        if full.path.len()<min{short+=1;continue;}
        let (water,rises)=replay(&stage,&full,false)?;
        if rises==0{rise_solved+=1;continue;}
        if let Some(core)=core_size{
            // At least the appended floor must be a genuinely larger puzzle.
            // Reject a witness which never moves the ball outside the old
            // center and never translates three blocks on the added floor.
            let pad=(n-core)/2;let mut outside=false;let mut moves=0;
            let mut t=root.clone();
            for &a in &full.path{
                if matches!(a,Action::Move{z:zz,..} if zz==z){moves+=1;}
                t=t.apply_traced(a,|s,_|{
                    let snap=s.snapshot();
                    if snap["ball"]["z"].as_u64()==Some(z as u64){
                        let p:[usize;2]=serde_json::from_value(snap["ball"]["p"].clone()).unwrap();
                        if p.iter().any(|&v|v<pad||v>=n-pad){outside=true;}
                    }
                }).ok_or("invalid large-floor witness")?;
            }
            if !outside||moves<3{unused_outer+=1;continue;}
        }
        let relaxation=relaxed_no_rise(&stage,proof_cap.min(200_000))?;
        let restricted=if relaxation["status"]=="unsolvable"{
            let visited=relaxation["layers"].as_array().unwrap().iter().map(|r|r["visited"].as_u64().unwrap() as usize).sum();
            let expanded=relaxation["layers"].as_array().unwrap().iter().map(|r|r["expanded"].as_u64().unwrap() as usize).sum();
            Solution{status:"unsolvable",path:vec![],visited,expanded}
        }else{solve_without_rise(root.clone(),proof_cap)};
        if restricted.status=="solved"{rise_solved+=1;continue;}
        if restricted.status=="limit"{rise_limit+=1;}
        let strict=audit_shortest_strict(root,full.path.len(),if freeze_unused{proof_cap}else{cap});
        if strict.status=="counterexample"{quality_fail+=1;continue;}
        if strict.status!="pass"{quality_limit+=1;}
        let proven=restricted.status=="unsolvable"&&strict.status=="pass";
        let report=json!({"status":if proven{"candidate"}else{"pending"},"stage":stage,"witness":full.path,
            "shortest":full.path.len(),"water_necessity":"all_solutions",
            "rise_necessity":if restricted.status=="unsolvable"{"all_solutions"}else{"unknown"},
            "water_inserts":water,"rises":rises,"normal":result(&full),"without_water":result(&d),
            "without_rise":result(&restricted),"strict_audit":strict,"seed":seed,"source":base.name,
            "initial_witness_moves":witness.len(),"core_size":core_size,"hole_trials":hole_trials,"replacement":replacement.is_some(),"frozen_by_layer":frozen_by_layer,"freeze_unused":freeze_unused,
            "rise_proof":if relaxation["status"]=="unsolvable"{"relaxed-no-rise-v1"}else{"global-astar"},"relaxation":relaxation});
        if proven{
            let mut out=report;out["attempted"]=json!(i+1);out["elapsed_ms"]=json!(started.elapsed().as_millis());
            out["witness_only"]=json!(witness_only);out["pending"]=json!(pending);return Ok(out);
        }
        pending.push(report);
    }
    Ok(json!({"status":"no-candidate","attempted":attempts,"prefix_fail":prefix_fail,"local_fail":local_fail,
        "replay_fail":replay_fail,"short":short,"dry_solved":dry_solved,"dry_limit":dry_limit,"full_limit":full_limit,
        "rise_limit":rise_limit,"rise_solved":rise_solved,"quality_fail":quality_fail,"quality_limit":quality_limit,
        "witness_only":witness_only,"pending":pending,"unused_outer":unused_outer,"hole_trials":hole_trials,"core_size":core_size,"freeze_unused":freeze_unused,"elapsed_ms":started.elapsed().as_millis()}))
}
// A deliberately limited construction benchmark: preserve the small wet
// core with fixed outer cells, then add a genuinely larger dense floor.
// This is not counted as a fully large wet puzzle in every layer.
fn pad_core(base:&Stage,path:&[Action],n:usize)->Result<(Stage,Vec<Action>),String>{
    if n<=base.n||n>12||(n-base.n)%2!=0{return Err("core expansion needs a larger even-centered board".into());}
    let pad=(n-base.n)/2;let mut s=base.clone();
    s.n=n;s.start=[base.start[0]+pad,base.start[1]+pad];
    s.name=format!("padded-core-{}-{n}",base.name);
    for l in &mut s.layers{
        for p in &mut l.holes{p[0]+=pad;p[1]+=pad;}
        for b in &mut l.blocks{for p in &mut b.cells{p[0]+=pad;p[1]+=pad;}}
        for y in 0..n{for x in 0..n{
            if x<pad||x>=n-pad||y<pad||y>=n-pad{
                l.blocks.push(Block{fixed:true,cells:vec![[x,y]]});
            }
        }}
    }
    let mut hint=path.to_vec();
    for a in &mut hint{if let Action::Insert{p,..}=a{p[0]+=pad;p[1]+=pad;}}
    let solution=Solution{status:"solved",path:hint.clone(),visited:0,expanded:0};
    replay(&s,&solution,false)?;
    Ok((s,hint))
}
// Expand the playable region of an already globally proven large-board
// bridge puzzle. Only mutate original fixed singleton border pieces;
// never relabel unchanged padding as playable space.
fn outer_usage(stage:&Stage,path:&[Action],core:usize)->Result<Vec<usize>,String>{
    let n=stage.n;let pad=(n-core)/2;
    let outside=|p:[usize;2]|p.iter().any(|&v|v<pad||v>=n-pad);
    let mut used=vec![false;stage.layers.len()];
    let mut s=State::new(stage)?;
    for &a in path{
        s=s.apply_traced(a,|t,_|{
            let snap=t.snapshot();
            let z=snap["ball"]["z"].as_u64().unwrap() as usize;
            let p:[usize;2]=serde_json::from_value(snap["ball"]["p"].clone()).unwrap();
            if outside(p){used[z]=true;}
        }).ok_or("illegal outer-use witness")?;
    }
    if s.snapshot()["clear"]!=true{return Err("outer-use witness did not clear".into());}
    Ok(used.iter().enumerate().filter_map(|(z,&v)|v.then_some(z)).collect())
}
fn open_core(base:&Stage,path:&[Action],core:usize,open_layers:&[usize],seed:u64,attempts:usize,cap:usize,proof_cap:usize,min:usize,relocate:bool)->Result<Value,String>{
    let n=base.n;
    if base.layers.len()>3||!base.water_enabled||core>=n||(n-core)%2!=0||core<2||open_layers.is_empty()||open_layers.iter().any(|&z|z>=base.layers.len()-1)||attempts==0||cap==0||proof_cap<cap||min==0{return Err("invalid open-core arguments".into());}
    let pad=(n-core)/2;let start=Instant::now();
    let outside=|p:[usize;2]|p.iter().any(|&v|v<pad||v>=n-pad);
    let original_usage=outer_usage(base,path,core)?;
    let mut seen=HashSet::new();
    let(mut invalid,mut duplicate,mut dry_solved,mut dry_limit,mut full_limit,mut unsolvable,mut short,mut unused,mut rise_solved,mut rise_limit,mut quality_fail,mut quality_limit)=(0,0,0,0,0,0,0,0,0,0,0,0);
    let mut pending=Vec::new();let mut witness_only=Vec::new();
    let mut original=base.clone();original.name.clear();seen.insert(serde_json::to_string(&original).map_err(|e|e.to_string())?);
    for i in 0..attempts{
        let seed=seed.wrapping_add(i as u64);let mut rng=seed^0xe7037ed1a0b428db;
        let mut stage=base.clone();stage.name=format!("wet-{}-{n}-{seed}",if relocate{"outer-hole"}else{"open"});
        // Single-cell openings next to the original core; choose one or two
        // per requested layer. Some variants retain a movable piece instead.
        // Keep the order of every surviving piece for deterministic replay.
        let mut index_maps:Vec<Vec<Option<usize>>>=stage.layers.iter().map(|l|(0..l.blocks.len()).map(Some).collect()).collect();
        // In the relocation variant, shift each chosen hole onto the border
        // and reserve one compatible landing cell on the next floor.
        // Coordinates are initial floor coordinates; the actual orientations
        // and trajectory are always determined by the full solver.
        let mut forced:Vec<HashSet<usize>>=vec![HashSet::new();stage.layers.len()];
        let mut relocated=0;
        if relocate{
            for &z in open_layers{
                let old=stage.layers[z].holes[0];
                let mut options:Vec<_>=stage.layers[z].blocks.iter().enumerate().filter_map(|(j,b)|{
                    if !b.fixed||b.cells.len()!=1{return None;}
                    let p=b.cells[0];
                    (outside(p)&&p[0].abs_diff(old[0])+p[1].abs_diff(old[1])==1).then_some((j,p))
                }).collect();
                if options.is_empty(){continue;}
                let (j,p)=options.swap_remove(next(&mut rng,options.len()));
                stage.layers[z].holes[0]=p;
                forced[z].insert(j);relocated+=1;
                let mut q=p;let mut land=Vec::new();
                for _ in 0..4{
                    let covering=stage.layers[z+1].blocks.iter().enumerate().find(|(_,b)|b.cells.contains(&q));
                    match covering{
                        None=>land.push((q,None)),
                        Some((i,b)) if !b.fixed=>land.push((q,None)),
                        Some((i,b)) if b.cells.len()==1&&outside(q)=>land.push((q,Some(i))),
                        _=>{}
                    }
                    q=[n-1-q[1],q[0]];
                }
                if !land.is_empty(){
                    let (_,remove)=land[next(&mut rng,land.len())];
                    if let Some(i)=remove{forced[z+1].insert(i);}
                }
            }
            if relocated!=open_layers.len(){invalid+=1;continue;}
        }
        for z in 0..stage.layers.len(){
            if !open_layers.contains(&z)&&forced[z].is_empty(){continue;}
            let l=&mut stage.layers[z];
            let mut border:Vec<usize>=l.blocks.iter().enumerate().filter_map(|(j,b)|{
                if !b.fixed||b.cells.len()!=1{return None;}
                let [x,y]=b.cells[0];
                let adjacent=((x==pad-1||x==n-pad)&&(pad..n-pad).contains(&y))||
                    ((y==pad-1||y==n-pad)&&(pad..n-pad).contains(&x));
                (outside([x,y])&&adjacent).then_some(j)
            }).collect();
            border.retain(|j|!forced[z].contains(j));
            for j in (1..border.len()).rev(){let k=next(&mut rng,j+1);border.swap(j,k);}
            let count=if open_layers.contains(&z){(1+next(&mut rng,if relocate{3}else{2})).min(border.len())}else{0};
            let mut remove=forced[z].clone();
            for &j in &border[..count]{
                if next(&mut rng,3)==0{l.blocks[j].fixed=false;}else{remove.insert(j);}
            }
            let mut kept=Vec::new();
            for (j,b) in l.blocks.drain(..).enumerate(){
                if remove.contains(&j){index_maps[z][j]=None;}
                else{index_maps[z][j]=Some(kept.len());kept.push(b);}
            }
            l.blocks=kept;
        }
        let root=match State::new(&stage){Ok(s)=>s,Err(_)=>{invalid+=1;continue;}};
        let mut identity=stage.clone();identity.name.clear();
        if !seen.insert(serde_json::to_string(&identity).map_err(|e|e.to_string())?){duplicate+=1;continue;}
        let mut dry=stage.clone();dry.water_enabled=false;
        let d=solve_astar(State::new(&dry)?,cap.min(200_000));
        match d.status{"solved"=>{dry_solved+=1;continue;},"limit"=>{dry_limit+=1;continue;},"unsolvable"=>{},_=>unreachable!()}
        let hint:Option<Vec<Action>>=path.iter().map(|&a|match a{
            Action::Move{z,i,d}=>index_maps[z][i].map(|i|Action::Move{z,i,d}),
            _=>Some(a)
        }).collect();
        let hint=hint.unwrap_or_default();
        let hs=Solution{status:"solved",path:hint.clone(),visited:0,expanded:0};
        let verified=replay(&stage,&hs,false).ok();
        let full=if verified.is_some(){solve_astar_with_witness(root.clone(),cap,&hint)}else{solve_astar(root.clone(),cap)};
        match full.status{
            "limit"=>{
                full_limit+=1;
                if let Some((water,rises))=verified{witness_only.push(json!({"stage":stage,"seed":seed,"witness":hint,"verifiedMoves":hint.len(),"shortest":null,"normal":result(&full),"without_water":result(&d),"water_inserts":water,"rises":rises}));}
                continue;
            },
            "unsolvable"=>{unsolvable+=1;continue;},
            "solved"=>{},_=>unreachable!()
        }
        if full.path.len()<min{short+=1;continue;}
        let usage=outer_usage(&stage,&full.path,core)?;
        // Require the ball itself to enter the outer region on every target
        // floor; using only a border block or water is insufficient.
        if !open_layers.iter().all(|z|usage.contains(z))||!original_usage.iter().all(|z|usage.contains(z)){
            unused+=1;continue;
        }
        let (water,rises)=replay(&stage,&full,false)?;
        if rises==0{rise_solved+=1;continue;}
        // Exhaustion of the over-approximation is a global impossibility
        // certificate; otherwise fall back to the original exact search.
        let relaxation=relaxed_no_rise(&stage,proof_cap.min(200_000))?;
        let restricted=if relaxation["status"]=="unsolvable"{
            let visited=relaxation["layers"].as_array().unwrap().iter().map(|r|r["visited"].as_u64().unwrap() as usize).sum();
            let expanded=relaxation["layers"].as_array().unwrap().iter().map(|r|r["expanded"].as_u64().unwrap() as usize).sum();
            Solution{status:"unsolvable",path:vec![],visited,expanded}
        }else{solve_without_rise(root.clone(),proof_cap)};
        if restricted.status=="solved"{rise_solved+=1;continue;}
        if restricted.status=="limit"{rise_limit+=1;}
        let strict=audit_shortest_strict(root,full.path.len(),cap);
        if strict.status=="counterexample"{quality_fail+=1;continue;}
        if strict.status!="pass"{quality_limit+=1;}
        let proven=restricted.status=="unsolvable"&&strict.status=="pass";
        let report=json!({"status":if proven{"candidate"}else{"pending"},"stage":stage,"witness":full.path,
            "shortest":full.path.len(),"seed":seed,"source":base.name,"core_size":core,"outer_ball_layers":usage,
            "target_outer_layers":open_layers,"relocated_holes":relocate,"water_necessity":"all_solutions","rise_necessity":necessity(&full,&restricted),
            "water_inserts":water,"rises":rises,"normal":result(&full),"without_water":result(&d),"without_rise":result(&restricted),"strict_audit":strict,
            "rise_proof":if relaxation["status"]=="unsolvable"{"relaxed-no-rise-v1"}else{"global-astar"},"relaxation":relaxation});
        if proven{
            let mut out=report;out["attempted"]=json!(i+1);out["elapsed_ms"]=json!(start.elapsed().as_millis());
            out["pending"]=json!(pending);out["witness_only"]=json!(witness_only);return Ok(out);
        }
        pending.push(report);
    }
    Ok(json!({"status":"no-candidate","attempted":attempts,"invalid":invalid,"duplicate":duplicate,
        "dry_solved":dry_solved,"dry_limit":dry_limit,"full_limit":full_limit,"unsolvable":unsolvable,
        "short":short,"unused":unused,"rise_solved":rise_solved,"rise_limit":rise_limit,"quality_fail":quality_fail,
        "quality_limit":quality_limit,"pending":pending,"witness_only":witness_only,"elapsed_ms":start.elapsed().as_millis()}))
}
// Preserve a certified bottom floor instead of discarding it. Open a
// one-cell-wide extension into the newly padded ring, and move the goal there.
// Every mutated board is independently solved and audited.
fn bottom_ring(source:&Stage,path:&[Action],n:usize,attempts:usize,cap:usize,proof_cap:usize,min:usize)->Result<Value,String>{
    if source.layers.len()!=3||!source.water_enabled||n!=source.n+2||attempts==0||cap==0||proof_cap<cap||min==0{return Err("invalid bottom ring arguments".into());}
    let (base,hint)=pad_core(source,path,n)?;
    let z=2;let started=Instant::now();
    // Collect bottom contacts in original floor coordinates, including
    // intermediate frames, not apparent displacement caused by rotations.
    let mut t=State::new(&base)?;let mut turn=0i8;
    let mut contacts=HashSet::new();
    for &a in &hint{
        if let Action::Rotate{z:zz,d}=a{if zz==z{turn=(turn+d).rem_euclid(4);}}
        t=t.apply_traced(a,|f,_|{
            let snap=f.snapshot();
            if snap["ball"]["z"]==z{
                let mut p:[usize;2]=serde_json::from_value(snap["ball"]["p"].clone()).unwrap();
                for _ in 0..turn{p=[p[1],n-1-p[0]];}
                contacts.insert(p);
            }
        }).ok_or("invalid padded witness")?;
    }
    let ring=|p:[usize;2]|p.iter().any(|&v|v==0||v==n-1);
    let dist=|p:[usize;2],q:[usize;2]|p[0].abs_diff(q[0])+p[1].abs_diff(q[1]);
    let mut proposals=Vec::new();let mut dedup=HashSet::new();
    let mut entries:Vec<_>=contacts.into_iter().collect();entries.sort_unstable();
    for p in entries{
        for x in 0..n{for y in 0..n{
            let q=[x,y];if !ring(q)||dist(p,q)!=1{continue;}
            for xx in 0..n{for yy in 0..n{
                let goal=[xx,yy];if !ring(goal)||dist(q,goal)>2{continue;}
                // Route around a corner only if every newly opened cell
                // remains in the ring. Straight extensions suffice here.
                if q[0]!=goal[0]&&q[1]!=goal[1]{continue;}
                let mut open=vec![q];let mut p=q;
                while p!=goal{for j in 0..2{if p[j]<goal[j]{p[j]+=1;break;}if p[j]>goal[j]{p[j]-=1;break;}}open.push(p);}
                if open.iter().any(|&v|!ring(v)){continue;}
                open.sort_unstable();open.dedup();
                if dedup.insert((goal,open.clone())){proposals.push((goal,open));}
            }}
        }}
    }
    proposals.sort_by_key(|(p,c)|(std::cmp::Reverse(c.len()),*p,c.clone()));
    let mut rows=Vec::new();let mut pending=Vec::new();let mut witness_only=Vec::new();
    for (id,(goal,open)) in proposals.iter().take(attempts).enumerate(){
        let mut stage=base.clone();stage.name=format!("wet-bottom-ring-{n}-{id}");
        stage.layers[z].holes=vec![*goal];
        // Remove only padding appended by pad_core; preserve every old
        // piece index, including movable pieces used by the old witness.
        stage.layers[z].blocks.retain(|b|!(b.fixed&&b.cells.len()==1&&open.contains(&b.cells[0])));
        let root=State::new(&stage)?;
        let mut dry=stage.clone();dry.water_enabled=false;
        let d=solve_astar(State::new(&dry)?,cap);
        if d.status!="unsolvable"{rows.push(json!({"id":id,"status":if d.status=="solved"{"dry-solved"}else{"dry-limit"}}));continue;}
        // Reuse as much of the old path as remains legal. If it stops on the
        // bottom, propose a dry local suffix from the actual settled snapshot.
        let mut s=root.clone();let mut w=Vec::new();
        for &a in &hint{
            if s.snapshot()["clear"]==true{break;}
            let Some(next)=s.apply(a)else{break;};s=next;w.push(a);
        }
        let snap=s.snapshot();
        if snap["clear"]!=true&&snap["ball"]["z"]==z{
            let local=Stage{name:"ring-suffix".into(),n,start:serde_json::from_value(snap["ball"]["p"].clone()).map_err(|e|e.to_string())?,
                layers:vec![serde_json::from_value(snap["layers"][z].clone()).map_err(|e|e.to_string())?],water_enabled:false};
            if let Ok(local_root)=State::new(&local){
                let suffix=solve_astar(local_root,cap.min(300_000));
                if suffix.status=="solved"{
                    for a in suffix.path{
                        let a=match a{Action::Move{i,d,..}=>Action::Move{z,i,d},Action::Rotate{d,..}=>Action::Rotate{z,d},Action::Insert{..}=>unreachable!()};
                        if s.snapshot()["clear"]==true{break;}
                        let Some(next)=s.apply(a)else{break;};s=next;w.push(a);
                    }
                }
            }
        }
        let has_witness=s.snapshot()["clear"]==true;
        let full=if has_witness{puzzle_pc::solve_astar_with_witness_window(root.clone(),cap,&w).solution}else{solve_astar(root.clone(),cap)};
        if full.status!="solved"{
            if has_witness{
                let (water,rises)=replay(&stage,&Solution{status:"solved",path:w.clone(),visited:0,expanded:0},false)?;
                witness_only.push(json!({"stage":stage,"seed":id,"witness":w,"verifiedMoves":w.len(),"shortest":null,"water_inserts":water,"rises":rises,"normal":result(&full)}));
            }
            rows.push(json!({"id":id,"status":full.status,"goal":goal,"open":open,"normal":result(&full)}));continue;
        }
        let (water,rises)=replay(&stage,&full,false)?;
        let moves=full.path.iter().filter(|a|matches!(a,Action::Move{z:2,..})).count();
        let outer=outer_usage(&stage,&full.path,source.n)?;
        if full.path.len()<min||moves<3||water==0||rises==0||!outer.contains(&z){
            rows.push(json!({"id":id,"status":"quality-target-missed","shortest":full.path.len(),"bottom_moves":moves,"outer":outer}));continue;
        }
        let relaxation=relaxed_no_rise(&stage,proof_cap.min(200_000))?;
        let rise=if relaxation["status"]=="unsolvable"{json!({"status":"unsolvable","shortest":null,"proof":"relaxed-no-rise-v1"})}else{result(&solve_without_rise(root.clone(),proof_cap))};
        let strict=audit_shortest_strict(root,full.path.len(),proof_cap);
        if rise["status"]=="solved"||strict.status=="counterexample"||strict.status=="shorter-than-expected"{
            rows.push(json!({"id":id,"status":"proof-rejected","rise":rise,"strict":strict}));continue;
        }
        let proven=rise["status"]=="unsolvable"&&strict.status=="pass";
        let report=json!({"status":if proven{"candidate"}else{"pending"},"stage":stage,"seed":id,"shortest":full.path.len(),"witness":full.path,
            "normal":result(&full),"without_water":result(&d),"without_rise":rise,"water_necessity":"all_solutions",
            "rise_necessity":if rise["status"]=="unsolvable"{"all_solutions"}else{"unknown"},"strict_audit":strict,
            "water_inserts":water,"rises":rises,"bottom_moves":moves,"outer_ball_layers":outer,"goal":goal,"opened_ring":open,"core_size":source.n});
        if proven{
            let mut out=report;out["attempted"]=json!(id+1);out["diagnostics"]=json!(rows);out["pending"]=json!(pending);
            out["witness_only"]=json!(witness_only);out["elapsed_ms"]=json!(started.elapsed().as_millis());return Ok(out);
        }
        pending.push(report);
    }
    Ok(json!({"status":"no-candidate","attempted":proposals.len().min(attempts),"proposals":proposals.len(),"core_size":source.n,
        "diagnostics":rows,"pending":pending,"witness_only":witness_only,"elapsed_ms":started.elapsed().as_millis()}))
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
        Some("extend") if a.len()==9=>{
            let src:Value=serde_json::from_str(&fs::read_to_string(&a[2])?)?;
            let stage:Stage=serde_json::from_value(src["stage"].clone())?;
            let path:Vec<Action>=serde_json::from_value(src["witness"].clone())?;
            extend_one(&stage,&path,a[3].parse()?,a[4].parse()?,a[5].parse()?,a[6].parse()?,a[7].parse()?,a[8].parse()?,None,None,false)?
        },
        Some("extend-core") if a.len()==10=>{
            let src:Value=serde_json::from_str(&fs::read_to_string(&a[2])?)?;
            let stage:Stage=serde_json::from_value(src["stage"].clone())?;
            let path:Vec<Action>=serde_json::from_value(src["witness"].clone())?;
            let (padded,hint)=pad_core(&stage,&path,a[3].parse()?)?;
            extend_one(&padded,&hint,a[4].parse()?,a[5].parse()?,a[6].parse()?,a[7].parse()?,a[8].parse()?,a[9].parse()?,Some(stage.n),None,false)?
        },
        Some("revalidate") if a.len()==4=>{
            let src:Value=serde_json::from_str(&fs::read_to_string(&a[2])?)?;
            let stage:Stage=serde_json::from_value(src["stage"].clone())?;
            let cap:usize=a[3].parse()?;
            let root=State::new(&stage)?;
            let path:Vec<Action>=serde_json::from_value(src["witness"].clone())?;
            let mut t=root.clone();let mut rejected=None;
            for (i,&a) in path.iter().enumerate(){if let Some(next)=t.apply(a){t=next;}else{rejected=Some(i+1);break;}}
            let old_legal=rejected.is_none()&&t.snapshot()["clear"]==true;
            let full=if old_legal{solve_astar_with_witness(root.clone(),cap,&path)}else{solve_astar(root.clone(),cap)};
            let mut output=json!({"policy":"current-and-upper","formal_eligible":stage.layers.len()<=3,
                "seed":src["seed"],"old_shortest":src["shortest"],"old_witness_legal":old_legal,"first_illegal_move":rejected,"normal":result(&full)});
            if full.status=="solved"{
                if let Some(old)=src["shortest"].as_u64(){assert!(full.path.len()>=old as usize,"restricted rule cannot shorten proven optimum");}
                let mut dry=stage.clone();dry.water_enabled=false;
                let d=solve_astar(State::new(&dry)?,cap);
                let r=solve_without_rise(root.clone(),cap);
                let strict=audit_shortest_strict(root,full.path.len(),cap);
                let (water,rises)=replay(&stage,&full,false)?;
                let proven=d.status=="unsolvable"&&r.status=="unsolvable"&&strict.status=="pass";
                output["status"]=json!(if proven{"candidate"}else{"pending"});
                output["stage"]=json!(stage);output["witness"]=json!(full.path);
                output["shortest"]=json!(full.path.len());output["water_inserts"]=json!(water);output["rises"]=json!(rises);
                output["water_necessity"]=json!(necessity(&full,&d));output["rise_necessity"]=json!(necessity(&full,&r));
                output["without_water"]=result(&d);output["without_rise"]=result(&r);output["strict_audit"]=json!(strict);
            }else{output["status"]=json!("no-candidate");}
            output
        },
        Some("bottom-ring") if a.len()==8=>{
            let src:Value=serde_json::from_str(&fs::read_to_string(&a[2])?)?;
            let stage:Stage=serde_json::from_value(src["stage"].clone())?;
            let path:Vec<Action>=serde_json::from_value(src["witness"].clone())?;
            bottom_ring(&stage,&path,a[3].parse()?,a[4].parse()?,a[5].parse()?,a[6].parse()?,a[7].parse()?)?
        },
        Some("replace-bottom"|"replace-bottom-wide"|"replace-bottom-wide-freeze") if a.len()==10=>{
            let src:Value=serde_json::from_str(&fs::read_to_string(&a[2])?)?;
            let source:Stage=serde_json::from_value(src["stage"].clone())?;
            let source_path:Vec<Action>=serde_json::from_value(src["witness"].clone())?;
            let (mut stage,path,core)=if a[1].starts_with("replace-bottom-wide"){
                let (padded,hint)=pad_core(&source,&source_path,a[3].parse()?)?;
                (padded,hint,source.n)
            }else{(source,source_path,a[3].parse::<usize>()?)};
            if stage.layers.len()!=3||!stage.water_enabled||core>=stage.n||(stage.n-core)%2!=0||core<2{return Err("invalid bottom replacement".into());}
            // Find the first real downward crossing into the bottom floor.
            // Never simulate the prefix on a board with the bottom missing:
            // that would turn previously blocked holes into immediate exits.
            let mut state=State::new(&stage)?;
            let mut arrival=None;let mut count=None;
            for (i,&action) in path.iter().enumerate(){
                state=state.apply_traced(action,|frame,kind|{
                    if kind=="fall"&&frame.snapshot()["ball"]["z"]==2&&arrival.is_none(){
                        arrival=Some(serde_json::from_value::<[usize;2]>(frame.snapshot()["ball"]["p"].clone()).unwrap());
                    }
                }).ok_or("illegal source path")?;
                if state.snapshot()["ball"]["z"]==2{count=Some(i+1);break;}
            }
            let count=count.ok_or("no bottom arrival")?;
            let arrival=arrival.ok_or("no bottom fall frame")?;
            let old_lower=stage.layers.pop().ok_or("missing bottom")?;
            extend_one(&stage,&path[..count],a[4].parse()?,a[5].parse()?,a[6].parse()?,a[7].parse()?,a[8].parse()?,a[9].parse()?,Some(core),Some((arrival,old_lower)),a[1]=="replace-bottom-wide-freeze")?
        },
        Some("expand-outer"|"expand-open") if a.len()==10=>{
            let src:Value=serde_json::from_str(&fs::read_to_string(&a[2])?)?;
            let stage:Stage=serde_json::from_value(src["stage"].clone())?;
            let path:Vec<Action>=serde_json::from_value(src["witness"].clone())?;
            let layers:Vec<usize>=a[4].split(',').map(str::parse).collect::<Result<_,_>>()?;
            let (padded,hint)=pad_core(&stage,&path,a[3].parse()?)?;
            open_core(&padded,&hint,stage.n,&layers,a[5].parse()?,a[6].parse()?,a[7].parse()?,a[8].parse()?,a[9].parse()?,a[1]=="expand-outer")?
        },
        Some("open-core"|"outer-hole") if a.len()==10=>{
            let src:Value=serde_json::from_str(&fs::read_to_string(&a[2])?)?;
            let stage:Stage=serde_json::from_value(src["stage"].clone())?;
            let path:Vec<Action>=serde_json::from_value(src["witness"].clone())?;
            let layers:Vec<usize>=a[4].split(',').map(str::parse).collect::<Result<_,_>>()?;
            open_core(&stage,&path,a[3].parse()?,&layers,a[5].parse()?,a[6].parse()?,a[7].parse()?,a[8].parse()?,a[9].parse()?,a[1]=="outer-hole")?
        },
        Some("compare-bound") if a.len()==4=>{
            let src:Value=serde_json::from_str(&fs::read_to_string(&a[2])?)?;
            let stage:Stage=serde_json::from_value(src["stage"].clone())?;
            let path:Vec<Action>=serde_json::from_value(src["witness"].clone())?;
            let root=State::new(&stage)?;let cap:usize=a[3].parse()?;
            let t=Instant::now();
            let sol=solve_astar_with_witness(root,cap,&path);
            if sol.status=="solved"{replay(&stage,&sol,false)?;}
            json!({"normal":result(&sol),"elapsed_ms":t.elapsed().as_millis(),"witness_moves":path.len()})
        },
        Some("prove-witness") if a.len()==5=>{
            let src:Value=serde_json::from_str(&fs::read_to_string(&a[2])?)?;
            let stage:Stage=serde_json::from_value(src["stage"].clone())?;
            let witness:Vec<Action>=serde_json::from_value(src["witness"].clone())?;
            let cap:usize=a[3].parse()?;let proof_cap:usize=a[4].parse()?;
            let root=State::new(&stage)?;
            replay(&stage,&Solution{status:"solved",path:witness.clone(),visited:0,expanded:0},false)?;
            let full=solve_astar_with_witness(root.clone(),cap,&witness);
            if full.status!="solved"{
                json!({"status":"no-candidate","normal":result(&full),"witness_only":[src]})
            }else{
                let mut dry=stage.clone();dry.water_enabled=false;
                let d=solve_astar(State::new(&dry)?,proof_cap);
                let relaxation=relaxed_no_rise(&stage,proof_cap.min(200_000))?;
                let restricted=if relaxation["status"]=="unsolvable"{
                    let visited=relaxation["layers"].as_array().unwrap().iter().map(|r|r["visited"].as_u64().unwrap() as usize).sum();
                    let expanded=relaxation["layers"].as_array().unwrap().iter().map(|r|r["expanded"].as_u64().unwrap() as usize).sum();
                    Solution{status:"unsolvable",path:vec![],visited,expanded}
                }else{solve_without_rise(root.clone(),proof_cap)};
                let strict=audit_shortest_strict(root,full.path.len(),cap);
                let (water,rises)=replay(&stage,&full,false)?;
                let proven=d.status=="unsolvable"&&restricted.status=="unsolvable"&&strict.status=="pass";
                json!({"status":if proven{"candidate"}else{"pending"},"stage":stage,"seed":src["seed"],"shortest":full.path.len(),
                    "normal":result(&full),"without_water":result(&d),"without_rise":result(&restricted),
                    "water_necessity":necessity(&full,&d),"rise_necessity":necessity(&full,&restricted),
                    "witness":full.path,"water_inserts":water,"rises":rises,"strict_audit":strict,
                    "rise_proof":if relaxation["status"]=="unsolvable"{"relaxed-no-rise-v1"}else{"global-astar"},"relaxation":relaxation})
            }
        },
        Some("strict-audit") if a.len()==4=>{
            let src:Value=serde_json::from_str(&fs::read_to_string(&a[2])?)?;
            let stage:Stage=serde_json::from_value(src["stage"].clone())?;
            let shortest=src["shortest"].as_u64().ok_or("missing shortest")? as usize;
            let cap:usize=a[3].parse()?;
            let root=State::new(&stage)?;
            let exact=solve_astar(root.clone(),cap);
            if exact.status=="solved"&&exact.path.len()==shortest{
                json!({"stage":stage.name,"shortest":shortest,"audit":audit_shortest_strict(root,shortest,cap)})
            }else{
                json!({"stage":stage.name,"shortest":shortest,"audit":{"status":"shortest-unverified","normal":result(&exact)}})
            }
        },
        Some("guided")|Some("guided-ring") if a.len()==11=>{
            let src:Value=serde_json::from_str(&fs::read_to_string(&a[2])?)?;
            let stage:Stage=serde_json::from_value(src["stage"].clone())?;
            let path:Vec<Action>=serde_json::from_value(src["witness"].clone())?;
            guided(&stage,&path,a[3].parse()?,a[4].parse()?,a[5].parse()?,a[6].parse()?,a[7].parse()?,a[8].parse()?,a[9].parse()?,a[10].parse()?,a[1]=="guided-ring")?
        },
        Some("generate") if a.len()==10||a.len()==11=>generate(a[2].parse()?,a[3].parse()?,a[4].parse()?,a[5].parse()?,a[6].parse()?,a[7].parse()?,a[8].parse()?,a[9].parse()?,a.get(10).unwrap_or(&a[8]).parse()?)?,
        _=>return Err("Usage: wet_generate audit STAGE.json CAP | fixtures CAP | generate N DEPTH OCCUPANCY FIXED_PERCENT SEED ATTEMPTS CAP MIN [PROOF_CAP] | extend SOURCE.json OCCUPANCY SEED ATTEMPTS CAP PROOF_CAP MIN | extend-core SOURCE.json N OCCUPANCY SEED ATTEMPTS CAP PROOF_CAP MIN | revalidate SOURCE.json CAP | open-core/outer-hole SOURCE.json CORE_SIZE LAYERS SEED ATTEMPTS CAP PROOF_CAP MIN | expand-outer/expand-open SOURCE.json N LAYERS SEED ATTEMPTS CAP PROOF_CAP MIN | replace-bottom SOURCE.json CORE_SIZE OCCUPANCY SEED ATTEMPTS CAP PROOF_CAP MIN | replace-bottom-wide SOURCE.json N OCCUPANCY SEED ATTEMPTS CAP PROOF_CAP MIN | compare-bound SOURCE.json CAP | prove-witness SOURCE.json CAP PROOF_CAP | strict-audit SOURCE.json CAP | guided|guided-ring SOURCE.json N DEPTH OCCUPANCY SEED ATTEMPTS CAP PROOF_CAP MIN".into())
    };
    println!("{}",serde_json::to_string_pretty(&output)?);
    Ok(())
}
fn main(){if let Err(e)=run(){eprintln!("{e}");std::process::exit(1);}}

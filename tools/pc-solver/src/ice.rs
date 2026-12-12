//! Exact bounded BFS for ice experiments. The optimized non-ice codecs,
//! bounds and certificates assume an immutable piece inventory; do not
//! route ice stages through those solvers.
use super::*;

fn is_false(v:&bool)->bool{!*v}
fn initial_waters<'de,D:serde::Deserializer<'de>>(d:D)->Result<Option<Vec<InitialWater>>,D::Error>{Vec::<InitialWater>::deserialize(d).map(Some)}
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
pub struct IceBlock{
    pub fixed:bool,
    pub cells:Vec<Point>,
    #[serde(default,skip_serializing_if="is_false")]
    pub ice:bool,
}
#[derive(Clone,Debug,Serialize,Deserialize)]
pub struct IceLayer{pub holes:Vec<Point>,pub blocks:Vec<IceBlock>}
#[derive(Clone,Debug,Serialize,Deserialize)]
pub struct IceStage{
    pub name:String,pub n:usize,pub start:Point,pub layers:Vec<IceLayer>,
    #[serde(default,rename="waterEnabled")]pub water_enabled:bool,
    #[serde(default,rename="initialWaters",deserialize_with="initial_waters",skip_serializing_if="Option::is_none")]
    pub initial_waters:Option<Vec<InitialWater>>,
}
#[derive(Clone,Debug)]
pub struct IceState{
    inner:State,
    // Aligned with the actual piece indices. Removal preserves survivor order.
    ice:Vec<Vec<bool>>,
}
#[derive(Clone,Copy,Debug,PartialEq,Eq,Hash)]
enum Direction{Fall,Slide}
#[derive(Clone,Copy,Debug,PartialEq,Eq,Hash)]
enum Phase{Fall,Slide,Rise}
impl IceState{
    pub fn new(stage:&IceStage)->Result<Self,String>{
        if stage.layers.iter().flat_map(|l|&l.blocks).any(|b|b.ice&&(b.fixed||b.cells.len()!=1)){
            return Err("ice must be a movable single cell".into());
        }
        let ordinary=Stage{name:stage.name.clone(),n:stage.n,start:stage.start,water_enabled:stage.water_enabled,
            layers:stage.layers.iter().map(|l|Layer{holes:l.holes.clone(),blocks:l.blocks.iter()
                .map(|b|Block{fixed:b.fixed,cells:b.cells.clone()}).collect()}).collect()};
        // With no preceding displacement a stable initial state is identical
        // to a stable ordinary state; no initial collision can break ice.
        if stage.initial_waters.is_some()&&stage.water_enabled{return Err("invalid initial water mode".into());}
        let inner=State::new_with_waters(&ordinary,stage.initial_waters.as_deref().unwrap_or(&[]))?;
        Ok(Self{inner,ice:stage.layers.iter().map(|l|l.blocks.iter().map(|b|b.ice).collect()).collect()})
    }
    fn key(&self)->Vec<Mask>{
        let mut key=self.inner.key();
        // Ordinary key already preserves fixed/movable piece shapes.
        // Each ice piece is a disjoint singleton. Its occupied mask
        // identifies the ice subset independently of arbitrary indices.
        for (l,flags) in self.inner.layers.iter().zip(&self.ice){
            key.push(l.pieces.iter().zip(flags).filter(|(_,ice)|**ice)
                .fold(Mask::ZERO,|m,(p,_)|m|p.mask));
        }
        key
    }
    pub fn snapshot(&self)->serde_json::Value{
        let mut v=self.inner.snapshot();
        for (z,flags) in self.ice.iter().enumerate(){
            for (i,&ice) in flags.iter().enumerate(){
                if ice{v["layers"][z]["blocks"][i]["ice"]=serde_json::json!(true);}
            }
        }
        v
    }
    pub fn ice_count(&self)->usize{
        self.ice.iter().flatten().filter(|&&v|v).count()
    }
    pub fn is_clear(&self)->bool{self.inner.clear}
    pub fn legal(&self,a:Action)->bool{self.inner.legal(a)}
    pub fn actions(&self)->Vec<Action>{self.inner.actions()}
    pub fn apply(&self,a:Action,allow_break:bool)->Option<Self>{self.apply_traced(a,allow_break,|_,_|{})}
    pub fn apply_traced<F:FnMut(&Self,&str)>(&self,a:Action,allow_break:bool,mut trace:F)->Option<Self>{
        if !self.legal(a){return None;}
        let mut s=self.clone();
        let t=&mut s.inner;
        let kind=match a{
            Action::Rotate{z,d}=>{
                let l=&mut t.layers[z];l.holes=rotated(t.n,l.holes,d);l.water=rotated(t.n,l.water,d);
                for p in &mut l.pieces{p.mask=rotated(t.n,p.mask,d);}
                if t.bz==z{t.bp=rotated(t.n,t.bp,d);}
                "rotate"
            },
            Action::Move{z,i,d}=>{let p=&mut t.layers[z].pieces[i];p.mask=shifted(t.n,p.mask,d).unwrap();"move"},
            Action::Insert{z,p}=>{t.layers[z].water|=bit(t.n,p).unwrap();"insert"},
        };
        trace(&s,kind);
        s.settle(allow_break,trace).then_some(s)
    }
    fn occupancy(&self)->[Mask;5]{
        let mut occ=[Mask::ZERO;5];
        for (z,l) in self.inner.layers.iter().enumerate(){occ[z]=l.occupied();}
        occ
    }
    fn break_ice(&mut self,d:Direction,occ:&mut [Mask;5])->bool{
        let t=&self.inner;let z=t.bz;
        let (target,p)=match d{
            Direction::Fall=>{
                if z+1>=t.layers.len()||t.layers[z].holes&t.bp==Mask::ZERO{return false;}
                (z+1,t.bp)
            },
            Direction::Slide=>{let Some(p)=shifted(t.n,t.bp,2)else{return false;};(z,p)},
        };
        let Some(i)=t.layers[target].pieces.iter().zip(&self.ice[target])
            .position(|(piece,&ice)|ice&&piece.mask&p!=Mask::ZERO)else{return false;};
        // Same rule as JS: removing ice must enable the ball to move.
        // Evaluate the original simultaneous water-support rule on a copy.
        let mut trial=t.clone();
        trial.layers[target].pieces.remove(i);
        let mut next_occ=*occ;next_occ[target]&=!p;
        let expected=match d{Direction::Fall=>"fall",Direction::Slide=>"slide"};
        if trial.step(d==Direction::Fall,&next_occ)!=Some(expected){return false;}
        self.inner.layers[target].pieces.remove(i);
        self.ice[target].remove(i);
        *occ=next_occ;true
    }
    fn settle<F:FnMut(&Self,&str)>(&mut self,allow_break:bool,mut trace:F)->bool{
        let mut occ=self.occupancy();
        let mut phase=Phase::Fall;let mut momentum=None;
        let mut seen=HashSet::new();
        while !self.inner.clear{
            if !seen.insert((phase,momentum,self.key())){return false;}
            match phase{
                Phase::Fall=>{
                    if allow_break&&momentum==Some(Direction::Fall)&&self.break_ice(Direction::Fall,&mut occ){
                        momentum=None;trace(self,"ice-break");continue;
                    }
                    let k=self.inner.step(true,&occ);
                    if k==Some("fall")||k==Some("goal"){momentum=Some(Direction::Fall);}
                    else if momentum==Some(Direction::Fall){momentum=None;}
                    if let Some(k)=k{trace(self,k);continue;}
                    phase=Phase::Slide;
                },
                Phase::Slide=>{
                    if allow_break&&momentum==Some(Direction::Slide)&&self.break_ice(Direction::Slide,&mut occ){
                        momentum=None;trace(self,"ice-break");phase=Phase::Fall;continue;
                    }
                    let k=self.inner.step(false,&occ);
                    momentum=if k==Some("slide"){Some(Direction::Slide)}else{None};
                    if let Some(k)=k{trace(self,k);phase=Phase::Fall;continue;}
                    phase=Phase::Rise;
                },
                Phase::Rise=>{
                    if self.inner.rise(){momentum=None;trace(self,"rise");continue;}
                    if let Some(k)=self.inner.step(false,&occ){
                        momentum=if k=="slide"{Some(Direction::Slide)}else{None};
                        trace(self,k);phase=Phase::Fall;continue;
                    }
                    break;
                }
            }
        }
        true
    }
}
// Baseline exact BFS, with explicit state cap. No heuristic or fixed-inventory
// packing is used until the new state representation is validated.
pub fn solve_ice(root:IceState,cap:usize,allow_break:bool)->Solution{
    search_ice(root,cap,allow_break,IceRestrictions::default())
}
/// Restrictions remove actual legal transitions, not change physics.
#[derive(Clone,Copy,Default)]
pub struct IceRestrictions{pub forbid_break:bool,pub forbid_water:bool,pub forbid_rise:bool}
pub fn solve_ice_restricted(root:IceState,cap:usize,r:IceRestrictions)->Solution{
    search_ice(root,cap,true,r)
}
/// Exact unit-cost decision up to a known optimal depth. State identity can
/// omit depth because BFS first visits each state at its minimum depth.
/// Exhausting this window proves no clear at or below max_moves, NOT global
/// unsolvability. A resource limit is still unknown.
pub fn solve_ice_within(root:IceState,cap:usize,max_moves:usize,r:IceRestrictions)->Solution{
    let result=gamefactory_search::bounded_bfs((root,0usize),cap,
        |(s,_)|s.key(),|(s,_)|s.is_clear(),
        |(s,d)|if *d<max_moves{s.actions()}else{vec![]},
        |(s,d),a|{
            if r.forbid_water&&matches!(a,Action::Insert{..}){return None;}
            let mut forbidden=false;
            let t=s.apply_traced(a,true,|_,kind|{
                forbidden|=(r.forbid_break&&kind=="ice-break")||(r.forbid_rise&&kind=="rise");
            })?;
            if forbidden{None}else{Some((t,*d+1))}
        });
    let mut out=from_search_result(result);
    if out.status=="unsolvable"{out.status="no_clear_within";}
    out
}
#[cfg(test)]
mod horizon_proof_tests{
    use super::*;
    #[test]
    fn exact_window_and_cap(){
        let stage:IceStage=serde_json::from_str(r#"{"name":"window","n":4,"start":[0,3],"layers":[{"holes":[[1,3]],"blocks":[]},{"holes":[[0,1]],"blocks":[]},{"holes":[[0,1]],"blocks":[{"fixed":false,"ice":true,"cells":[[0,1]]}]}]}"#).unwrap();
        let root=IceState::new(&stage).unwrap();
        let r=IceRestrictions::default();
        assert_eq!(solve_ice_within(root.clone(),10000,0,r).status,"no_clear_within");
        assert_eq!(solve_ice_within(root.clone(),10000,1,r).path.len(),1);
        assert_eq!(solve_ice_within(root.clone(),1,1,r).status,"limit");
        let blocked=IceRestrictions{forbid_break:true,..Default::default()};
        assert_eq!(solve_ice_within(root,10000,1,blocked).status,"no_clear_within");
    }
}
fn search_ice(root:IceState,cap:usize,allow_break:bool,r:IceRestrictions)->Solution{
    from_search_result(gamefactory_search::bounded_bfs(root,cap,IceState::key,IceState::is_clear,IceState::actions,|s,a|{
        if r.forbid_water&&matches!(a,Action::Insert{..}){return None;}
        let mut forbidden=false;
        let next=s.apply_traced(a,allow_break,|_,kind|{
            forbidden|=(r.forbid_break&&kind=="ice-break")||(r.forbid_rise&&kind=="rise");
        })?;
        if forbidden{None}else{Some(next)}
    }))
}
#[cfg(test)]
fn search_ice_reference(root:IceState,cap:usize,allow_break:bool,r:IceRestrictions)->Solution{
    if cap==0{return Solution{status:"limit",path:vec![],visited:0,expanded:0};}
    struct Node{state:IceState,parent:usize,action:Option<Action>}
    let mut seen=HashSet::new();seen.insert(root.key());
    let mut nodes=vec![Node{state:root,parent:0,action:None}];let mut i=0;
    while i<nodes.len(){
        if nodes[i].state.is_clear(){
            let mut path=Vec::new();let mut j=i;
            while let Some(a)=nodes[j].action{path.push(a);j=nodes[j].parent;}
            path.reverse();return Solution{status:"solved",path,visited:seen.len(),expanded:i};
        }
        let mut limited=false;
        for a in nodes[i].state.actions(){
            if r.forbid_water&&matches!(a,Action::Insert{..}){continue;}
            let mut forbidden=false;
            let Some(next)=nodes[i].state.apply_traced(a,allow_break,|_,kind|{
                forbidden|=(r.forbid_break&&kind=="ice-break")||(r.forbid_rise&&kind=="rise");
            })else{continue;};
            if forbidden{continue;}
            let k=next.key();if seen.contains(&k){continue;}
            if seen.len()>=cap{limited=true;continue;}
            seen.insert(k);nodes.push(Node{state:next,parent:i,action:Some(a)});
        }
        if limited{return Solution{status:"limit",path:vec![],visited:seen.len(),expanded:i+1};}
        i+=1;
    }
    Solution{status:"unsolvable",path:vec![],visited:seen.len(),expanded:i}
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn directional_collision_and_limit(){
        let s:IceStage=serde_json::from_str(r#"{"name":"fall","n":4,"start":[0,3],"layers":[{"holes":[[1,3]],"blocks":[]},{"holes":[[0,1]],"blocks":[]},{"holes":[[0,1]],"blocks":[{"fixed":false,"ice":true,"cells":[[0,1]]}]}]}"#).unwrap();
        let root=IceState::new(&s).unwrap();
        let mut frames=Vec::new();
        let next=root.apply_traced(Action::Rotate{z:0,d:1},true,|_,k|frames.push(k.to_owned())).unwrap();
        assert_eq!(frames,["rotate","slide","fall","ice-break","fall","goal"]);
        assert!(next.is_clear());assert_eq!(next.ice_count(),0);assert_eq!(root.ice_count(),1);
        assert_eq!(solve_ice(root.clone(),10000,true).path.len(),1);
        assert_eq!(solve_ice(root.clone(),1,true).status,"limit");
        let mut no_fall=s.clone();no_fall.layers.remove(1);
        let contact=IceState::new(&no_fall).unwrap().apply(Action::Rotate{z:0,d:1},true).unwrap();
        assert_eq!(contact.ice_count(),1);assert!(!contact.is_clear());
        let mut invalid=s;invalid.layers[2].blocks[0].fixed=true;
        assert!(IceState::new(&invalid).is_err());
    }
    #[test]
    fn key_distinguishes_ice_and_ordinary_singletons(){
        let s:IceStage=serde_json::from_str(r#"{"name":"identity","n":4,"start":[0,3],"layers":[{"holes":[[3,3]],"blocks":[{"fixed":false,"ice":true,"cells":[[1,0]]},{"fixed":false,"cells":[[2,0]]}]}]}"#).unwrap();
        let a=IceState::new(&s).unwrap();let mut b=a.clone();b.ice[0].swap(0,1);
        assert_ne!(a.key(),b.key());
        b.ice[0].swap(0,1);b.ice[0].swap(0,1);b.inner.layers[0].pieces.swap(0,1);
        assert_eq!(a.key(),b.key());
    }
}

#[cfg(test)]
mod gamefactory_ice_search_parity {
 use super::*;
 #[test]fn restricted_and_ordinary_exact_counters(){
  let stage:IceStage=serde_json::from_str(r#"{"name":"ice-parity","n":4,"start":[0,3],"waterEnabled":true,"layers":[{"holes":[[3,3]],"blocks":[{"fixed":false,"ice":true,"cells":[[2,3]]}]}]}"#).unwrap();
  let root=IceState::new(&stage).unwrap();
  for cap in [0,1,2,10,100,2000]{for allow in [false,true]{for mask in 0..8{
   let r=IceRestrictions{forbid_break:mask&1!=0,forbid_water:mask&2!=0,forbid_rise:mask&4!=0};
   let a=search_ice(root.clone(),cap,allow,r);let b=search_ice_reference(root.clone(),cap,allow,r);
   assert_eq!(serde_json::to_value(a).unwrap(),serde_json::to_value(b).unwrap(),"cap {} mask {}",cap,mask);
  }}}
 }
}

// Exact audit over all shortest paths with changing ice inventory and finite water.
// Reuses the established hole identities and strict criterion; no heuristic pruning.
pub fn audit_ice_shortest_strict(root:IceState,shortest:usize,cap:usize)->StrictAudit{
    let output=|status,visited,expanded,goals,counterexample|StrictAudit{status,visited,expanded,goals,counterexample};
    if cap==0||cap>u32::MAX as usize{return output("limit",0,0,0,vec![]);}
    let table=HoleTable::new(&root.inner);
    let augmented=|s:&IceState,m:&HoleMarks|(s.key(),m.rotation,m.visited.clone(),m.support);
    let marks=table.empty();
    let mut seen=HashSet::from([augmented(&root,&marks)]);
    let mut queue=VecDeque::from([(0u32,0usize,root,marks)]);
    let mut history=vec![[0u32,0u32]];
    let mut expanded=0;let mut goals=0;
    while let Some((i,g,s,marks))=queue.pop_front(){
        if s.is_clear(){
            goals+=1;
            if g<shortest||!table.strict(&marks){
                return output(if g<shortest{"shorter-than-expected"}else{"counterexample"},seen.len(),expanded,goals,gamefactory_search::reconstruct_packed(&history,i,unpack_move));
            }
            continue;
        }
        if g>=shortest{continue;}
        expanded+=1;
        for a in s.actions(){
            let mut m=marks.clone();
            if let Action::Rotate{z,d}=a{if table.multiple[z]{
                m.rotation[z]=((m.rotation[z] as i8+d).rem_euclid(4)) as u8;
            }}
            let mut prev:Option<(usize,Mask,bool)>=None;
            let Some(t)=s.apply_traced(a,true,|t,k|{
                if let Some((z,p,supported))=prev{
                    match k{
                        "fall"|"goal"=>table.mark(&mut m,z,p,false),
                        "rise"=>table.mark(&mut m,t.inner.bz,t.inner.bp,false),
                        "slide" if supported=>table.mark(&mut m,z,p,true),
                        _=>{}
                    }
                }
                prev=Some((t.inner.bz,t.inner.bp,water_support_at_ball(&t.inner)));
            })else{continue;};
            let k=augmented(&t,&m);
            if seen.contains(&k){continue;}
            if seen.len()>=cap{return output("limit",seen.len(),expanded,goals,vec![]);}
            seen.insert(k);
            let j=history.len() as u32;
            history.push([i,pack_move(a)]);
            queue.push_back((j,g+1,t,m));
        }
    }
    output(if goals>0{"pass"}else{"no-optimal-goal"},seen.len(),expanded,goals,vec![])
}
#[cfg(test)]
mod variable_inventory_audit_tests{
    use super::*;
    #[test]
    fn fall_break_and_limits(){
        let stage:IceStage=serde_json::from_str(r#"{"name":"audit fall","n":4,"start":[0,3],"layers":[{"holes":[[1,3]],"blocks":[]},{"holes":[[0,1]],"blocks":[]},{"holes":[[0,1]],"blocks":[{"fixed":false,"ice":true,"cells":[[0,1]]}]}]}"#).unwrap();
        let root=IceState::new(&stage).unwrap();
        assert_eq!(solve_ice(root.clone(),10000,true).path.len(),1);
        assert_eq!(audit_ice_shortest_strict(root.clone(),1,10000).status,"pass");
        assert_eq!(audit_ice_shortest_strict(root.clone(),2,10000).status,"shorter-than-expected");
        assert_eq!(audit_ice_shortest_strict(root.clone(),1,1).status,"limit");
        assert_eq!(audit_ice_shortest_strict(root,0,10000).status,"no-optimal-goal");
    }
    #[test]
    fn distinct_original_holes_and_counterexample(){
        let stage:IceStage=serde_json::from_str(r#"{"name":"audit extra hole","n":3,"start":[0,2],"layers":[{"holes":[[1,2],[2,0]],"blocks":[]},{"holes":[[0,1]],"blocks":[]}]}"#).unwrap();
        let root=IceState::new(&stage).unwrap();
        let sol=solve_ice(root.clone(),10000,true);
        assert_eq!(sol.status,"solved");
        let a=audit_ice_shortest_strict(root.clone(),sol.path.len(),10000);
        assert_eq!(a.status,"counterexample");
        assert_eq!(a.counterexample.len(),sol.path.len());
        let mut s=root;for action in a.counterexample{s=s.apply(action,true).unwrap();}
        assert!(s.is_clear());
    }
}

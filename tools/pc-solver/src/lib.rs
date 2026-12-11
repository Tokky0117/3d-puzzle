use serde::{Deserialize, Serialize};
use std::collections::{HashSet, HashMap, VecDeque, BinaryHeap};
use std::cmp::Reverse;

pub type Point = [usize; 2];
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Block { pub fixed: bool, pub cells: Vec<Point> }
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Layer { pub holes: Vec<Point>, pub blocks: Vec<Block> }
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Stage {
    pub name: String, pub n: usize, pub start: Point, pub layers: Vec<Layer>,
    #[serde(default, rename="waterEnabled")] pub water_enabled: bool,
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(tag="kind", rename_all="lowercase")]
pub enum Action {
    Rotate { z: usize, d: i8 },
    Move { z: usize, i: usize, d: usize },
    Insert { z: usize, p: Point },
}
#[derive(Clone, Debug)]
struct Piece { mask: u64, fixed: bool }
#[derive(Clone, Debug)]
struct BoardLayer { holes: u64, pieces: Vec<Piece>, water: u64 }
impl BoardLayer {
    fn occupied(&self) -> u64 { self.pieces.iter().fold(0, |m,p| m|p.mask) }
}
#[derive(Clone, Debug)]
pub struct State {
    n: usize, water_enabled: bool, layers: Vec<BoardLayer>,
    bz: usize, bp: u64, reached: usize, clear: bool,
}
fn bit(n:usize, p:Point) -> Option<u64> {
    if p[0]<n && p[1]<n { Some(1u64 << (p[1]*n+p[0])) } else { None }
}
fn mask(n:usize, ps:&[Point]) -> Result<u64,String> {
    let mut m=0;
    for &p in ps { let b=bit(n,p).ok_or("point outside board")?;
        if m&b!=0 { return Err("duplicate point".into()); } m|=b; }
    Ok(m)
}
fn points(n:usize, mut m:u64) -> Vec<Point> {
    let mut out=Vec::new();
    while m!=0 { let i=m.trailing_zeros() as usize; m&=m-1; out.push([i%n,i/n]); } out
}
fn all(n:usize)->u64 { if n==8 { u64::MAX } else { (1u64<<(n*n))-1 } }
fn left(n:usize)->u64 { (0..n).fold(0,|m,y|m|(1u64<<(y*n))) }
fn shifted(n:usize,m:u64,d:usize)->Option<u64> {
    let l=left(n); let r=l<<(n-1); let top=(1u64<<n)-1; let bottom=top<<(n*(n-1));
    match d { 0 if m&top==0=>Some(m>>n), 1 if m&r==0=>Some(m<<1),
        2 if m&bottom==0=>Some(m<<n), 3 if m&l==0=>Some(m>>1), _=>None }
}
fn rotated(n:usize,m:u64,d:i8)->u64 {
    points(n,m).into_iter().fold(0,|a,[x,y]| {
        let p=if d==1 {[n-1-y,x]} else {[y,n-1-x]}; a|bit(n,p).unwrap()
    })
}
fn connected(n:usize,m:u64)->bool {
    if m==0 { return false; }
    let mut seen=1u64<<m.trailing_zeros();
    loop {
        let l=left(n); let r=l<<(n-1);
        let next=(seen|((seen&!l)>>1)|((seen&!r)<<1)|(seen>>n)|(seen<<n))&m;
        if next==seen { return seen==m; } seen=next;
    }
}
impl State {
    pub fn new(stage:&Stage)->Result<Self,String> {
        let n=stage.n;
        if !(2..=8).contains(&n)||stage.layers.is_empty()||stage.layers.len()>255 {
            return Err("supported size: 2..8, layers: 1..255".into());
        }
        let mut layers=Vec::new();
        for (z,l) in stage.layers.iter().enumerate() {
            let holes=mask(n,&l.holes)?;
            if holes==0||(z+1==stage.layers.len()&&holes.count_ones()!=1) {
                return Err("invalid holes".into());
            }
            let mut pieces=Vec::new(); let mut occ=0;
            for b in &l.blocks {
                let m=mask(n,&b.cells)?;
                if !connected(n,m)||occ&m!=0 { return Err("invalid block".into()); }
                occ|=m; pieces.push(Piece{mask:m,fixed:b.fixed});
            }
            layers.push(BoardLayer{holes,pieces,water:0});
        }
        let bp=bit(n,stage.start).ok_or("bad start")?;
        if layers[0].occupied()&bp!=0 { return Err("blocked start".into()); }
        let s=Self{n,water_enabled:stage.water_enabled,layers,bz:0,bp,reached:0,clear:false};
        let mut t=s.clone();
        if t.settle(|_,_|{})!=0 { return Err("unstable start".into()); }
        Ok(s)
    }
    // Fixed and movable pieces remain distinct; identical unordered piece configurations merge.
    // Original piece order is retained in the actual state for replayable JS action indices.
    fn key(&self)->Vec<u64> {
        let mut out=vec![self.n as u64,self.layers.len() as u64,self.water_enabled as u64,
            self.bz as u64,self.bp,self.reached as u64,self.clear as u64];
        for l in &self.layers {
            out.extend([l.holes,l.water,l.pieces.len() as u64]);
            let mut fixed:Vec<_>=l.pieces.iter().filter(|p|p.fixed).map(|p|p.mask).collect();
            let mut movable:Vec<_>=l.pieces.iter().filter(|p|!p.fixed).map(|p|p.mask).collect();
            fixed.sort_unstable(); movable.sort_unstable();
            out.push(fixed.len() as u64);out.extend(fixed);out.extend(movable);
        } out
    }
    pub fn snapshot(&self)->serde_json::Value {
        let layers:Vec<_>=self.layers.iter().map(|l|serde_json::json!({
            "holes":points(self.n,l.holes),
            "blocks":l.pieces.iter().map(|p|serde_json::json!({"fixed":p.fixed,"cells":points(self.n,p.mask)})).collect::<Vec<_>>()
        })).collect();
        let waters:Vec<_>=self.layers.iter().enumerate().flat_map(|(z,l)|
            points(self.n,l.water).into_iter().map(move|p|serde_json::json!({"z":z,"p":p}))).collect();
        serde_json::json!({"n":self.n,"layers":layers,"ball":{"z":self.bz,"p":points(self.n,self.bp)[0]},
            "waters":waters,"reached":self.reached,"clear":self.clear,"waterEnabled":self.water_enabled})
    }
    pub fn legal(&self,a:Action)->bool {
        if self.clear {return false;}
        let z=match a {Action::Rotate{z,..}|Action::Move{z,..}|Action::Insert{z,..}=>z};
        if z>self.reached||z>=self.layers.len(){return false;}
        let l=&self.layers[z];
        match a {
            Action::Rotate{d,..}=>d==1||d == -1,
            Action::Move{i,d,..}=>{
                let Some(p)=l.pieces.get(i) else{return false;};
                if p.fixed{return false;}
                let other=(l.occupied()&!p.mask)|l.water|if self.bz==z{self.bp}else{0};
                shifted(self.n,p.mask,d).is_some_and(|m|m&other==0)
            },
            Action::Insert{p,..}=>self.water_enabled&&z==0&&bit(self.n,p)
                .is_some_and(|m|l.holes&m!=0&&(l.occupied()|l.water)&m==0),
        }
    }
    pub fn actions(&self)->Vec<Action> {
        if self.clear{return vec![];}
        let mut a=Vec::new();
        for z in 0..=self.reached {
            for d in [-1,1]{a.push(Action::Rotate{z,d});}
            for (i,p) in self.layers[z].pieces.iter().enumerate(){
                if !p.fixed{for d in 0..4{a.push(Action::Move{z,i,d});}}
            }
        }
        if self.water_enabled{for p in points(self.n,self.layers[0].holes){a.push(Action::Insert{z:0,p});}}
        a.retain(|&x|self.legal(x));a
    }
    pub fn apply(&self,a:Action)->Option<Self>{self.apply_traced(a,|_,_|{})}
    pub fn apply_traced<F:FnMut(&Self,&str)>(&self,a:Action,mut trace:F)->Option<Self>{
        if !self.legal(a){return None;}
        let mut s=self.clone();
        let kind=match a{
            Action::Rotate{z,d}=>{let l=&mut s.layers[z];l.holes=rotated(s.n,l.holes,d);
                l.water=rotated(s.n,l.water,d);for p in &mut l.pieces{p.mask=rotated(s.n,p.mask,d);}
                if s.bz==z{s.bp=rotated(s.n,s.bp,d);} "rotate"},
            Action::Move{z,i,d}=>{let p=&mut s.layers[z].pieces[i];p.mask=shifted(s.n,p.mask,d).unwrap();"move"},
            Action::Insert{z,p}=>{s.layers[z].water|=bit(s.n,p).unwrap();"insert"},
        };
        trace(&s,kind);s.settle(trace);Some(s)
    }
    // One simultaneous step. Water dependencies resolve in the forward direction before ball support.
    fn step(&mut self,fall:bool)->Option<&'static str>{
        let len=self.layers.len();let n=self.n;
        let occ:Vec<_>=self.layers.iter().map(BoardLayer::occupied).collect();
        let mut wm=vec![0u64;len];
        if fall{
            for z in (0..len).rev(){
                let l=&self.layers[z];
                wm[z]=l.water&l.holes;
                if z+1<len{wm[z]&=!(occ[z+1]|(self.layers[z+1].water&!wm[z+1]));}
            }
        }else{
            let bottom=((1u64<<n)-1)<<(n*(n-1));
            for z in 0..len{
                let l=&self.layers[z];let mut m=l.water&!bottom&!(occ[z]>>n);
                loop{let q=m&!((l.water&!m)>>n);if q==m{break;}m=q;}
                wm[z]=m;
            }
        }
        let z=self.bz;let p=self.bp;
        let ball=if fall{
            self.layers[z].holes&p!=0&&(self.layers[z].water&!wm[z]&p)==0
                &&(z+1==len||(occ[z+1]|(self.layers[z+1].water&!wm[z+1]))&p==0)
        }else{shifted(n,p,2).is_some_and(|q|q&occ[z]==0)};
        if !ball&&wm.iter().all(|&m|m==0){return None;}
        for j in 0..len{
            let incoming=if fall{if j==0{0}else{wm[j-1]}}else{wm[j]<<n};
            self.layers[j].water=(self.layers[j].water&!wm[j])|incoming;
        }
        if ball{
            if fall{if z+1==len{self.clear=true;return Some("goal");}
                self.bz+=1;self.reached=self.reached.max(self.bz);return Some("fall");}
            self.bp<<=n;return Some("slide");
        }
        Some(if fall{"water-fall"}else{"water-slide"})
    }
    fn rise(&mut self)->bool{
        let z=self.bz;let p=self.bp;
        if z>0&&self.layers[z].water&p!=0&&self.layers[z-1].holes&p!=0
            &&self.layers[z-1].occupied()&p==0{self.bz-=1;true}else{false}
    }
    fn settle<F:FnMut(&Self,&str)>(&mut self,mut trace:F)->usize{
        let mut count=0;
        // Water z/y and ball y are monotone between player actions. Rise is a separate phase.
        'outer:loop{
            while !self.clear{if let Some(k)=self.step(true){count+=1;trace(self,k);}else{break;}}
            if self.clear{break;}
            if let Some(k)=self.step(false){count+=1;trace(self,k);continue 'outer;}
            while self.rise(){count+=1;trace(self,"rise");}
            if let Some(k)=self.step(false){count+=1;trace(self,k);continue 'outer;}
            break;
        }count
    }
}
#[derive(Debug,Serialize)]
pub struct Solution{pub status:&'static str,pub path:Vec<Action>,pub visited:usize,pub expanded:usize}
// Original implementation retained for controlled benchmarks and regression checks.
pub fn solve_baseline(root:State,cap:usize)->Solution{
    if cap==0{return Solution{status:"limit",path:vec![],visited:0,expanded:0};}
    struct Node{state:State,parent:usize,action:Option<Action>}
    let mut seen=HashSet::new();seen.insert(root.key());
    let mut nodes=vec![Node{state:root,parent:0,action:None}];let mut i=0;
    while i<nodes.len(){
        if nodes[i].state.clear{
            let mut path=Vec::new();let mut j=i;
            while let Some(a)=nodes[j].action{path.push(a);j=nodes[j].parent;}
            path.reverse();return Solution{status:"solved",path,visited:seen.len(),expanded:i};
        }
        let mut limited=false;
        for a in nodes[i].state.actions(){
            let next=nodes[i].state.apply(a).unwrap();let k=next.key();
            if seen.contains(&k){continue;}
            // All earlier BFS layers were complete. Do not label a truncated search unsolvable.
            if seen.len()>=cap{limited=true;continue;}
            seen.insert(k);nodes.push(Node{state:next,parent:i,action:Some(a)});
        }
        if limited{return Solution{status:"limit",path:vec![],visited:seen.len(),expanded:i+1};}
        i+=1;
    }
    Solution{status:"unsolvable",path:vec![],visited:seen.len(),expanded:i}
}

// Per-search dictionary: every distinct piece mask reachable by a translation or rotation
// of an initial piece receives a unique u16 ID. No probabilistic hash-only merging.
struct KeyCodec { ids:HashMap<u64,u16>, wet:bool }
impl KeyCodec {
    fn new(root:&State)->Self{
        let n=root.n;
        let mut masks=HashSet::new();
        for l in &root.layers{for p in &l.pieces{
            let mut m=p.mask;
            for _ in 0..4{
                let ps=points(n,m);
                let min_x=ps.iter().map(|p|p[0]).min().unwrap();
                let min_y=ps.iter().map(|p|p[1]).min().unwrap();
                let max_x=ps.iter().map(|p|p[0]).max().unwrap()-min_x;
                let max_y=ps.iter().map(|p|p[1]).max().unwrap()-min_y;
                let norm:Vec<_>=ps.iter().map(|p|[p[0]-min_x,p[1]-min_y]).collect();
                for y in 0..n-max_y{for x in 0..n-max_x{
                    let mut q=0u64;
                    for p in &norm{q|=bit(n,[p[0]+x,p[1]+y]).unwrap();}
                    masks.insert(q);
                }}
                m=rotated(n,m,1);
            }
        }}
        let mut masks:Vec<_>=masks.into_iter().collect();masks.sort_unstable();
        // Arbitrary multi-layer catalogs may exceed 65536 masks. Fall back rather than truncate.
        let ids=if masks.len()<=u16::MAX as usize+1{
            masks.into_iter().enumerate().map(|(i,m)|(m,i as u16)).collect()
        }else{HashMap::new()};
        Self{ids,wet:root.water_enabled||root.layers.iter().any(|l|l.water!=0)}
    }
    fn key(&self,s:&State)->Box<[u16]>{
        let mut v=Vec::with_capacity(4+s.layers.iter().map(|l|4+if self.wet{4}else{0}+l.pieces.len()).sum::<usize>());
        v.extend([s.bz as u16,s.bp.trailing_zeros()as u16,s.reached as u16,s.clear as u16]);
        for l in &s.layers{
            for k in 0..4{v.push((l.holes>>(16*k))as u16);}
            if self.wet{for k in 0..4{v.push((l.water>>(16*k))as u16);}}
            // Counts of fixed and movable blocks per layer cannot change within one search.
            for fixed in [true,false]{
                let start=v.len();
                v.extend(l.pieces.iter().filter(|p|p.fixed==fixed).map(|p|self.ids[&p.mask]));
                v[start..].sort_unstable();
            }
        }
        v.into_boxed_slice()
    }
}
fn pack_move(a:Action)->u32{
    match a{
        Action::Rotate{z,d}=>((z as u32)<<8)|if d==1{1}else{0},
        Action::Move{z,i,d}=> (1<<16)|((z as u32)<<8)|((i as u32)<<2)|d as u32,
        Action::Insert{z,p}=> (2<<16)|((z as u32)<<8)|((p[1]as u32)<<3)|p[0]as u32,
    }
}
fn unpack_move(v:u32)->Action{
    let z=((v>>8)&255)as usize;
    match v>>16{
        0=>Action::Rotate{z,d:if v&1==1{1}else{-1}},
        1=>Action::Move{z,i:((v>>2)&63)as usize,d:(v&3)as usize},
        2=>Action::Insert{z,p:[(v&7)as usize,((v>>3)&7)as usize]},
        _=>unreachable!()
    }
}
pub fn solve(root:State,cap:usize)->Solution{
    if cap==0{return Solution{status:"limit",path:vec![],visited:0,expanded:0};}
    let codec=KeyCodec::new(&root);
    if codec.ids.is_empty()&&root.layers.iter().any(|l|!l.pieces.is_empty())||cap>u32::MAX as usize{
        return solve_baseline(root,cap);
    }
    // Only the frontier retains full states; expanded states are dropped immediately.
    // An 8-byte record suffices for each discovered state's parent and replay action.
    let mut history:Vec<[u32;2]>=vec![[0,0]];
    let mut seen=HashSet::new();seen.insert(codec.key(&root));
    let mut queue=VecDeque::from([(0u32,root)]);
    let mut expanded=0;
    while let Some((i,state))=queue.pop_front(){
        if state.clear{
            let mut path=Vec::new();let mut j=i;
            while j!=0{let [parent,a]=history[j as usize];path.push(unpack_move(a));j=parent;}
            path.reverse();return Solution{status:"solved",path,visited:seen.len(),expanded};
        }
        let mut limited=false;
        for a in state.actions(){
            let next=state.apply(a).unwrap();let k=codec.key(&next);
            if seen.contains(&k){continue;}
            if seen.len()>=cap{limited=true;continue;}
            seen.insert(k);
            let j=history.len()as u32;
            history.push([i,pack_move(a)]);queue.push_back((j,next));
        }
        expanded+=1;
        if limited{return Solution{status:"limit",path:vec![],visited:seen.len(),expanded};}
    }
    Solution{status:"unsolvable",path:vec![],visited:seen.len(),expanded}
}


// Dry puzzles: the ball never rises, and previous layers can no longer influence it.
// The estimate is a lower bound, not a prediction of the actual remaining moves.
fn dry_bound(s:&State)->Option<usize>{
    if s.clear{return Some(0);}
    let l=&s.layers[s.bz];let n=s.n;
    let fixed=l.pieces.iter().filter(|p|p.fixed).fold(0,|m,p|m|p.mask);
    let movable:Vec<u64>=l.pieces.iter().filter(|p|!p.fixed).map(|p|p.mask).collect();
    let free=all(n)&!l.occupied();
    let left_col=left(n);let right_col=left_col<<(n-1);
    let neighbors=|m:u64|((m&!left_col)>>1)|((m&!right_col)<<1)|(m>>n)|(m<<n);
    // Flood free cells; entering any movable piece costs one relaxed block move.
    // Every piece is edge-connected, so once entered, all its cells are reachable for free.
    // Fixed pieces cannot be crossed. This relaxation ignores blocking of moved pieces
    // and allows arbitrary stops and motion directions.
    let mut reached=s.bp;
    let mut cost=0usize;
    let mut best=usize::MAX;
    let bp=s.bp.trailing_zeros()as usize;let bx=bp%n;let by=bp/n;
    loop{
        loop{let next=reached|(neighbors(reached)&free);if next==reached{break;}reached=next;}
        for [x,y] in points(n,reached&l.holes){
            // Local layer coordinates are fixed at the current orientation.
            // To move toward -y requires >=2 quarter turns; a nonzero x displacement >=1.
            let turns=if y<by{2}else if x!=bx{1}else{0};
            best=best.min(cost+turns);
        }
        if cost>=best{break;}
        let adjacent=neighbors(reached)&!fixed;
        let mut next=reached;
        for &m in &movable{if adjacent&m!=0{next|=m;}}
        if next==reached{break;}
        reached=next;cost+=1;
    }
    if best==usize::MAX{None}else{Some(best.max(1))}
}
impl KeyCodec {
    fn dry_key(&self,s:&State)->Box<[u16]>{
        // Current and untouched future layers only. Future layers are retained explicitly
        // to make the equivalence clear; earlier layers are irrelevant in dry puzzles.
        let mut v=vec![s.bz as u16,s.bp.trailing_zeros()as u16,s.clear as u16];
        for l in &s.layers[s.bz..]{
            for k in 0..4{v.push((l.holes>>(16*k))as u16);}
            for fixed in [true,false]{
                let start=v.len();
                v.extend(l.pieces.iter().filter(|p|p.fixed==fixed).map(|p|self.ids[&p.mask]));
                v[start..].sort_unstable();
            }
        }v.into_boxed_slice()
    }
}
pub fn solve_astar(root:State,cap:usize)->Solution{
    if cap==0{return Solution{status:"limit",path:vec![],visited:0,expanded:0};}
    let codec=KeyCodec::new(&root);
    // The dry bound and ignoring past layers are not sound in the presence of rising water.
    if codec.wet||(codec.ids.is_empty()&&root.layers.iter().any(|l|!l.pieces.is_empty()))||cap>u32::MAX as usize{
        return solve(root,cap);
    }
    let Some(h)=dry_bound(&root)else{return Solution{status:"unsolvable",path:vec![],visited:1,expanded:0};};
    struct Node{state:State,g:usize}
    let mut best:HashMap<Box<[u16]>,(usize,u32)>=HashMap::new();
    best.insert(codec.dry_key(&root),(0,0));
    let mut history:Vec<[u32;2]>=vec![[0,0]];
    let mut open:BinaryHeap<Reverse<(usize,usize,u32)>>=BinaryHeap::new();
    let mut nodes:HashMap<u32,Node>=HashMap::new();
    open.push(Reverse((h,h,0)));nodes.insert(0,Node{state:root,g:0});
    let mut expanded=0;
    while let Some(Reverse((_,_,i)))=open.pop(){
        let Some(Node{state,g})=nodes.remove(&i)else{continue;};
        if best.get(&codec.dry_key(&state))!=Some(&(g,i)){continue;}
        if state.clear{
            let mut path=Vec::new();let mut j=i;
            while j!=0{let [parent,a]=history[j as usize];path.push(unpack_move(a));j=parent;}
            path.reverse();return Solution{status:"solved",path,visited:best.len(),expanded};
        }
        expanded+=1;
        // Dry ball can never return to an earlier layer; its actions cannot help the goal.
        for a in state.actions(){
            let z=match a{Action::Rotate{z,..}|Action::Move{z,..}|Action::Insert{z,..}=>z};
            if z!=state.bz{continue;}
            let next=state.apply(a).unwrap();let k=codec.dry_key(&next);
            let ng=g+1;
            if best.get(&k).is_some_and(|&(old,_)|old<=ng){continue;}
            let Some(nh)=dry_bound(&next)else{continue;};
            // Limit the number of history records, including reopened nodes, to bound memory.
            // Never claim a shortest path or unsolvability after discarding a viable successor.
            if history.len()>=cap{return Solution{status:"limit",path:vec![],visited:best.len(),expanded};}
            let j=history.len()as u32;
            if let Some((_,old))=best.insert(k,(ng,j)){nodes.remove(&old);}
            history.push([i,pack_move(a)]);
            nodes.insert(j,Node{state:next,g:ng});open.push(Reverse((ng+nh,nh,j)));
        }
    }
    Solution{status:"unsolvable",path:vec![],visited:best.len(),expanded}
}

#[derive(Clone,Debug,Deserialize)]
pub struct Shape { pub id:String,pub cells:Vec<Point> }
pub fn shapes()->Result<Vec<Shape>,String>{
    serde_json::from_str(include_str!("../shapes.json")).map_err(|e|e.to_string())
}
pub fn orientations(shape:&Shape)->Vec<Vec<Point>>{
    let mut p:Vec<[i32;2]>=shape.cells.iter().map(|&[x,y]|[x as i32,y as i32]).collect();
    let mut out=Vec::new();
    for _ in 0..4{
        let x=p.iter().map(|v|v[0]).min().unwrap_or(0);
        let y=p.iter().map(|v|v[1]).min().unwrap_or(0);
        let mut q:Vec<Point>=p.iter().map(|v|[(v[0]-x)as usize,(v[1]-y)as usize]).collect();
        q.sort_unstable();if !out.contains(&q){out.push(q);}
        p=p.iter().map(|&[x,y]|[-y,x]).collect();
    }out
}
pub fn dense_candidate(n:usize,percent:usize,seed:u64)->Result<Stage,String>{
    dense_candidate_at(n,percent,seed,None)
}
pub fn dense_candidate_at(n:usize,percent:usize,seed:u64,arrival:Option<Point>)->Result<Stage,String>{
    if !(2..=8).contains(&n)||!(50..=95).contains(&percent){return Err("size 2..8, occupancy 50..95".into());}
    let mut rng=seed;
    let mut rnd=|max:usize|{rng=rng.wrapping_mul(6364136223846793005).wrapping_add(1);((rng>>32)as usize)%max};
    let default_start=[rnd(n),n-1];let start=arrival.unwrap_or(default_start);let mut used=bit(n,start).ok_or("arrival outside board")?;
    let catalog=shapes()?;let mut placements=Vec::new();
    for sh in &catalog{for q in orientations(sh){
        for y in 0..n{for x in 0..n{
            let cells:Vec<_>=q.iter().map(|p|[p[0]+x,p[1]+y]).collect();
            if let Ok(m)=mask(n,&cells){placements.push((m,cells));}
        }}
    }}
    let target=(n*n*percent/100).min(n*n-2);let mut blocks=Vec::new();
    while used.count_ones()as usize-1<target{
        let remaining=target+1-used.count_ones()as usize;
        let options:Vec<_>=placements.iter().filter(|(m,_)|*m&used==0&&m.count_ones()as usize<=remaining).collect();
        if options.is_empty(){return Err("packing failed".into());}
        let (m,c)=options[rnd(options.len())];used|=*m;blocks.push(Block{fixed:false,cells:c.clone()});
    }
    let holes:Vec<_>=points(n,all(n)&!bit(n,start).unwrap());
    let goal=holes[rnd(holes.len())];
    Ok(Stage{name:format!("dense-{n}-{percent}-{seed}"),n,start,layers:vec![Layer{holes:vec![goal],blocks}],water_enabled:false})
}

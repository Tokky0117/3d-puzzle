pub mod natural_move_resolution;
#[path="vendor/gamefactory/generation.rs"]
pub mod gamefactory_generation;
#[path="vendor/gamefactory/search.rs"]
mod gamefactory_search;
use serde::{Deserialize, Serialize};
use std::collections::{HashSet, HashMap, VecDeque, BinaryHeap};
use std::cmp::Reverse;

// Three little-endian 64-bit words, enough for all 144 cells of a 12x12 board.
// Logical masks are always restricted to valid board cells. Shift across word boundaries.
#[derive(Clone,Copy,Debug,PartialEq,Eq,Hash,PartialOrd,Ord)]
struct Mask([u64;3]);
impl Mask {
    const ZERO:Self=Self([0;3]);
    const ONE:Self=Self([1,0,0]);
    const FULL:Self=Self([u64::MAX;3]);
    fn from_usize(v:usize)->Self{Self([v as u64,0,0])}
    fn count_ones(self)->u32{self.0.iter().map(|x|x.count_ones()).sum()}
    fn trailing_zeros(self)->usize{
        for (i,w) in self.0.iter().enumerate(){if *w!=0{return i*64+w.trailing_zeros()as usize;}}
        192
    }
    fn low(n:usize)->Self{!(Self::FULL<<n)}
    fn word16(self,k:usize)->u16{(self.0[k/4]>>(16*(k%4)))as u16}
}
impl std::ops::BitOr for Mask{type Output=Self;fn bitor(self,r:Self)->Self{Self([self.0[0]|r.0[0],self.0[1]|r.0[1],self.0[2]|r.0[2]])}}
impl std::ops::BitAnd for Mask{type Output=Self;fn bitand(self,r:Self)->Self{Self([self.0[0]&r.0[0],self.0[1]&r.0[1],self.0[2]&r.0[2]])}}
impl std::ops::Not for Mask{type Output=Self;fn not(self)->Self{Self([!self.0[0],!self.0[1],!self.0[2]])}}
impl std::ops::BitOrAssign for Mask{fn bitor_assign(&mut self,r:Self){*self=*self|r;}}
impl std::ops::BitAndAssign for Mask{fn bitand_assign(&mut self,r:Self){*self=*self&r;}}
impl std::ops::Shl<usize> for Mask{
    type Output=Self;
    fn shl(self,s:usize)->Self{
        if s>=192{return Self::ZERO;}
        let q=s/64;let r=s%64;let mut out=[0;3];
        for i in q..3{
            out[i]=self.0[i-q]<<r;
            if r!=0&&i>q{out[i]|=self.0[i-q-1]>>(64-r);}
        }
        Self(out)
    }
}
impl std::ops::Shr<usize> for Mask{
    type Output=Self;
    fn shr(self,s:usize)->Self{
        if s>=192{return Self::ZERO;}
        let q=s/64;let r=s%64;let mut out=[0;3];
        for i in 0..3-q{
            out[i]=self.0[i+q]>>r;
            if r!=0&&i+q+1<3{out[i]|=self.0[i+q+1]<<(64-r);}
        }
        Self(out)
    }
}
impl std::ops::ShlAssign<usize> for Mask{fn shl_assign(&mut self,s:usize){*self=*self<<s;}}

pub type Point = [usize; 2];
#[derive(Clone,Debug,Serialize,Deserialize)]
pub struct InitialWater{pub z:usize,pub p:Point}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Block { pub fixed: bool, pub cells: Vec<Point> }
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Layer { pub holes: Vec<Point>, pub blocks: Vec<Block> }
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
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
struct Piece { mask: Mask, fixed: bool }
#[derive(Clone, Debug)]
struct BoardLayer { holes: Mask, pieces: Vec<Piece>, water: Mask }
impl BoardLayer {
    fn occupied(&self) -> Mask { self.pieces.iter().fold(Mask::ZERO, |m,p| m|p.mask) }
}
#[derive(Clone, Debug)]
pub struct State {
    n: usize, water_enabled: bool, layers: Vec<BoardLayer>,
    bz: usize, bp: Mask, reached: usize, clear: bool,
}
fn bit(n:usize, p:Point) -> Option<Mask> {
    if p[0]<n && p[1]<n { Some(Mask::ONE << (p[1]*n+p[0])) } else { None }
}
fn mask(n:usize, ps:&[Point]) -> Result<Mask,String> {
    let mut m=Mask::ZERO;
    for &p in ps { let b=bit(n,p).ok_or("point outside board")?;
        if m&b!=Mask::ZERO { return Err("duplicate point".into()); } m|=b; }
    Ok(m)
}
fn points(n:usize, mut m:Mask) -> Vec<Point> {
    let mut out=Vec::new();
    while m!=Mask::ZERO { let i=m.trailing_zeros(); m.0[i/64]&=m.0[i/64]-1; out.push([i%n,i/n]); } out
}
fn all(n:usize)->Mask { Mask::low(n*n) }
fn left(n:usize)->Mask { (0..n).fold(Mask::ZERO,|m,y|m|(Mask::ONE<<(y*n))) }
fn shifted(n:usize,m:Mask,d:usize)->Option<Mask> {
    let l=left(n); let r=l<<(n-1); let top=Mask::low(n); let bottom=top<<(n*(n-1));
    match d { 0 if m&top==Mask::ZERO=>Some(m>>n), 1 if m&r==Mask::ZERO=>Some(m<<1),
        2 if m&bottom==Mask::ZERO=>Some(m<<n), 3 if m&l==Mask::ZERO=>Some(m>>1), _=>None }
}
fn rotated(n:usize,mut m:Mask,d:i8)->Mask {
    let mut out=Mask::ZERO;
    while m!=Mask::ZERO{
        let i=m.trailing_zeros();m.0[i/64]&=m.0[i/64]-1;
        let x=i%n;let y=i/n;
        let j=if d==1{x*n+n-1-y}else{(n-1-x)*n+y};
        out|=Mask::ONE<<j;
    }
    out
}
fn connected(n:usize,m:Mask)->bool {
    if m==Mask::ZERO { return false; }
    let mut seen=Mask::ONE<<m.trailing_zeros();
    loop {
        let l=left(n); let r=l<<(n-1);
        let next=(seen|((seen&!l)>>1)|((seen&!r)<<1)|(seen>>n)|(seen<<n))&m;
        if next==seen { return seen==m; } seen=next;
    }
}
impl State {
    pub fn new(stage:&Stage)->Result<Self,String> {Self::new_with_waters(stage,&[])}
    fn new_with_waters(stage:&Stage,waters:&[InitialWater])->Result<Self,String>{
        let n=stage.n;
        if !(2..=12).contains(&n)||stage.layers.is_empty()||stage.layers.len()>5 {
            return Err("supported size: 2..12, layers: 1..5".into());
        }
        let mut layers=Vec::new();
        for (z,l) in stage.layers.iter().enumerate() {
            let holes=mask(n,&l.holes)?;
            if holes==Mask::ZERO||(z+1==stage.layers.len()&&holes.count_ones()!=1) {
                return Err("invalid holes".into());
            }
            let mut pieces=Vec::new(); let mut occ=Mask::ZERO;
            for b in &l.blocks {
                let m=mask(n,&b.cells)?;
                if !connected(n,m)||occ&m!=Mask::ZERO { return Err("invalid block".into()); }
                occ|=m; pieces.push(Piece{mask:m,fixed:b.fixed});
            }
            layers.push(BoardLayer{holes,pieces,water:Mask::ZERO});
        }
        let bp=bit(n,stage.start).ok_or("bad start")?;
        if layers[0].occupied()&bp!=Mask::ZERO { return Err("blocked start".into()); }
        if stage.water_enabled&&!waters.is_empty(){return Err("initial water and insertion cannot coexist".into());}
        for w in waters{
            let b=bit(n,w.p).ok_or("invalid initial water")?;
            let l=layers.get_mut(w.z).ok_or("invalid initial water layer")?;
            if (l.occupied()|l.water)&b!=Mask::ZERO{return Err("blocked or duplicate initial water".into());}
            l.water|=b;
        }
        let s=Self{n,water_enabled:stage.water_enabled,layers,bz:0,bp,reached:0,clear:false};
        let mut t=s.clone();
        if t.settle(|_,_|{})!=0 { return Err("unstable start".into()); }
        Ok(s)
    }
    // Fixed and movable pieces remain distinct; identical unordered piece configurations merge.
    // Original piece order is retained in the actual state for replayable JS action indices.
    fn key(&self)->Vec<Mask> {
        let mut out=vec![Mask::from_usize(self.n),Mask::from_usize(self.layers.len()),Mask::from_usize(self.water_enabled as usize),
            Mask::from_usize(self.bz),self.bp,Mask::from_usize(self.clear as usize)];
        for l in &self.layers {
            out.extend([l.holes,l.water,Mask::from_usize(l.pieces.len())]);
            let mut fixed:Vec<_>=l.pieces.iter().filter(|p|p.fixed).map(|p|p.mask).collect();
            let mut movable:Vec<_>=l.pieces.iter().filter(|p|!p.fixed).map(|p|p.mask).collect();
            fixed.sort_unstable(); movable.sort_unstable();
            out.push(Mask::from_usize(fixed.len()));out.extend(fixed);out.extend(movable);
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
        if z>self.bz||z>=self.layers.len(){return false;}
        let l=&self.layers[z];
        match a {
            Action::Rotate{d,..}=>d==1||d == -1,
            Action::Move{i,d,..}=>{
                let Some(p)=l.pieces.get(i) else{return false;};
                if p.fixed{return false;}
                let other=(l.occupied()&!p.mask)|l.water|if self.bz==z{self.bp}else{Mask::ZERO};
                shifted(self.n,p.mask,d).is_some_and(|m|m&other==Mask::ZERO)
            },
            Action::Insert{p,..}=>self.water_enabled&&z==0&&bit(self.n,p)
                .is_some_and(|m|l.holes&m!=Mask::ZERO&&(l.occupied()|l.water)&m==Mask::ZERO),
        }
    }
    pub fn actions(&self)->Vec<Action> {
        if self.clear{return vec![];}
        let mut a=Vec::new();
        for z in 0..=self.bz {
            let l=&self.layers[z];
            let occupied=l.occupied();
            let extras=l.water|if self.bz==z{self.bp}else{Mask::ZERO};
            for d in [-1,1]{a.push(Action::Rotate{z,d});}
            for (i,p) in l.pieces.iter().enumerate(){
                if p.fixed{continue;}
                let other=(occupied&!p.mask)|extras;
                for d in 0..4{
                    if shifted(self.n,p.mask,d).is_some_and(|m|m&other==Mask::ZERO){
                        a.push(Action::Move{z,i,d});
                    }
                }
            }
        }
        if self.water_enabled{
            let l=&self.layers[0];
            for p in points(self.n,l.holes&!(l.occupied()|l.water)){a.push(Action::Insert{z:0,p});}
        }
        a
    }
    pub fn apply(&self,a:Action)->Option<Self>{self.apply_traced(a,|_,_|{})}
    pub fn apply_traced<F:FnMut(&Self,&str)>(&self,a:Action,trace:F)->Option<Self>{
        if !self.legal(a){return None;}
        Some(self.apply_legal(a,trace))
    }
    // Internal use only: actions() has already validated the move.
    fn apply_legal<F:FnMut(&Self,&str)>(&self,a:Action,mut trace:F)->Self{
        let mut s=self.clone();
        let kind=match a{
            Action::Rotate{z,d}=>{let l=&mut s.layers[z];l.holes=rotated(s.n,l.holes,d);
                l.water=rotated(s.n,l.water,d);for p in &mut l.pieces{p.mask=rotated(s.n,p.mask,d);}
                if s.bz==z{s.bp=rotated(s.n,s.bp,d);} "rotate"},
            Action::Move{z,i,d}=>{let p=&mut s.layers[z].pieces[i];p.mask=shifted(s.n,p.mask,d).unwrap();"move"},
            Action::Insert{z,p}=>{s.layers[z].water|=bit(s.n,p).unwrap();"insert"},
        };
        trace(&s,kind);s.settle(trace);s
    }
    // One simultaneous step. Water dependencies resolve in the forward direction before ball support.
    fn step(&mut self,fall:bool,occ:&[Mask;5])->Option<&'static str>{
        let len=self.layers.len();let n=self.n;
        let mut wm=[Mask::ZERO;5];
        if fall{
            for z in (0..len).rev(){
                let l=&self.layers[z];
                wm[z]=l.water&l.holes;
                if z+1<len{let blocked=occ[z+1]|(self.layers[z+1].water&!wm[z+1]);wm[z]&=!blocked;}
            }
        }else{
            let bottom=Mask::low(n)<<(n*(n-1));
            for z in 0..len{
                let l=&self.layers[z];let mut m=l.water&!bottom&!(occ[z]>>n);
                loop{let q=m&!((l.water&!m)>>n);if q==m{break;}m=q;}
                wm[z]=m;
            }
        }
        let z=self.bz;let p=self.bp;
        let ball=if fall{
            self.layers[z].holes&p!=Mask::ZERO&&(self.layers[z].water&!wm[z]&p)==Mask::ZERO
                &&(z+1==len||(occ[z+1]|(self.layers[z+1].water&!wm[z+1]))&p==Mask::ZERO)
        }else{shifted(n,p,2).is_some_and(|q|q&occ[z]==Mask::ZERO)};
        if !ball&&wm.iter().all(|&m|m==Mask::ZERO){return None;}
        for j in 0..len{
            let incoming=if fall{if j==0{Mask::ZERO}else{wm[j-1]}}else{wm[j]<<n};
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
        if z>0&&self.layers[z].water&p!=Mask::ZERO&&self.layers[z-1].holes&p!=Mask::ZERO
            &&self.layers[z-1].occupied()&p==Mask::ZERO{self.bz-=1;true}else{false}
    }
    fn settle<F:FnMut(&Self,&str)>(&mut self,mut trace:F)->usize{
        // Blocks do not move during settling. Compute their occupancy once,
        // not once per fall/slide frame, and use stack storage for <=5 layers.
        let mut occ=[Mask::ZERO;5];
        for (z,l) in self.layers.iter().enumerate(){occ[z]=l.occupied();}
        let mut count=0;
        // Water z/y and ball y are monotone between player actions. Rise is a separate phase.
        'outer:loop{
            while !self.clear{if let Some(k)=self.step(true,&occ){count+=1;trace(self,k);}else{break;}}
            if self.clear{break;}
            if let Some(k)=self.step(false,&occ){count+=1;trace(self,k);continue 'outer;}
            while self.rise(){count+=1;trace(self,"rise");}
            if let Some(k)=self.step(false,&occ){count+=1;trace(self,k);continue 'outer;}
            break;
        }count
    }
}
#[derive(Debug,Serialize)]
pub struct Solution{pub status:&'static str,pub path:Vec<Action>,pub visited:usize,pub expanded:usize}
// Original implementation retained for controlled benchmarks and regression checks.
pub fn solve_baseline(root:State,cap:usize)->Solution{
    from_search_result(gamefactory_search::bounded_bfs(root,cap,State::key,|s|s.clear,State::actions,|s,a|Some(s.apply(a).unwrap())))
}
fn from_search_result(r:gamefactory_search::SearchResult<Action>)->Solution{
    Solution{status:r.status,path:r.path,visited:r.visited,expanded:r.expanded}
}
#[cfg(test)]
fn solve_baseline_reference(root:State,cap:usize)->Solution{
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
// Fixed blocks cannot translate. Their exact ordered masks have only four
// possible orientations per floor. Canonical IDs preserve the former sorted
// fixed-piece key equivalence, including rotationally symmetric patterns.
#[derive(Clone)]
struct FixedOrbit {
    indices:Vec<usize>, patterns:[Vec<Mask>;4], canonical:[u16;4],
}
impl FixedOrbit {
    fn new(n:usize,l:&BoardLayer)->Self{
        let indices:Vec<_>=l.pieces.iter().enumerate().filter_map(|(i,p)|p.fixed.then_some(i)).collect();
        let mut patterns:[Vec<Mask>;4]=std::array::from_fn(|_|Vec::new());
        patterns[0]=indices.iter().map(|&i|l.pieces[i].mask).collect();
        for d in 1..4{patterns[d]=patterns[d-1].iter().map(|&m|rotated(n,m,1)).collect();}
        let sorted:[Vec<Mask>;4]=std::array::from_fn(|d|{let mut p=patterns[d].clone();p.sort_unstable();p});
        let canonical=std::array::from_fn(|d|(0..=d).find(|&j|sorted[j]==sorted[d]).unwrap() as u16);
        Self{indices,patterns,canonical}
    }
    fn orientation(&self,l:&BoardLayer)->usize{
        (0..4).find(|&d|self.indices.iter().zip(&self.patterns[d]).all(|(&i,&m)|l.pieces[i].mask==m))
            .expect("fixed geometry outside rotation orbit")
    }
    fn width(&self)->usize{usize::from(!self.indices.is_empty())}
}
fn compact_piece_words(l:&BoardLayer)->usize{
    l.pieces.iter().filter(|p|!p.fixed).count()+usize::from(l.pieces.iter().any(|p|p.fixed))
}
// Hole masks rotate as a unit and never translate or change membership.
fn hole_orbits(root:&State)->Vec<[Mask;4]>{
    root.layers.iter().map(|l|{
        let mut orbit=[l.holes;4];
        for d in 1..4{orbit[d]=rotated(root.n,orbit[d-1],1);}
        orbit
    }).collect()
}
fn hole_index(orbit:&[Mask;4],holes:Mask)->u16{
    orbit.iter().position(|&m|m==holes).expect("hole geometry outside rotation orbit") as u16
}
struct KeyCodec { ids:HashMap<Mask,u16>, wet:bool, fixed_orbits:Vec<FixedOrbit>, hole_orbits:Option<Vec<[Mask;4]>> }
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
                    let mut q=Mask::ZERO;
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
        Self{ids,wet:root.water_enabled||root.layers.iter().any(|l|l.water!=Mask::ZERO),fixed_orbits:root.layers.iter().map(|l|FixedOrbit::new(n,l)).collect(),hole_orbits:None}
    }
    fn new_search(root:&State)->Self{
        let mut codec=Self::new(root);
        if codec.wet{codec.hole_orbits=Some(hole_orbits(root));}
        codec
    }
    fn append_pieces(&self,z:usize,l:&BoardLayer,v:&mut Vec<u16>){
        let orbit=&self.fixed_orbits[z];
        if orbit.width()>0{v.push(orbit.canonical[orbit.orientation(l)]);}
        let start=v.len();
        v.extend(l.pieces.iter().filter(|p|!p.fixed).map(|p|self.ids[&p.mask]));
        v[start..].sort_unstable();
    }
    fn key(&self,s:&State)->Box<[u16]>{
        let words=(s.n*s.n+15)/16;
        let hw=if self.hole_orbits.is_some(){1}else{words};
        let mut v=Vec::with_capacity(4+s.layers.iter().map(|l|hw+(if self.wet{words}else{0})+compact_piece_words(l)).sum::<usize>());
        // Keep the existing four-word key header for cache offsets. History is not a logical discriminator.
        v.extend([s.bz as u16,s.bp.trailing_zeros()as u16,0,s.clear as u16]);
        for (z,l) in s.layers.iter().enumerate(){
            if let Some(orbits)=&self.hole_orbits{v.push(hole_index(&orbits[z],l.holes));}
            else{for k in 0..words{v.push(l.holes.word16(k));}}
            if self.wet{for k in 0..words{v.push(l.water.word16(k));}}
            self.append_pieces(z,l,&mut v);
        }
        v.into_boxed_slice()
    }
}
// Frontier storage is separate from the canonical unordered visited key.
// Keep piece IDs in original order so parent actions remain replayable.
// Wet A* retains full logical state, but uses one compact allocation per
// frontier node rather than nested Vecs of 192-bit masks and piece structs.
struct FrontierCodec {
    n:usize, water_enabled:bool, words:usize,
    fixed:Vec<Vec<bool>>, masks:Vec<Mask>, fixed_orbits:Vec<FixedOrbit>, hole_orbits:Option<Vec<[Mask;4]>>
}
impl FrontierCodec{
    fn new(root:&State,key:&KeyCodec)->Self{
        let mut masks=vec![Mask::ZERO;key.ids.len()];
        for (&m,&id) in &key.ids{masks[id as usize]=m;}
        Self{n:root.n,water_enabled:root.water_enabled,words:(root.n*root.n+15)/16,
            fixed:root.layers.iter().map(|l|l.pieces.iter().map(|p|p.fixed).collect()).collect(),masks,fixed_orbits:key.fixed_orbits.clone(),hole_orbits:key.hole_orbits.clone()}
    }
    fn pack(&self,s:&State,key:&KeyCodec)->Box<[u16]>{
        let hw=if self.hole_orbits.is_some(){1}else{self.words};
        let mut v=Vec::with_capacity(4+s.layers.iter().map(|l|hw+self.words+compact_piece_words(l)).sum::<usize>());
        v.extend([s.bz as u16,s.bp.trailing_zeros() as u16,s.reached as u16,s.clear as u16]);
        for (z,l) in s.layers.iter().enumerate(){
            if let Some(orbits)=&self.hole_orbits{v.push(hole_index(&orbits[z],l.holes));}
            else{for i in 0..self.words{v.push(l.holes.word16(i));}}
            for i in 0..self.words{v.push(l.water.word16(i));}
            let orbit=&self.fixed_orbits[z];
            if orbit.width()>0{v.push(orbit.orientation(l) as u16);}
            v.extend(l.pieces.iter().filter(|p|!p.fixed).map(|p|key.ids[&p.mask]));
        }
        v.into_boxed_slice()
    }
    fn unpack(&self,v:&[u16])->State{
        let mut i=4;
        let read_mask=|i:&mut usize|{
            let mut m=Mask::ZERO;
            for j in 0..self.words{m|=Mask::from_usize(v[*i] as usize)<<(j*16);*i+=1;}
            m
        };
        let mut layers=Vec::with_capacity(self.fixed.len());
        for (z,flags) in self.fixed.iter().enumerate(){
            let holes=if let Some(orbits)=&self.hole_orbits{let m=orbits[z][v[i] as usize];i+=1;m}else{read_mask(&mut i)};
            let water=read_mask(&mut i);
            let orbit=&self.fixed_orbits[z];
            let orientation=if orbit.width()>0{let d=v[i] as usize;i+=1;d}else{0};
            let mut fixed_masks=orbit.patterns[orientation].iter();
            let pieces=flags.iter().map(|&fixed|{
                let mask=if fixed{*fixed_masks.next().unwrap()}else{let m=self.masks[v[i] as usize];i+=1;m};
                Piece{mask,fixed}
            }).collect();
            layers.push(BoardLayer{holes,pieces,water});
        }
        debug_assert_eq!(i,v.len());
        State{n:self.n,water_enabled:self.water_enabled,layers,bz:v[0] as usize,
            bp:Mask::ONE<<(v[1] as usize),reached:v[2] as usize,clear:v[3]!=0}
    }
}
// 10 payload bits (8-bit piece index + 2-bit direction, or two 4-bit coordinates),
// 8 layer bits, then action kind. A 144-cell board has at most 144 pieces.
fn pack_move(a:Action)->u32{
    match a{
        Action::Rotate{z,d}=>((z as u32)<<10)|if d==1{1}else{0},
        Action::Move{z,i,d}=> (1<<18)|((z as u32)<<10)|((i as u32)<<2)|d as u32,
        Action::Insert{z,p}=> (2<<18)|((z as u32)<<10)|((p[1]as u32)<<4)|p[0]as u32,
    }
}
fn unpack_move(v:u32)->Action{
    let z=((v>>10)&255)as usize;
    match v>>18{
        0=>Action::Rotate{z,d:if v&1==1{1}else{-1}},
        1=>Action::Move{z,i:((v>>2)&255)as usize,d:(v&3)as usize},
        2=>Action::Insert{z,p:[(v&15)as usize,((v>>4)&15)as usize]},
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
            let path=gamefactory_search::reconstruct_packed(&history,i,unpack_move);
            return Solution{status:"solved",path,visited:seen.len(),expanded};
        }
        let mut limited=false;
        for a in state.actions(){
            let next=state.apply_legal(a,|_,_|{});let k=codec.key(&next);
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
    dry_local_bound(s).map(|h|if s.clear{0}else{h.max(1)})
}
// Raw local cost; the minimum-one floor must be applied to the total,
// not separately before summing different layers' costs.
fn dry_local_bound(s:&State)->Option<usize>{
    if s.clear{return Some(0);}
    let l=&s.layers[s.bz];let n=s.n;
    let fixed=l.pieces.iter().filter(|p|p.fixed).fold(Mask::ZERO,|m,p|m|p.mask);
    let movable:Vec<Mask>=l.pieces.iter().filter(|p|!p.fixed).map(|p|p.mask).collect();
    let free=all(n)&!l.occupied();
    let left_col=left(n);let right_col=left_col<<(n-1);
    let neighbors=|m:Mask|((m&!left_col)>>1)|((m&!right_col)<<1)|(m>>n)|(m<<n);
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
        for &m in &movable{if adjacent&m!=Mask::ZERO{next|=m;}}
        if next==reached{break;}
        reached=next;cost+=1;
    }
    if best==usize::MAX{None}else{Some(best)}
}
// Wet puzzles keep all layers and all water; reached history is diagnostic only. The following
// relaxation is only a lower bound, NOT a decomposition of the search state.
// For every layer from the current ball to the exit, consider the first future
// downward crossing out of that layer. Its last entrance before that crossing
// is either the current ball or a fall from above. In layer-local coordinates
// a fall can enter any rotation of an upper hole; we give all those choices
// for free, including re-entry after rising. Rotations, water, gravity,
// stops, collisions of moved pieces and future-layer locks are relaxed away.
// Fixed pieces remain obstacles. Any initially occupied movable-piece cell
// visited by the ball requires at least one move of that piece. Each connected
// piece may be traversed in its entirety for cost one. Thus the relaxed cost
// per layer cannot exceed actual future block moves on that layer, even if
// the moves are made before entering it. Distinct layers' costs can be summed.
// For a small set of entry candidates, keep their individual coordinates
// rather than merging them before estimating rotation cost. Entries are
// deliberately relaxed to the complete orbit of the previous floor's holes.
// For the last entrance before the first downward crossing, the actual entry
// in current layer-local coordinates is in that orbit. All layer rotations
// between the root and that crossing count, including rotations before entry.
// Net displacement with negative local y requires a direction reversal
// (>=2 quarter turns from the root orientation); nonzero x needs >=1.
// Those rotations and the distinct movable pieces traversed are disjoint
// action costs. Fixed cells cannot be entered in layer-local coordinates.
// A movable block covering an entry must itself be moved at least once.
// For large entry sets retain the cheaper previous relaxation.
fn wet_layer_bound(n:usize,l:&BoardLayer,entries:Mask)->Option<usize>{
    if entries.count_ones()>8{return wet_layer_bound_flood(n,l,entries);}
    let fixed=l.pieces.iter().filter(|p|p.fixed).fold(Mask::ZERO,|m,p|m|p.mask);
    let free=all(n)&!l.occupied();
    let movable:Vec<Mask>=l.pieces.iter().filter(|p|!p.fixed).map(|p|p.mask).collect();
    let lc=left(n);let rc=lc<<(n-1);
    let neighbors=|m:Mask|((m&!lc)>>1)|((m&!rc)<<1)|(m>>n)|(m<<n);
    let mut best=usize::MAX;
    for [bx,by] in points(n,entries&!fixed&all(n)){
        let p=bit(n,[bx,by]).unwrap();
        let mut reached=p;let mut cost=0usize;
        if let Some(&piece)=movable.iter().find(|&&m|m&p!=Mask::ZERO){
            reached=piece;cost=1;
        }
        loop{
            loop{let next=reached|(neighbors(reached)&free);if next==reached{break;}reached=next;}
            for [x,y] in points(n,reached&l.holes){
                let turns=if y<by{2}else if x!=bx{1}else{0};
                best=best.min(cost+turns);
            }
            if cost>=best{break;}
            let adjacent=neighbors(reached)|reached;
            let mut next=reached;
            for &m in &movable{if adjacent&m!=Mask::ZERO{next|=m;}}
            if next==reached{break;}
            reached=next;cost+=1;
        }
    }
    if best==usize::MAX{None}else{Some(best)}
}
fn wet_layer_bound_flood(n:usize,l:&BoardLayer,entries:Mask)->Option<usize>{
    let fixed=l.pieces.iter().filter(|p|p.fixed).fold(Mask::ZERO,|m,p|m|p.mask);
    let free=all(n)&!l.occupied();
    let movable:Vec<Mask>=l.pieces.iter().filter(|p|!p.fixed).map(|p|p.mask).collect();
    let lc=left(n);let rc=lc<<(n-1);
    let neighbors=|m:Mask|((m&!lc)>>1)|((m&!rc)<<1)|(m>>n)|(m<<n);
    let mut reached=entries&!fixed&all(n);
    let mut cost=0;
    loop{
        loop{let next=reached|(neighbors(reached)&free);if next==reached{break;}reached=next;}
        if reached&l.holes!=Mask::ZERO{return Some(cost);}
        let adjacent=neighbors(reached)|reached;
        let mut next=reached;
        for &m in &movable{if adjacent&m!=Mask::ZERO{next|=m;}}
        if next==reached{return None;}
        reached=next;cost+=1;
    }
}
#[cfg(test)]
fn wet_bound(s:&State)->Option<usize>{
    if s.clear{return Some(0);}
    let mut total=0;
    for z in s.bz..s.layers.len(){
        if z==0&&s.bz==0{
            // Before the first fall from the top floor no rise is possible.
            total+=dry_local_bound(s)?;
            continue;
        }
        let mut entries=if z==s.bz{s.bp}else{Mask::ZERO};
        if z>0{
            let mut h=s.layers[z-1].holes;
            for _ in 0..4{entries|=h;h=rotated(s.n,h,1);}
        }
        total+=wet_layer_bound(s.n,&s.layers[z],entries)?;
    }
    Some(total.max(1))
}

// In a no-rise search the ball cannot leave its current layer upward.
// Before its first fall from that layer it must reach a hole by local sliding
// and rotations. Water can delay a fall but cannot move the ball sideways or
// upward within a layer. The dry relaxation therefore bounds this segment.
// For later layers retain the more permissive wet entry bound, including
// possible preparation of a reached layer before arrival. Move costs on
// distinct layers are disjoint.
#[cfg(test)]
fn no_rise_bound(s:&State)->Option<usize>{
    if s.clear{return Some(0);}
    let mut total=dry_local_bound(s)?;
    for z in s.bz+1..s.layers.len(){
        let mut h=s.layers[z-1].holes;
        let mut entries=Mask::ZERO;
        for _ in 0..4{entries|=h;h=rotated(s.n,h,1);}
        total+=wet_layer_bound(s.n,&s.layers[z],entries)?;
    }
    Some(total.max(1))
}

// Bounded exact memoization of per-layer relaxed costs. Geometry-only keys
// exclude water because the relaxation ignores it, NOT because water is
// irrelevant to the real state. Each layer's cache has fixed piece counts.
// Hole rotation orbits are invariant for the entire search.
struct WetBoundCache{
    words:usize, hole_words:usize, offsets:Vec<usize>, counts:Vec<usize>, entry_orbits:Vec<Mask>,
    maps:Vec<HashMap<Box<[u16]>,Option<usize>>>,
    hits:usize, misses:usize,
}
impl WetBoundCache{
    fn new(root:&State)->Self{Self::with_hole_words(root,(root.n*root.n+15)/16)}
    fn for_codec(root:&State,codec:&KeyCodec)->Self{
        if codec.hole_orbits.is_some(){Self::with_hole_words(root,1)}else{Self::new(root)}
    }
    fn with_hole_words(root:&State,hole_words:usize)->Self{
        let words=(root.n*root.n+15)/16;
        let mut offset=4;
        let mut offsets=Vec::new();let mut counts=Vec::new();
        let mut entry_orbits=vec![Mask::ZERO;root.layers.len()];
        for (z,l) in root.layers.iter().enumerate(){
            let count=compact_piece_words(l);offsets.push(offset);counts.push(count);offset+=hole_words+words+count;
            if z+1<root.layers.len(){
                let mut m=l.holes;
                for _ in 0..4{entry_orbits[z+1]|=m;m=rotated(root.n,m,1);}
            }
        }
        Self{words,hole_words,offsets,counts,entry_orbits,maps:(0..root.layers.len()).map(|_|HashMap::new()).collect(),hits:0,misses:0}
    }
    fn bound(&mut self,s:&State,key:&[u16],forbid_rise:bool)->Option<usize>{
        if s.clear{return Some(0);}
        let mut total=0;
        for z in s.bz..s.layers.len(){
            let local=z==s.bz;
            let dry=local&&(forbid_rise||z==0);
            // Distinguish future-layer entry orbit, current ball plus orbit, and
            // no-rise current-layer bound. The ball index fits in 0..144.
            let marker=if !local{u16::MAX}else if dry{256+s.bp.trailing_zeros() as u16}else{s.bp.trailing_zeros() as u16};
            let off=self.offsets[z];let piece_start=off+self.hole_words+self.words;
            let mut k=Vec::with_capacity(1+self.hole_words+self.counts[z]);
            k.push(marker);k.extend_from_slice(&key[off..off+self.hole_words]);
            k.extend_from_slice(&key[piece_start..piece_start+self.counts[z]]);
            let map=&mut self.maps[z];
            let cost=if let Some(&v)=map.get(k.as_slice()){
                self.hits+=1;v
            }else{
                self.misses+=1;
                let v=if dry{dry_local_bound(s)}else{
                    let entries=self.entry_orbits[z]|if local{s.bp}else{Mask::ZERO};
                    wet_layer_bound(s.n,&s.layers[z],entries)
                };
                // Bound cache memory regardless of the global state cap.
                if map.len()>=8192{map.clear();}
                map.insert(k.into_boxed_slice(),v);v
            };
            total+=cost?;
        }
        Some(total.max(1))
    }
}

impl KeyCodec {
    fn dry_key(&self,s:&State)->Box<[u16]>{
        // Current and untouched future layers only. Future layers are retained explicitly
        // to make the equivalence clear; earlier layers are irrelevant in dry puzzles.
        let words=(s.n*s.n+15)/16;
        let mut v=vec![s.bz as u16,s.bp.trailing_zeros()as u16,s.clear as u16];
        for (z,l) in s.layers.iter().enumerate().skip(s.bz){
            for k in 0..words{v.push(l.holes.word16(k));}
            self.append_pieces(z,l,&mut v);
        }v.into_boxed_slice()
    }
}
pub fn solve_astar(root:State,cap:usize)->Solution{
    solve_astar_mode(root,cap,false,None)
}
// Remove only transitions whose real automatic frames include a rise.
// Do not change the settling physics or infer rises from the final layer alone.
pub fn solve_without_rise(root:State,cap:usize)->Solution{
    solve_astar_mode(root,cap,true,None)
}
// Depth-limited existence test: exhaustion only excludes solutions within
// max_moves, not all solutions. Never promote a capped search to a proof.
pub fn solve_without_rise_within(root:State,cap:usize,max_moves:usize)->Solution{
    let Some(upper)=max_moves.checked_add(1)else{return solve_without_rise(root,cap);};
    let mut r=solve_astar_mode(root,cap,true,Some(upper));
    if r.status=="unsolvable"{r.status="no_solution_within";}
    r
}
// The upper bound is admitted only after replaying a legal complete solution
// from the exact root. It prunes branches, not layers or physical states.
pub fn solve_astar_with_witness(root:State,cap:usize,witness:&[Action])->Solution{
    let mut s=root.clone();
    for &a in witness{
        let Some(t)=s.apply(a)else{return solve_astar(root,cap);};
        s=t;
    }
    if !s.clear{return solve_astar(root,cap);}
    let mut result=solve_astar_mode(root,cap,false,Some(witness.len()));
    // The bounded search excludes paths of length >= the verified witness.
    // Exhaustion proves there is no shorter path; reuse the valid witness.
    // A cap or inconsistent root bound must never be upgraded to a proof.
    if result.status=="unsolvable"{result.status="solved";result.path=witness.to_vec();}
    result
}
// A broad witness bound can fill the frontier with states whose f value is
// much larger than the actual optimum. Probe narrower cost windows first.
// Every completed exclusion is a certified lower bound; a capped probe is
// never interpreted as an exclusion. Each probe still uses the exact engine.
#[derive(Debug,Serialize)]
pub struct WindowProbe{
    pub max_moves:usize,pub status:&'static str,pub visited:usize,pub expanded:usize,
}
#[derive(Debug,Serialize)]
pub struct WindowProof{
    pub solution:Solution,pub lower_bound:usize,pub probes:Vec<WindowProbe>,
}
pub fn solve_astar_with_witness_window(root:State,cap:usize,witness:&[Action])->WindowProof{
    solve_astar_with_witness_window_hint(root,cap,witness,0)
}
// A prior exclusion can suggest the first search window. It is NOT trusted
// as a proof by this function; only exclusions completed in this invocation
// contribute to lower_bound. An arbitrary hint cannot certify an optimum.
pub fn solve_astar_with_witness_window_hint(root:State,cap:usize,witness:&[Action],first_min:usize)->WindowProof{
    let mut s=root.clone();
    for &a in witness{
        let Some(t)=s.apply(a)else{return WindowProof{solution:solve_astar(root,cap),lower_bound:0,probes:vec![]};};
        s=t;
    }
    if !s.clear{return WindowProof{solution:solve_astar(root,cap),lower_bound:0,probes:vec![]};}
    if cap==0{return WindowProof{solution:Solution{status:"limit",path:vec![],visited:0,expanded:0},lower_bound:0,probes:vec![]};}
    if witness.is_empty(){return WindowProof{solution:Solution{status:"solved",path:vec![],visited:1,expanded:0},lower_bound:0,probes:vec![]};}
    let mut lo=first_min.min(witness.len()-1);let mut hi=witness.len()-1;
    let mut certified=0usize;
    let mut probes=Vec::new();
    let mut visited=0;let mut expanded=0;
    // The candidate thresholds are inclusive; solve_astar_mode's bound is
    // exclusive. Binary narrowing also makes incomplete audits informative.
    while lo<=hi{
        let depth=lo+(hi-lo)/2;
        let r=solve_astar_mode(root.clone(),cap,false,Some(depth+1));
        visited=visited.max(r.visited);expanded+=r.expanded;
        probes.push(WindowProbe{max_moves:depth,status:r.status,visited:r.visited,expanded:r.expanded});
        match r.status{
            "solved"=>{let lower_bound=r.path.len();return WindowProof{solution:r,lower_bound,probes};},
            "unsolvable"=>{lo=depth+1;certified=lo;},
            _=>{if depth==0{break;}hi=depth-1;},
        }
    }
    let solution=if certified==witness.len(){
        Solution{status:"solved",path:witness.to_vec(),visited,expanded}
    }else{Solution{status:"limit",path:vec![],visited,expanded}};
    WindowProof{solution,lower_bound:certified,probes}
}

#[cfg(test)]
mod window_proof_tests{
    use super::*;
    #[test]
    fn window_proof_matches_exact_and_never_overstates_lower_bound(){
        let data:serde_json::Value=serde_json::from_str(include_str!("../fixtures.json")).unwrap();
        for c in data["cases"].as_array().unwrap(){
            if !c["shortest"].is_number(){continue;}
            let stage:Stage=serde_json::from_value(c["stage"].clone()).unwrap();
            let root=State::new(&stage).unwrap();
            let exact=solve_astar(root.clone(),100_000);
            assert_eq!(exact.status,"solved");
            for cap in [0,1,100_000]{
                let w=solve_astar_with_witness_window(root.clone(),cap,&exact.path);
                assert!(w.lower_bound<=exact.path.len());
                if w.solution.status=="solved"{assert_eq!(w.solution.path.len(),exact.path.len());}
                if cap==100_000{assert_eq!(w.solution.status,"solved");}
                if cap==0{assert_eq!(w.solution.status,"limit");}
                let hinted=solve_astar_with_witness_window_hint(root.clone(),cap,&exact.path,exact.path.len().saturating_add(100));
                assert!(hinted.lower_bound<=exact.path.len());
                if hinted.solution.status=="solved"{assert_eq!(hinted.solution.path.len(),exact.path.len());}
                if cap==100_000{assert_eq!(hinted.solution.status,"solved");}
            }
        }
    }
}
fn solve_astar_mode(root:State,cap:usize,forbid_rise:bool,upper:Option<usize>)->Solution{
    if cap==0{return Solution{status:"limit",path:vec![],visited:0,expanded:0};}
    let codec=KeyCodec::new_search(&root);
    // Choose a conservative wet relaxation and the full key; never omit prior layers when water can rise.
    if (codec.ids.is_empty()&&root.layers.iter().any(|l|!l.pieces.is_empty()))||cap>u32::MAX as usize{
        if forbid_rise{return Solution{status:"limit",path:vec![],visited:0,expanded:0};}
        return solve(root,cap);
    }
    let wet=codec.wet;
    let mut memo=WetBoundCache::for_codec(&root,&codec);
    let mut bound=|s:&State,k:&[u16]|if wet{memo.bound(s,k,forbid_rise)}else{dry_bound(s)};
    let key=|s:&State|if wet{codec.key(s)}else{codec.dry_key(s)};
    let root_key=key(&root);
    let Some(h)=bound(&root,&root_key)else{return Solution{status:if upper.is_some(){"limit"}else{"unsolvable"},path:vec![],visited:1,expanded:0};};
    if upper.is_some_and(|u|h>=u){return Solution{status:"unsolvable",path:vec![],visited:1,expanded:0};}
    // Use the lossless ordered frontier codec for dry single-layer searches too.
    // Leave multi-layer dry storage unchanged until separately benchmarked.
    let packed=wet||root.layers.len()==1;
    enum Stored{Full(State),Packed(Box<[u16]>)}
    let frontier=FrontierCodec::new(&root,&codec);
    let store=|s:State|if packed{Stored::Packed(frontier.pack(&s,&codec))}else{Stored::Full(s)};
    struct Node{state:Stored,g:usize}
    let mut best:HashMap<Box<[u16]>,(usize,u32)>=HashMap::new();
    best.insert(root_key,(0,0));
    let mut history:Vec<[u32;2]>=vec![[0,0]];
    let mut open:BinaryHeap<Reverse<(usize,usize,u32)>>=BinaryHeap::new();
    let mut nodes:HashMap<u32,Node>=HashMap::new();
    open.push(Reverse((h,h,0)));nodes.insert(0,Node{state:store(root),g:0});
    let mut expanded=0;
    while let Some(Reverse((_,_,i)))=open.pop(){
        let Some(Node{state,g})=nodes.remove(&i)else{continue;};
        let state=match state{Stored::Full(s)=>s,Stored::Packed(v)=>frontier.unpack(&v)};
        if best.get(&key(&state))!=Some(&(g,i)){continue;}
        if state.clear{
            let path=gamefactory_search::reconstruct_packed(&history,i,unpack_move);
            return Solution{status:"solved",path,visited:best.len(),expanded};
        }
        expanded+=1;
        // Dry ball can never return to an earlier layer; its actions cannot help the goal.
        for a in state.actions(){
            let z=match a{Action::Rotate{z,..}|Action::Move{z,..}|Action::Insert{z,..}=>z};
            if !wet&&z!=state.bz{continue;}
            let mut rose=false;
            let next=state.apply_legal(a,|_,kind|{if kind=="rise"{rose=true;}});
            if forbid_rise&&rose{continue;}
            let k=key(&next);
            let ng=g+1;
            if best.get(&k).is_some_and(|&(old,_)|old<=ng){continue;}
            let Some(nh)=bound(&next,&k)else{continue;};
            if upper.is_some_and(|u|ng.saturating_add(nh)>=u){continue;}
            // Limit the number of history records, including reopened nodes, to bound memory.
            // Never claim a shortest path or unsolvability after discarding a viable successor.
            if history.len()>=cap{return Solution{status:"limit",path:vec![],visited:best.len(),expanded};}
            let j=history.len()as u32;
            if let Some((_,old))=best.insert(k,(ng,j)){nodes.remove(&old);}
            history.push([i,pack_move(a)]);
            nodes.insert(j,Node{state:store(next),g:ng});open.push(Reverse((ng+nh,nh,j)));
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
    if !(2..=12).contains(&n)||!(50..=95).contains(&percent){return Err("size 2..12, occupancy 50..95".into());}
    let mut rng=gamefactory_generation::SeededRng::new(seed);
    let mut rnd=|max:usize|rng.index(max);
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
        let options:Vec<_>=placements.iter().filter(|(m,_)|*m&used==Mask::ZERO&&m.count_ones()as usize<=remaining).collect();
        if options.is_empty(){return Err("packing failed".into());}
        let (m,c)=options[rnd(options.len())];used|=*m;blocks.push(Block{fixed:false,cells:c.clone()});
    }
    let holes:Vec<_>=points(n,all(n)&!bit(n,start).unwrap());
    let goal=holes[rnd(holes.len())];
    Ok(Stage{name:format!("dense-{n}-{percent}-{seed}"),n,start,layers:vec![Layer{holes:vec![goal],blocks}],water_enabled:false})
}

#[cfg(test)]
mod wide_internal_tests {
    use super::*;
    #[test]
    fn action_packing_wide_coordinates_and_indices(){
        for z in [0,1,254]{
            for i in [0,63,64,99,120,143]{
                for d in 0..4{
                    let a=Action::Move{z,i,d};
                    assert_eq!(serde_json::to_value(a).unwrap(),serde_json::to_value(unpack_move(pack_move(a))).unwrap());
                }
            }
            for p in [[0,0],[7,7],[8,9],[10,10],[11,11]]{
                let a=Action::Insert{z,p};
                assert_eq!(serde_json::to_value(a).unwrap(),serde_json::to_value(unpack_move(pack_move(a))).unwrap());
            }
            for d in [-1,1]{
                let a=Action::Rotate{z,d};
                assert_eq!(serde_json::to_value(a).unwrap(),serde_json::to_value(unpack_move(pack_move(a))).unwrap());
            }
        }
    }
    #[test]
    fn wide_masks_and_keys_preserve_upper_bits(){
        for i in [0,63,64,127,128,143,191]{
            let m=Mask::ONE<<i;
            assert_eq!(m.trailing_zeros(),i);
            assert_eq!(m>>i,Mask::ONE);
            assert_eq!(m.count_ones(),1);
        }
        assert_eq!((Mask::ONE<<63)<<1,Mask::ONE<<64);
        assert_eq!((Mask::ONE<<127)<<1,Mask::ONE<<128);
        assert_eq!((Mask::ONE<<128)>>1,Mask::ONE<<127);
        assert_eq!((Mask::ONE<<64)>>1,Mask::ONE<<63);
        for n in [8,10,11,12]{
            let high=bit(n,[n-1,n-1]).unwrap();
            assert_eq!(all(n).count_ones() as usize,n*n);
            assert_eq!(points(n,high),vec![[n-1,n-1]]);
            assert_eq!(rotated(n,high,-1),bit(n,[n-1,0]).unwrap());
            assert_eq!(shifted(n,high,1),None);
            assert_eq!(shifted(n,high,2),None);
            assert_eq!(shifted(n,high,0),bit(n,[n-1,n-2]));
            assert_eq!(shifted(n,high,3),bit(n,[n-2,n-1]));
        }
        let stage=Stage{name:"key".into(),n:12,start:[11,11],layers:vec![
            Layer{holes:vec![[0,11]],blocks:vec![]}
        ],water_enabled:true};
        let s=State::new(&stage).unwrap();
        let c=KeyCodec::new(&s);
        let mut t=s.clone();t.layers[0].holes=bit(12,[1,11]).unwrap();
        assert_ne!(c.key(&s),c.key(&t));
        assert_ne!(c.dry_key(&s),c.dry_key(&t));
        t=s.clone();t.layers[0].water=bit(12,[10,11]).unwrap();
        assert_ne!(c.key(&s),c.key(&t));
    }
}

#[cfg(test)]
mod wet_tests {
    use super::*;
    #[test]
    fn wet_bound_matches_exact_remaining_costs(){
        let data:serde_json::Value=serde_json::from_str(include_str!("../fixtures.json")).unwrap();
        let mut checked=0;let mut risen=false;let mut with_water=false;
        for c in data["cases"].as_array().unwrap(){
            let stage:Stage=serde_json::from_value(c["stage"].clone()).unwrap();
            if !stage.water_enabled{continue;}
            let mut s=State::new(&stage).unwrap();
            for (i,step) in c["steps"].as_array().unwrap().iter().enumerate(){
                if i%3==0{
                    let b=solve(s.clone(),30_000);
                    let a=solve_astar(s.clone(),30_000);
                    if b.status=="solved"{
                        assert!(wet_bound(&s).unwrap()<=b.path.len(),"{} {}",c["name"],i);
                        if a.status!="limit"{assert_eq!(a.status,"solved");assert_eq!(a.path.len(),b.path.len());}
                    }else if b.status=="unsolvable"{assert_ne!(a.status,"solved");}
                    if a.status=="solved"{
                        let mut t=s.clone();
                        for action in a.path{t=t.apply(action).unwrap();}
                        assert!(t.clear);
                    }
                    checked+=1;
                    risen|=s.bz<s.reached;
                    with_water|=s.layers.iter().any(|l|l.water!=Mask::ZERO);
                }
                let action:Action=serde_json::from_value(step["action"].clone()).unwrap();
                s=s.apply(action).unwrap();
            }
        }
        assert!(checked>=20&&with_water);
        // A dedicated check below also exercises states immediately following a rise,
        // even if the sampled indices above did not land on such a state.
        for c in data["cases"].as_array().unwrap(){
            let stage:Stage=serde_json::from_value(c["stage"].clone()).unwrap();
            if !stage.water_enabled{continue;}
            let mut s=State::new(&stage).unwrap();
            for step in c["steps"].as_array().unwrap(){
                let action:Action=serde_json::from_value(step["action"].clone()).unwrap();
                s=s.apply(action).unwrap();
                if s.bz<s.reached&&!s.clear{
                    risen=true;
                    let b=solve(s.clone(),50_000);let a=solve_astar(s.clone(),50_000);
                    if b.status=="solved"{
                        assert!(wet_bound(&s).unwrap()<=b.path.len());
                        if a.status!="limit"{assert_eq!(a.status,"solved");assert_eq!(a.path.len(),b.path.len());}
                    }
                }
            }
        }
        assert!(risen,"fixture must include a settled state after returning to an earlier layer");
    }
    #[test]
    fn wet_bound_counts_mandatory_block_moves(){
        let stage=Stage{name:"covered goals".into(),n:3,start:[0,2],
            layers:vec![Layer{holes:vec![[2,0]],blocks:vec![Block{fixed:false,cells:vec![[2,0]]}]},
            Layer{holes:vec![[1,1]],blocks:vec![Block{fixed:false,cells:vec![[1,1]]}]}],water_enabled:true};
        let s=State::new(&stage).unwrap();
        // Two mandatory block moves, two top-floor turns, and at least
        // one second-floor turn from any corner to the center.
        assert_eq!(wet_bound(&s),Some(5));
        let a=solve_astar(s.clone(),100_000);let b=solve(s,100_000);
        assert_eq!(a.status,"solved");assert_eq!(b.status,"solved");assert_eq!(a.path.len(),b.path.len());
    }
}

#[cfg(test)]
mod action_cache_tests {
    use super::*;
    #[test]
    fn optimized_actions_match_public_legality(){
        let data:serde_json::Value=serde_json::from_str(include_str!("../fixtures.json")).unwrap();
        for c in data["cases"].as_array().unwrap(){
            let stage:Stage=serde_json::from_value(c["stage"].clone()).unwrap();
            let mut s=State::new(&stage).unwrap();
            for step in c["steps"].as_array().unwrap(){
                let mut expected=Vec::new();
                for z in 0..s.layers.len(){
                    for d in [-1,1]{expected.push(Action::Rotate{z,d});}
                    for i in 0..s.layers[z].pieces.len(){for d in 0..4{expected.push(Action::Move{z,i,d});}}
                }
                for p in points(s.n,s.layers[0].holes){expected.push(Action::Insert{z:0,p});}
                expected.retain(|&a|s.legal(a));
                assert_eq!(serde_json::to_value(s.actions()).unwrap(),serde_json::to_value(expected).unwrap());
                let a:Action=serde_json::from_value(step["action"].clone()).unwrap();
                let next=s.apply(a).unwrap();
                assert_eq!(next.snapshot(),s.apply_legal(a,|_,_|{}).snapshot());
                s=next;
            }
        }
    }
}

#[cfg(test)]
mod necessity_tests {
    use super::*;
    // Independent exhaustive BFS using the uncompressed full state key and public
    // traced transition API. Only a real "rise" frame excludes an edge.
    fn no_rise_bfs(root:State,cap:usize)->(&'static str,usize){
        let mut seen=HashSet::from([root.key()]);
        let mut q=VecDeque::from([(root,0usize)]);
        while let Some((s,g))=q.pop_front(){
            if s.clear{return ("solved",g);}
            for a in s.actions(){
                let mut rise=false;
                let t=s.apply_traced(a,|_,kind|rise|=kind=="rise").unwrap();
                if rise||seen.contains(&t.key()){continue;}
                if seen.len()>=cap{return ("limit",0);}
                seen.insert(t.key());q.push_back((t,g+1));
            }
        }
        ("unsolvable",0)
    }
    #[test]
    fn restricted_search_matches_independent_bfs(){
        let data:serde_json::Value=serde_json::from_str(include_str!("../fixtures.json")).unwrap();
        let mut checked=0;let mut had_rise=false;
        for c in data["cases"].as_array().unwrap(){
            let stage:Stage=serde_json::from_value(c["stage"].clone()).unwrap();
            if !stage.water_enabled||!c["shortest"].is_number(){continue;}
            let s=State::new(&stage).unwrap();
            let ordinary=solve_astar(s.clone(),100_000);
            assert_eq!(ordinary.status,"solved");
            let (status,length)=no_rise_bfs(s.clone(),100_000);
            let restricted=solve_without_rise(s.clone(),100_000);
            if status=="solved"{assert!(no_rise_bound(&s).unwrap()<=length);}
            if status!="limit"&&restricted.status!="limit"{
                assert_eq!(restricted.status,status);
                if status=="solved"{assert_eq!(restricted.path.len(),length);}
            }
            if restricted.status=="solved"{
                let mut t=s.clone();
                for a in restricted.path{
                    t=t.apply_traced(a,|_,kind|assert_ne!(kind,"rise")).unwrap();
                }
                assert!(t.clear);
            }
            let mut t=s;
            for a in ordinary.path{
                t=t.apply_traced(a,|_,kind|had_rise|=kind=="rise").unwrap();
            }
            assert_eq!(solve_without_rise(State::new(&stage).unwrap(),0).status,"limit");
            checked+=1;
        }
        assert_eq!(checked,3);assert!(had_rise);
    }
}

#[cfg(test)]
mod frontier_codec_tests{
    use super::*;
    #[test]
    fn packed_frontier_preserves_piece_order_and_water(){
        let data:serde_json::Value=serde_json::from_str(include_str!("../fixtures.json")).unwrap();
        for c in data["cases"].as_array().unwrap(){
            let stage:Stage=serde_json::from_value(c["stage"].clone()).unwrap();
            let mut s=State::new(&stage).unwrap();
            let key=KeyCodec::new(&s);let codec=FrontierCodec::new(&s,&key);
            for step in c["steps"].as_array().unwrap(){
                let t=codec.unpack(&codec.pack(&s,&key));
                assert_eq!(s.snapshot(),t.snapshot());
                assert_eq!(key.key(&s),key.key(&t));
                let a:Action=serde_json::from_value(step["action"].clone()).unwrap();
                s=s.apply(a).unwrap();assert_eq!(s.snapshot(),t.apply(a).unwrap().snapshot());
            }
            assert_eq!(s.snapshot(),codec.unpack(&codec.pack(&s,&key)).snapshot());
        }
        let stage=Stage{name:"wide packed".into(),n:12,start:[11,11],
            layers:vec![Layer{holes:vec![[10,11]],blocks:vec![]},
                        Layer{holes:vec![[0,0]],blocks:vec![]}],water_enabled:true};
        let s=State::new(&stage).unwrap().apply(Action::Insert{z:0,p:[10,11]}).unwrap();
        let key=KeyCodec::new(&s);let codec=FrontierCodec::new(&s,&key);
        assert_eq!(s.snapshot(),codec.unpack(&codec.pack(&s,&key)).snapshot());
    }
}

#[cfg(test)]
mod bound_cache_tests{
    use super::*;
    #[test]
    fn cached_and_uncached_bounds_are_identical(){
        let data:serde_json::Value=serde_json::from_str(include_str!("../fixtures.json")).unwrap();
        let mut checked=0;let mut hits=0;
        for c in data["cases"].as_array().unwrap(){
            let stage:Stage=serde_json::from_value(c["stage"].clone()).unwrap();
            if !stage.water_enabled{continue;}
            let mut s=State::new(&stage).unwrap();
            let codec=KeyCodec::new(&s);let mut memo=WetBoundCache::new(&s);
            for step in c["steps"].as_array().unwrap(){
                for t in std::iter::once(s.clone()).chain(s.actions().into_iter().map(|a|s.apply(a).unwrap())){
                    let k=codec.key(&t);
                    for _ in 0..2{
                        assert_eq!(memo.bound(&t,&k,false),wet_bound(&t));
                        assert_eq!(memo.bound(&t,&k,true),no_rise_bound(&t));
                    }
                    checked+=1;
                }
                let a:Action=serde_json::from_value(step["action"].clone()).unwrap();
                s=s.apply(a).unwrap();
            }
            hits+=memo.hits;
        }
        assert!(checked>100&&hits>0);
    }
}

// Strict diagnostic audit, matching the provisional JS strict criterion:
// all original holes crossed by the ball, at most one distinct water-supported
// bypass. No exception for water-only holes is inferred. This is a bounded
// search for a counterexample among ALL optimal paths, not path sampling.
#[derive(Clone)]
struct HoleMarks{
    rotation:[u8;5], visited:Vec<u16>, support:u16
}
const NO_SUPPORT:u16=u16::MAX;
const MANY_SUPPORT:u16=u16::MAX-1;
struct HoleTable{
    ids:Vec<Vec<Vec<u16>>>,total:usize,multiple:Vec<bool>
}
impl HoleTable{
    fn new(root:&State)->Self{
        let mut total=0;let mut ids=Vec::new();let mut multiple=Vec::new();
        for l in &root.layers{
            let ps=points(root.n,l.holes);
            multiple.push(ps.len()>1);
            let mut rotations=vec![vec![u16::MAX;root.n*root.n];4];
            for (i,&p) in ps.iter().enumerate(){
                let mut m=bit(root.n,p).unwrap();
                for row in &mut rotations{
                    row[m.trailing_zeros()]= (total+i) as u16;
                    m=rotated(root.n,m,1);
                }
            }
            total+=ps.len();ids.push(rotations);
        }
        Self{ids,total,multiple}
    }
    fn empty(&self)->HoleMarks{HoleMarks{rotation:[0;5],visited:vec![0;(self.total+15)/16],support:NO_SUPPORT}}
    fn id(&self,m:&HoleMarks,z:usize,p:Mask)->u16{
        // Even single-hole layers rotate; their sole identity is independent
        // of rotation and can be read from any occupied original hole cell.
        if !self.multiple[z]{return *self.ids[z][0].iter().find(|&&id|id!=u16::MAX).unwrap();}
        self.ids[z][m.rotation[z] as usize][p.trailing_zeros()]
    }
    fn mark(&self,m:&mut HoleMarks,z:usize,p:Mask,support:bool){
        let id=self.id(m,z,p);
        assert_ne!(id,u16::MAX,"trace hole identity mismatch");
        if support{
            if m.support==NO_SUPPORT{m.support=id;}
            else if m.support!=id{m.support=MANY_SUPPORT;}
        }else{m.visited[id as usize/16]|=1<<(id%16);}
    }
    fn strict(&self,m:&HoleMarks)->bool{
        m.support!=MANY_SUPPORT&&(0..self.total).all(|i|m.visited[i/16]&(1<<(i%16))!=0)
    }
}
// Same stationary-water test as JS generator.audit. Evaluate the hypothetical
// fall from the pre-slide state, including simultaneous water motion.
fn water_support_at_ball(s:&State)->bool{
    let z=s.bz;let p=s.bp;
    if s.clear||s.layers[z].holes&p==Mask::ZERO{return false;}
    let mut moving_below=Mask::ZERO;
    for j in (z..s.layers.len()).rev(){
        let l=&s.layers[j];
        let mut moving=l.water&l.holes;
        let mut stationary_below=Mask::ZERO;
        if j+1<s.layers.len(){
            stationary_below=s.layers[j+1].water&!moving_below;
            moving&=!(s.layers[j+1].occupied()|stationary_below);
        }
        if j==z{return ((l.water&!moving)|stationary_below)&p!=Mask::ZERO;}
        moving_below=moving;
    }
    false
}
fn audited_move(s:&State,a:Action,m:&HoleMarks,table:&HoleTable)->(State,HoleMarks){
    let mut marks=m.clone();
    if let Action::Rotate{z,d}=a{if table.multiple[z]{
        marks.rotation[z]=((marks.rotation[z] as i8+d).rem_euclid(4)) as u8;
    }}
    let mut prev:Option<(usize,Mask,bool)>=None;
    let next=s.apply_legal(a,|t,k|{
        if let Some((z,p,supported))=prev{
            match k{
                "fall"|"goal"=>table.mark(&mut marks,z,p,false),
                "rise"=>table.mark(&mut marks,t.bz,t.bp,false),
                "slide" if supported=>table.mark(&mut marks,z,p,true),
                _=>{}
            }
        }
        prev=Some((t.bz,t.bp,water_support_at_ball(t)));
    });
    (next,marks)
}
#[derive(Debug,Serialize)]
pub struct StrictAudit{
    pub status:&'static str,pub visited:usize,pub expanded:usize,pub goals:usize,
    pub counterexample:Vec<Action>
}
// 'pass' is conditional on the supplied known shortest length being correct.
// A state is merged only with identical geometry AND audit history. Reaching
// it earlier dominates a later arrival for the <= shortest search.
pub fn audit_shortest_strict(root:State,shortest:usize,cap:usize)->StrictAudit{
    let output=|status,visited,expanded,goals,counterexample|StrictAudit{status,visited,expanded,goals,counterexample};
    if cap==0||cap>u32::MAX as usize{return output("limit",0,0,0,vec![]);}
    let codec=KeyCodec::new_search(&root);
    if codec.ids.is_empty()&&root.layers.iter().any(|l|!l.pieces.is_empty()){return output("limit",0,0,0,vec![]);}
    let frontier=FrontierCodec::new(&root,&codec);
    let table=HoleTable::new(&root);
    let mut memo=WetBoundCache::for_codec(&root,&codec);
    let augmented=|s:&State,m:&HoleMarks|{
        let mut k=codec.key(s).into_vec();
        let rot=m.rotation.iter().enumerate().fold(0u16,|v,(i,&r)|v|((r as u16)<<(2*i)));
        k.push(rot);k.push(m.support);k.extend_from_slice(&m.visited);k.into_boxed_slice()
    };
    let marks=table.empty();
    let mut seen=HashSet::from([augmented(&root,&marks)]);
    let mut queue=VecDeque::from([(0u32,0usize,frontier.pack(&root,&codec),marks)]);
    let mut history=vec![[0u32,0u32]];
    let mut expanded=0;let mut goals=0;
    while let Some((i,g,packed,marks))=queue.pop_front(){
        let s=frontier.unpack(&packed);
        if s.clear{
            goals+=1;
            if g<shortest||!table.strict(&marks){
                let mut j=i;let mut path=Vec::new();
                while j!=0{let [p,a]=history[j as usize];path.push(unpack_move(a));j=p;}
                path.reverse();
                return output(if g<shortest{"shorter-than-expected"}else{"counterexample"},seen.len(),expanded,goals,path);
            }
            continue;
        }
        if g>=shortest{continue;}
        expanded+=1;
        for a in s.actions(){
            // Same dry simplification as A*. Wet searches retain all layers' geometry and water.
            let z=match a{Action::Rotate{z,..}|Action::Move{z,..}|Action::Insert{z,..}=>z};
            if !codec.wet&&z!=s.bz{continue;}
            let (t,m)=audited_move(&s,a,&marks,&table);
            let ng=g+1;
            let k=augmented(&t,&m);
            if seen.contains(&k){continue;}
            let h=if codec.wet{memo.bound(&t,&codec.key(&t),false)}else{dry_bound(&t)};
            if h.is_none_or(|v|ng+v>shortest){continue;}
            if seen.len()>=cap{return output("limit",seen.len(),expanded,goals,vec![]);}
            seen.insert(k);
            let j=history.len() as u32;history.push([i,pack_move(a)]);
            queue.push_back((j,ng,frontier.pack(&t,&codec),m));
        }
    }
    output(if goals>0{"pass"}else{"no-optimal-goal"},seen.len(),expanded,goals,vec![])
}

#[cfg(test)]
mod strict_hole_audit_tests{
    use super::*;
    #[test]
    fn known_hole_histories_and_bounded_audit(){
        for (json,expected) in [(include_str!("../current-policy-1094.json"),true),
            (include_str!("../current-policy-7005.json"),true),(include_str!("../current-policy-20008.json"),true),
            (include_str!("../current-policy-22015.json"),true)]{
            let c:serde_json::Value=serde_json::from_str(json).unwrap();
            let stage:Stage=serde_json::from_value(c["stage"].clone()).unwrap();
            let path:Vec<Action>=serde_json::from_value(c["witness"].clone()).unwrap();
            let mut s=State::new(&stage).unwrap();
            let table=HoleTable::new(&s);let mut marks=table.empty();
            for a in path{assert!(s.legal(a));(s,marks)=audited_move(&s,a,&marks,&table);}
            assert!(s.clear);assert_eq!(table.strict(&marks),expected);
        }
        let stage=Stage{name:"simple".into(),n:3,start:[0,2],layers:vec![Layer{holes:vec![[2,2]],blocks:vec![]}],water_enabled:false};
        let s=State::new(&stage).unwrap();let sol=solve_astar(s.clone(),1000);
        assert_eq!(sol.status,"solved");
        assert_eq!(audit_shortest_strict(s.clone(),sol.path.len(),1000).status,"pass");
        assert_eq!(audit_shortest_strict(s,sol.path.len(),0).status,"limit");
    }
}

#[cfg(test)]
mod witnessed_search_tests{
    use super::*;
    #[test]
    fn witnessed_search_matches_unbounded_on_saved_and_small_cases(){
        let data:serde_json::Value=serde_json::from_str(include_str!("../fixtures.json")).unwrap();
        for c in data["cases"].as_array().unwrap(){
            if !c["shortest"].is_number(){continue;}
            let stage:Stage=serde_json::from_value(c["stage"].clone()).unwrap();
            let s=State::new(&stage).unwrap();
            let plain=solve_astar(s.clone(),100_000);
            assert_eq!(plain.status,"solved");
            let bounded=solve_astar_with_witness(s.clone(),100_000,&plain.path);
            assert_eq!(bounded.status,"solved");
            assert_eq!(bounded.path.len(),plain.path.len());
            assert!(bounded.visited<=plain.visited);
            let invalid=solve_astar_with_witness(s.clone(),100_000,&[]);
            assert_eq!(invalid.path.len(),plain.path.len());
            assert_eq!(solve_astar_with_witness(s,0,&plain.path).status,"limit");
        }
        // Historical 4/5-layer witnesses were obtained under the previous rule.
        // Their shortest proofs must be re-established independently.

    }
}

#[cfg(test)]
mod entry_bound_tests{
    use super::*;
    #[test]
    fn directional_entry_bound_never_weakens_flood_bound(){
        let data:serde_json::Value=serde_json::from_str(include_str!("../fixtures.json")).unwrap();
        let mut checked=0;
        for c in data["cases"].as_array().unwrap(){
            let stage:Stage=serde_json::from_value(c["stage"].clone()).unwrap();
            if !stage.water_enabled{continue;}
            let mut s=State::new(&stage).unwrap();
            for step in c["steps"].as_array().unwrap(){
                for t in std::iter::once(s.clone()).chain(s.actions().into_iter().map(|a|s.apply(a).unwrap())){
                    for z in t.bz..t.layers.len(){
                        let mut entries=if z==t.bz{t.bp}else{Mask::ZERO};
                        if z>0{let mut h=t.layers[z-1].holes;for _ in 0..4{entries|=h;h=rotated(t.n,h,1);}}
                        let old=wet_layer_bound_flood(t.n,&t.layers[z],entries);
                        let new=wet_layer_bound(t.n,&t.layers[z],entries);
                        match (old,new){
                            (Some(a),Some(b))=>assert!(a<=b),
                            (None,Some(_))=>panic!("unexpected new reachable relaxation"),
                            _=>{}
                        }
                        checked+=1;
                    }
                }
                s=s.apply(serde_json::from_value(step["action"].clone()).unwrap()).unwrap();
            }
        }
        assert!(checked>100);
    }
}

#[cfg(test)]
mod current_layer_policy_tests {
    use super::*;
    #[test]
    fn lower_layers_lock_again_after_rise_and_history_merges(){
        let stage=Stage{name:"layer-lock".into(),n:3,start:[2,2],layers:vec![
            Layer{holes:vec![[0,0]],blocks:vec![]},
            Layer{holes:vec![[0,0]],blocks:vec![Block{cells:vec![[1,1]],fixed:false}]}
        ],water_enabled:true};
        let s=State::new(&stage).unwrap();
        let mut t=s.clone();t.reached=1;
        assert!(!t.legal(Action::Rotate{z:1,d:1}));
        assert!(!t.legal(Action::Move{z:1,i:0,d:1}));
        assert!(t.legal(Action::Insert{z:0,p:[0,0]}));
        assert!(t.actions().iter().all(|a|match a{Action::Move{z,..}|Action::Rotate{z,..}|Action::Insert{z,..}=>*z==0}));
        let codec=KeyCodec::new(&s);
        assert_eq!(s.key(),t.key());assert_eq!(codec.key(&s),codec.key(&t));
        let frontier=FrontierCodec::new(&s,&codec);
        assert_eq!(frontier.unpack(&frontier.pack(&t,&codec)).reached,1);
        t.bz=1;
        assert!(t.legal(Action::Rotate{z:0,d:1}));
        assert!(t.legal(Action::Rotate{z:1,d:1}));
        assert!(t.legal(Action::Move{z:1,i:0,d:1}));
    }
}

#[cfg(test)]
mod fixed_orbit_tests{
    use super::*;
    #[test]
    fn exact_ordered_frontier_and_key_equivalence(){
        for data in [include_str!("../current-policy-20008.json"),include_str!("../current-policy-22015.json")]{
            let c:serde_json::Value=serde_json::from_str(data).unwrap();
            let stage:Stage=serde_json::from_value(c["stage"].clone()).unwrap();
            let path:Vec<Action>=serde_json::from_value(c["witness"].clone()).unwrap();
            let mut s=State::new(&stage).unwrap();
            let codec=KeyCodec::new(&s);let frontier=FrontierCodec::new(&s,&codec);
            let old_words=4+s.layers.iter().map(|l|2*frontier.words+l.pieces.len()).sum::<usize>();
            let new_words=codec.key(&s).len();
            assert!(new_words<old_words);
            println!("{} key words {} -> {}",stage.name,old_words,new_words);
            let mut old_to_new=HashMap::new();let mut new_to_old=HashMap::new();
            for a in path{
                for t in std::iter::once(s.clone()).chain(s.actions().into_iter().map(|b|s.apply(b).unwrap())){
                    let k=codec.key(&t);let old=t.key();
                    let packed=frontier.pack(&t,&codec);
                    assert_eq!(frontier.unpack(&packed).snapshot(),t.snapshot());
                    assert_eq!(packed.len(),new_words);
                    if let Some(v)=old_to_new.insert(old.clone(),k.clone()){assert_eq!(v,k);}
                    if let Some(v)=new_to_old.insert(k,old.clone()){assert_eq!(v,old);}
                }
                s=s.apply(a).unwrap();
            }
            assert!(s.clear);
        }
    }
}

#[cfg(test)]
mod bounded_rise_tests{
    use super::*;
    #[test]
    fn bounded_no_rise_distinguishes_depth_and_state_caps(){
        let stage=Stage{name:"bounded-dry".into(),n:3,start:[0,2],water_enabled:false,
            layers:vec![Layer{holes:vec![[2,2]],blocks:vec![]}]};
        let root=State::new(&stage).unwrap();
        let r=solve_without_rise(root.clone(),10000);
        assert_eq!(r.status,"solved");
        let m=r.path.len();
        assert!(m>0);
        assert_eq!(solve_without_rise_within(root.clone(),10000,m-1).status,"no_solution_within");
        let b=solve_without_rise_within(root.clone(),10000,m);
        assert_eq!(b.status,"solved");assert_eq!(b.path.len(),m);
        assert_eq!(solve_without_rise_within(root,0,m).status,"limit");
    }
}

// Dry single-layer generation only. Suppress the exit while exploring and
// observe every physical ball frame in the original floor coordinates.
// A real exit cannot affect any transition before the first contact with it.
// Hence BFS first contact with a cell is its exact shortest exit distance.
pub fn dry_goal_scan(stage:&Stage,cap:usize)->Result<serde_json::Value,String>{
    dry_goal_scan_mode(stage,cap,true)
}
fn dry_goal_scan_mode(stage:&Stage,cap:usize,prune:bool)->Result<serde_json::Value,String>{
    use serde_json::json;
    if stage.water_enabled||stage.layers.len()!=1||cap==0||cap>u32::MAX as usize{
        return Err("dry goal scan requires one dry layer and positive u32 cap".into());
    }
    let mut root=State::new(stage)?;
    root.layers[0].holes=Mask::ZERO;
    let n=root.n;
    // In floor-local coordinates fixed cells never change. A connected piece
    // cannot translate across a fixed barrier, and rotations preserve the
    // component. On a dry single floor the ball cannot leave its component.
    let fixed=root.layers[0].pieces.iter().filter(|p|p.fixed).fold(Mask::ZERO,|m,p|m|p.mask);
    let allowed=all(n)&!fixed;
    let l=left(n);let r=l<<(n-1);
    let mut component=root.bp;
    loop{
        let next=(component|((component&!l)>>1)|((component&!r)<<1)|(component>>n)|(component<<n))&allowed;
        if next==component{break;}component=next;
    }
    let active:Vec<bool>=root.layers[0].pieces.iter().map(|p|!p.fixed&&p.mask&component!=Mask::ZERO).collect();
    let inactive=root.layers[0].pieces.iter().enumerate().filter(|(i,p)|!p.fixed&&!active[*i]).count();
    let codec=KeyCodec::new(&root);
    if codec.ids.is_empty()&&!root.layers[0].pieces.is_empty(){return Err("mask dictionary overflow".into());}
    let frontier=FrontierCodec::new(&root,&codec);
    let key=|s:&State,orientation:u8|{
        let mut k=codec.dry_key(s).into_vec();k.push(orientation as u16);k.into_boxed_slice()
    };
    let mut seen=HashSet::new();seen.insert(key(&root,0));
    let mut queue=VecDeque::from([(0u32,0u8,0usize,frontier.pack(&root,&codec))]);
    let mut history:Vec<[u32;2]>=vec![[0,0]];
    let mut hits:Vec<Option<(u32,Action,usize)>>=vec![None;n*n];
    let start=stage.start[1]*n+stage.start[0];
    let mut expanded=0;
    let mut limited=false;
    'search:while let Some((id,orientation,depth,packed))=queue.pop_front(){
        let state=frontier.unpack(&packed);
        expanded+=1;
        for a in state.actions(){
            if prune&&matches!(a,Action::Move{i,..} if !active[i]){continue;}
            let turn=match a{
                Action::Rotate{d,..}=>((orientation as i8+d).rem_euclid(4)) as u8,
                Action::Move{..}=>orientation,
                Action::Insert{..}=>unreachable!(),
            };
            let next=state.apply_legal(a,|frame,_|{
                let mut local=frame.bp;
                for _ in 0..turn{local=rotated(n,local,-1);}
                let p=local.trailing_zeros() as usize;
                if p!=start&&hits[p].is_none(){hits[p]=Some((id,a,depth+1));}
            });
            let k=key(&next,turn);
            if seen.contains(&k){continue;}
            // At a cap, stop immediately. Every previously recorded contact
            // is exact since all shallower parents were fully expanded.
            if history.len()>=cap{limited=true;break 'search;}
            let j=history.len() as u32;
            seen.insert(k);history.push([id,pack_move(a)]);
            queue.push_back((j,turn,depth+1,frontier.pack(&next,&codec)));
        }
    }
    let mut best=None;
    let mut rank=(0usize,0usize,0usize);
    let mut cells=Vec::new();
    for (p,hit) in hits.iter().enumerate(){
        let Some((parent,last,depth))=*hit else{continue;};
        let mut path=vec![last];let mut j=parent;
        while j!=0{let [prev,a]=history[j as usize];path.push(unpack_move(a));j=prev;}
        path.reverse();
        if path.len()!=depth{return Err("goal scan history mismatch".into());}
        let moves=path.iter().filter(|a|matches!(a,Action::Move{..})).count();
        let goal=[p%n,p/n];
        cells.push(json!({"goal":goal,"shortest":depth,"block_moves":moves}));
        let distance=goal[0].abs_diff(stage.start[0])+goal[1].abs_diff(stage.start[1]);
        if moves==0||(depth,moves,distance)<=rank{continue;}
        let mut candidate=stage.clone();
        candidate.layers[0].holes=vec![goal];
        candidate.name=format!("{}-goal-{}-{}",stage.name,goal[0],goal[1]);
        let mut replay=State::new(&candidate)?;
        for &a in &path{replay=replay.apply(a).ok_or("goal scan illegal witness")?;}
        if !replay.clear{return Err("goal scan witness failed to clear".into());}
        rank=(depth,moves,distance);
        best=Some(json!({"stage":candidate,"path":path,"shortest":depth,
            "block_moves":moves,"proof":"dry-first-contact-bfs-v1"}));
    }
    Ok(json!({"status":if limited{"limit"}else{"exhausted"},"visited":seen.len(),
        "expanded":expanded,"reachable_goals":cells.len(),"cells":cells,"best":best,
        "component_cells":component.count_ones(),"inactive_movable":inactive,"pruned":prune}))
}

#[cfg(test)]
mod goal_scan_tests{
    use super::*;
    #[test]
    fn goal_scan_first_contact_matches_independent_bfs(){
        for seed in [42,43,44,45]{
            let mut stage=dense_candidate(4,75,seed).unwrap();
            for (i,b) in stage.layers[0].blocks.iter_mut().enumerate(){b.fixed=i%3==0;}
            for cap in [1,50,20000]{
                let report=dry_goal_scan(&stage,cap).unwrap();
                assert!(report["visited"].as_u64().unwrap()<=cap as u64);
                for hit in report["cells"].as_array().unwrap(){
                    let mut candidate=stage.clone();
                    candidate.layers[0].holes=vec![serde_json::from_value(hit["goal"].clone()).unwrap()];
                    let exact=solve_baseline(State::new(&candidate).unwrap(),200000);
                    assert_eq!(exact.status,"solved");
                    assert_eq!(serde_json::json!(exact.path.len()),hit["shortest"]);
                }
            }
        }
    }
    #[test]
    fn goal_scan_component_pruning_preserves_all_distances(){
        let stage=Stage{name:"split".into(),n:4,start:[0,3],water_enabled:false,
            layers:vec![Layer{holes:vec![[0,0]],blocks:vec![
                Block{fixed:true,cells:vec![[1,0],[1,1],[1,2],[1,3]]},
                Block{fixed:false,cells:vec![[0,1]]},
                Block{fixed:false,cells:vec![[2,2]]},
                Block{fixed:false,cells:vec![[3,1]]}]}]};
        let old=dry_goal_scan_mode(&stage,200000,false).unwrap();
        let new=dry_goal_scan(&stage,200000).unwrap();
        assert_eq!(old["status"],"exhausted");
        assert_eq!(new["status"],"exhausted");
        assert_eq!(new["inactive_movable"],2);
        let distances=|r:&serde_json::Value|r["cells"].as_array().unwrap().iter()
            .map(|c|(c["goal"].clone(),c["shortest"].clone())).collect::<Vec<_>>();
        assert_eq!(distances(&old),distances(&new));
        assert!(new["visited"].as_u64().unwrap()<old["visited"].as_u64().unwrap());
    }
    #[test]
    fn goal_scan_counts_intermediate_slide_frames(){
        let stage=Stage{name:"empty".into(),n:4,start:[0,3],water_enabled:false,
            layers:vec![Layer{holes:vec![[3,3]],blocks:vec![]}]};
        let r=dry_goal_scan(&stage,1000).unwrap();
        assert_eq!(r["status"],"exhausted");
        assert!(r["cells"].as_array().unwrap().iter().any(|c|c["goal"]==serde_json::json!([1,3])&&c["shortest"]==1));
    }
}

// A sound over-approximation of reachability with rises forbidden.
// Ignore water occupancy, permit every downward crossing to be deferred,
// and allow a fall at any visited hole (including intermediate slide frames).
// Prior-layer operations can change only water/availability, never the current
// floor geometry. Future floors are untouched until their first arrival.
// Consequently each real no-rise route projects to a path in this relaxation.
// A cap replaces the incomplete exit set by the entire hole rotation orbit,
// rather than treating undiscovered exits as impossible.
pub fn relaxed_no_rise(stage:&Stage,cap:usize)->Result<serde_json::Value,String>{
    use serde_json::json;
    if cap==0{return Err("positive relaxation cap required".into());}
    let root=State::new(stage)?;
    let n=root.n;
    let mut entries=root.bp;
    let mut reports=Vec::new();
    for (z,layer) in root.layers.iter().enumerate(){
        let mut orbit=layer.holes;
        for _ in 0..3{orbit|=rotated(n,orbit,1);}
        let available=if z+1<root.layers.len(){orbit&!root.layers[z+1].occupied()}else{orbit};
        let mut exits=Mask::ZERO;
        let mut seen=HashSet::new();
        let mut queue=VecDeque::new();
        let mut capped=false;
        let mut expanded=0;
        let mut local=State{n,water_enabled:false,layers:vec![layer.clone()],bz:0,bp:Mask::ZERO,reached:0,clear:false};
        local.layers[0].water=Mask::ZERO;
        // Suppress actual exits but observe contact at the entrance and every
        // settling frame. A real arrival may immediately fall again.
        for p in points(n,entries&!layer.occupied()){
            local.bp=bit(n,p).unwrap();local.layers[0].holes=Mask::ZERO;
            exits|=local.bp&layer.holes&available;
            local.settle(|s,_|{exits|=s.bp&layer.holes&available;});
            local.layers[0].holes=layer.holes;
            let k=local.key();
            if seen.contains(&k){continue;}
            if seen.len()>=cap{capped=true;break;}
            seen.insert(k);queue.push_back(local.clone());
        }
        'scan:while !capped&&exits!=available{
            let Some(state)=queue.pop_front()else{break;};
            expanded+=1;
            for a in state.actions(){
                let holes=match a{Action::Rotate{d,..}=>rotated(n,state.layers[0].holes,d),_=>state.layers[0].holes};
                let mut suppressed=state.clone();suppressed.layers[0].holes=Mask::ZERO;
                let mut next=suppressed.apply_legal(a,|frame,_|{exits|=frame.bp&holes&available;});
                if exits==available{break 'scan;}
                next.layers[0].holes=holes;
                let k=next.key();
                if seen.contains(&k){continue;}
                if seen.len()>=cap{capped=true;break 'scan;}
                seen.insert(k);queue.push_back(next);
            }
        }
        let discovered=exits;
        if capped{exits=available;}
        reports.push(json!({"z":z,"entries":points(n,entries),"exits":points(n,exits),
            "discovered_exits":points(n,discovered),"cap_reached":capped,
            "visited":seen.len(),"expanded":expanded}));
        if exits==Mask::ZERO{return Ok(json!({"status":"unsolvable","failed_layer":z,"layers":reports}));}
        entries=exits;
    }
    Ok(json!({"status":"unknown","layers":reports}))
}

#[cfg(test)]
mod relaxed_no_rise_tests{
    use super::*;
    #[test]
    fn relaxed_no_rise_never_rejects_real_no_rise_solutions(){
        let mut checked=0;
        for seed in 100..116{
            let mut stage=dense_candidate(3,55,seed).unwrap();
            stage.layers.extend(dense_candidate(3,55,seed+1000).unwrap().layers);
            stage.water_enabled=true;
            let exact=solve_without_rise(State::new(&stage).unwrap(),10000);
            if exact.status=="solved"{
                checked+=1;
                for cap in [1,10000]{assert_eq!(relaxed_no_rise(&stage,cap).unwrap()["status"],"unknown");}
            }
        }
        assert!(checked>0);
    }
    #[test]
    fn relaxed_no_rise_detects_fixed_blocked_exit(){
        let stage=Stage{name:"fixed-exit".into(),n:3,start:[0,2],water_enabled:true,
            layers:vec![Layer{holes:vec![[1,1]],blocks:vec![Block{fixed:true,cells:vec![[1,1]]}]}]};
        assert_eq!(relaxed_no_rise(&stage,1000).unwrap()["status"],"unsolvable");
        assert_eq!(relaxed_no_rise(&stage,1).unwrap()["status"],"unknown");
    }
}

// Depth-bounded, exact DFS with a bounded transposition table. The table
// records the smallest path length seen in this probe. Reaching an identical
// state with no more remaining moves cannot introduce a new solution. A
// wholesale cache eviction only removes pruning; it cannot remove a path.
// The work cap counts expanded nodes, including repeated expansions, rather
// than A* history records. An exhausted probe is a proof; a work cap is not.
struct DepthProbe<'a>{
    codec:&'a KeyCodec,
    memo:WetBoundCache,
    best:HashMap<Box<[u16]>,usize>,
    path:Vec<Action>,
    max_moves:usize,
    work_cap:usize,
    table_cap:usize,
    expanded:usize,
    peak_entries:usize,
}
impl DepthProbe<'_>{
    fn key(&self,s:&State)->Box<[u16]>{
        if self.codec.wet{self.codec.key(s)}else{self.codec.dry_key(s)}
    }
    fn bound(&mut self,s:&State,k:&[u16])->Option<usize>{
        if self.codec.wet{self.memo.bound(s,k,false)}else{dry_bound(s)}
    }
    fn visit(&mut self,s:State,g:usize)->&'static str{
        if s.clear{return "solved";}
        if g>=self.max_moves{return "unsolvable";}
        let k=self.key(&s);
        if self.best.get(&k).is_some_and(|&old|old<=g){return "unsolvable";}
        if self.bound(&s,&k).is_none_or(|h|g.saturating_add(h)>self.max_moves){return "unsolvable";}
        if self.expanded>=self.work_cap{return "limit";}
        if self.best.len()>=self.table_cap{self.best.clear();}
        self.best.insert(k,g);self.peak_entries=self.peak_entries.max(self.best.len());
        self.expanded+=1;
        let mut children=Vec::new();
        for a in s.actions(){
            let z=match a{Action::Rotate{z,..}|Action::Move{z,..}|Action::Insert{z,..}=>z};
            if !self.codec.wet&&z!=s.bz{continue;}
            let t=s.apply_legal(a,|_,_|{});
            if t.clear{self.path.push(a);return "solved";}
            let key=self.key(&t);
            if self.best.get(&key).is_some_and(|&old|old<=g+1){continue;}
            let Some(h)=self.bound(&t,&key)else{continue;};
            if g+1+h>self.max_moves{continue;}
            children.push((h,a,t));
        }
        // Stable tie order for reproducible witness selection.
        children.sort_by_key(|c|c.0);
        for (_,a,t) in children{
            self.path.push(a);
            let r=self.visit(t,g+1);
            if r=="solved"{return r;}
            self.path.pop();
            if r=="limit"{return r;}
        }
        "unsolvable"
    }
}
pub fn solve_depth_probe(root:State,max_moves:usize,work_cap:usize,table_cap:usize)->Solution{
    if work_cap==0||table_cap==0||max_moves>128{return Solution{status:"limit",path:vec![],visited:0,expanded:0};}
    let codec=KeyCodec::new_search(&root);
    if codec.ids.is_empty()&&root.layers.iter().any(|l|!l.pieces.is_empty()){return Solution{status:"limit",path:vec![],visited:0,expanded:0};}
    let mut p=DepthProbe{codec:&codec,memo:WetBoundCache::for_codec(&root,&codec),best:HashMap::new(),path:vec![],
        max_moves,work_cap,table_cap,expanded:0,peak_entries:0};
    let status=p.visit(root,0);
    Solution{status,path:if status=="solved"{p.path}else{vec![]},visited:p.peak_entries,expanded:p.expanded}
}

// Unlike an A* probe, the first DFS witness need not be optimal. Retain it
// as a new upper bound and continue until all shorter lengths are excluded.
// Do not infer a lower bound from a capped probe.
pub fn solve_depth_with_witness_window(root:State,work_cap:usize,table_cap:usize,witness:&[Action])->WindowProof{
    let mut s=root.clone();
    for &a in witness{
        let Some(t)=s.apply(a)else{return WindowProof{solution:Solution{status:"limit",path:vec![],visited:0,expanded:0},lower_bound:0,probes:vec![]};};
        s=t;
    }
    if !s.clear{return WindowProof{solution:Solution{status:"limit",path:vec![],visited:0,expanded:0},lower_bound:0,probes:vec![]};}
    let mut best=witness.to_vec();let mut lo=0usize;let mut hi=best.len().checked_sub(1);
    let mut probes=Vec::new();let mut visited=0;let mut expanded=0usize;
    while let Some(top)=hi{
        if lo>top{break;}
        let depth=lo+(top-lo)/2;
        let r=solve_depth_probe(root.clone(),depth,work_cap,table_cap);
        visited=visited.max(r.visited);expanded=expanded.saturating_add(r.expanded);
        probes.push(WindowProbe{max_moves:depth,status:r.status,visited:r.visited,expanded:r.expanded});
        match r.status{
            "solved"=>{best=r.path;hi=best.len().checked_sub(1);},
            "unsolvable"=>{lo=depth+1;},
            _=>{hi=depth.checked_sub(1);},
        }
    }
    WindowProof{solution:Solution{status:if lo==best.len(){"solved"}else{"limit"},path:best,visited,expanded},lower_bound:lo,probes}
}

#[cfg(test)]
mod depth_window_tests{
    use super::*;
    #[test]
    fn depth_window_matches_exact_search_and_eviction_is_safe(){
        let data:serde_json::Value=serde_json::from_str(include_str!("../fixtures.json")).unwrap();
        let mut checked=0;
        for c in data["cases"].as_array().unwrap(){
            let Some(expected)=c["shortest"].as_u64()else{continue;};
            if expected>12{continue;}
            let stage:Stage=serde_json::from_value(c["stage"].clone()).unwrap();
            let root=State::new(&stage).unwrap();
            let exact=solve_astar(root.clone(),100_000);
            assert_eq!(exact.status,"solved");
            assert_eq!(exact.path.len(),expected as usize);
            let proof=solve_depth_with_witness_window(root.clone(),100_000,20_000,&exact.path);
            assert_eq!(proof.solution.status,"solved");
            assert_eq!(proof.lower_bound,expected as usize);
            let tiny=solve_depth_with_witness_window(root.clone(),100,1,&exact.path);
            assert!(tiny.lower_bound<=expected as usize);
            if tiny.solution.status=="solved"{assert_eq!(tiny.solution.path.len(),expected as usize);}
            if expected>0{
                assert_eq!(solve_depth_probe(root.clone(),expected as usize-1,100_000,20_000).status,"unsolvable");
            }
            let zero=solve_depth_with_witness_window(root,0,100,&exact.path);
            assert!(zero.lower_bound<=expected as usize);
            checked+=1;
        }
        assert!(checked>0);
    }
}


#[cfg(test)]
mod hole_orbit_compression_tests{
    use super::*;
    #[test]
    fn hole_orbit_compression_preserves_keys_frontier_and_bound(){
        for data in [include_str!("../current-policy-20008.json"),include_str!("../current-policy-22015.json"),include_str!("../current-policy-38014.json")]{
            let c:serde_json::Value=serde_json::from_str(data).unwrap();
            let stage:Stage=serde_json::from_value(c["stage"].clone()).unwrap();
            let path:Vec<Action>=serde_json::from_value(c["witness"].clone()).unwrap();
            let mut s=State::new(&stage).unwrap();
            let plain=KeyCodec::new(&s);
            let compact=KeyCodec::new_search(&s);
            let frontier=FrontierCodec::new(&s,&compact);
            let mut memo=WetBoundCache::for_codec(&s,&compact);
            let mut old_memo=WetBoundCache::new(&s);
            let mut old_to_new=HashMap::new();let mut new_to_old=HashMap::new();
            let saved=stage.layers.len()*((stage.n*stage.n+15)/16-1);
            for a in path{
                for t in std::iter::once(s.clone()).chain(s.actions().into_iter().map(|b|s.apply(b).unwrap())){
                    let old=plain.key(&t);let k=compact.key(&t);
                    assert_eq!(old.len()-k.len(),saved);
                    let packed=frontier.pack(&t,&compact);
                    assert_eq!(packed.len(),k.len());
                    assert_eq!(frontier.unpack(&packed).snapshot(),t.snapshot());
                    assert_eq!(memo.bound(&t,&k,false),old_memo.bound(&t,&old,false));
                    assert_eq!(memo.bound(&t,&k,true),old_memo.bound(&t,&old,true));
                    if let Some(v)=old_to_new.insert(old.clone(),k.clone()){assert_eq!(v,k);}
                    if let Some(v)=new_to_old.insert(k,old.clone()){assert_eq!(v,old);}
                }
                s=s.apply(a).unwrap();
            }
            assert!(s.clear);
        }
    }
}

#[cfg(test)]
mod unsupported_ice_tests {
    use super::*;
    #[test]
    fn pc_solver_rejects_ice_instead_of_treating_as_ordinary_fixed_block() {
        let input=r#"{"name":"ice","n":4,"start":[0,3],"layers":[{"holes":[[3,3]],"blocks":[{"fixed":true,"ice":true,"cells":[[2,3]]}]}]}"#;
        assert!(serde_json::from_str::<Stage>(input).is_err());
    }
}

// Separate solver for mutable ice inventory; existing optimized solvers remain unchanged.
pub mod ice;

#[cfg(test)]
mod gamefactory_search_parity {
 use super::*;
 #[test]fn baseline_status_path_and_counters(){
  let data:serde_json::Value=serde_json::from_str(include_str!("../fixtures.json")).unwrap();
  for c in data["cases"].as_array().unwrap(){
   let stage:Stage=serde_json::from_value(c["stage"].clone()).unwrap();
   let root=State::new(&stage).unwrap();
   for cap in [0,1,2,10,100,2000]{
    let a=solve_baseline(root.clone(),cap);let b=solve_baseline_reference(root.clone(),cap);
    assert_eq!(serde_json::to_value(a).unwrap(),serde_json::to_value(b).unwrap(),"{} cap {}",stage.name,cap);
   }
  }
 }
}

#[cfg(test)]
mod gamefactory_search_benchmark {
 use super::*;
 #[test]#[ignore="explicit release benchmark"]
 fn compare_baseline(){
  let mode=std::env::var("GF_BENCH").expect("GF_BENCH=old or new");
  let data:serde_json::Value=serde_json::from_str(include_str!("../fixtures.json")).unwrap();
  let case=data["cases"].as_array().unwrap().iter().find(|c|c["shortest"]==21).unwrap();
  let stage:Stage=serde_json::from_value(case["stage"].clone()).unwrap();
  let root=State::new(&stage).unwrap();
  let mut times=Vec::new();let mut fingerprint=None;
  for _ in 0..3{
   let start=std::time::Instant::now();
   let r=match mode.as_str(){"old"=>solve_baseline_reference(root.clone(),20000),"new"=>solve_baseline(root.clone(),20000),_=>panic!("unknown benchmark mode")};
   times.push(start.elapsed().as_secs_f64()*1000.0);
   let v=serde_json::to_value(r).unwrap();if let Some(ref expected)=fingerprint{assert_eq!(expected,&v);}else{fingerprint=Some(v);}
  }
  times.sort_by(|a,b|a.total_cmp(b));
  println!("GF_BENCH {}",serde_json::json!({"mode":mode,"cap":20000,"times_ms":times,"median_ms":times[1],"result":fingerprint.unwrap()}));
 }
}

//! Experimental natural-gimmick physics; independent of the legacy solver state.
use puzzle_pc::natural_move_resolution::{Proposal,resolve_moves};
use serde::{Deserialize,Serialize};
use std::collections::{BTreeMap,BTreeSet,HashSet};
use std::io::{self,Read};

type P=[i32;2];
const G:P=[0,1];
fn add(a:P,b:P)->P{[a[0]+b[0],a[1]+b[1]]}
fn neg(a:P)->P{[-a[0],-a[1]]}
fn sub(a:P,b:P)->P{add(a,neg(b))}
fn cardinal(a:P)->bool{a[0].abs()+a[1].abs()==1}
#[derive(Clone,Copy,Debug,Serialize,Deserialize,PartialEq,Eq,PartialOrd,Ord,Hash)]
struct Pos{z:usize,p:P}
#[derive(Clone,Debug,Serialize,Deserialize)]
struct Body{ id:usize, #[serde(flatten)] at:Pos }
#[derive(Clone,Debug,Serialize,Deserialize)]
struct Block{fixed:bool,cells:Vec<P>,#[serde(default)] ice:bool}
#[derive(Clone,Debug,Serialize,Deserialize)]
struct Cell{p:P,openings:Vec<P>}
#[derive(Clone,Debug,Serialize,Deserialize)]
struct Cave{cells:Vec<Cell>}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
struct Wind{p:P,d:P}
#[derive(Clone,Debug,Serialize,Deserialize)]
struct Layer{holes:Vec<P>,blocks:Vec<Block>,#[serde(default)]caves:Vec<Cave>,#[serde(default)]winds:Vec<Wind>}
#[derive(Clone,Debug,Serialize,Deserialize)]
struct State{
 n:i32,ball:Pos,layers:Vec<Layer>,
 #[serde(default)]waters:Vec<Body>,#[serde(default)]stones:Vec<Body>,
 #[serde(default,rename="heldBy")]held:Option<usize>,
 #[serde(default)]clear:bool,#[serde(default)]failed:bool,#[serde(default)]reached:usize,
 #[serde(default)]winds:Option<Vec<Wind>>,
 #[serde(default,rename="riseSupport")]rise_support:Option<usize>,
}
#[derive(Clone,Debug,Deserialize)]
struct Options{#[serde(rename="nonTreasureExit")]non_treasure_exit:String,#[serde(rename="heldExit")]held_exit:String}
#[derive(Deserialize)]
struct Request{state:State,#[serde(default="default_options")]options:Options}
fn default_options()->Options{Options{non_treasure_exit:"drain".into(),held_exit:"clear".into()}}
#[derive(Serialize)]
struct ResultState {
 state: State,
 events: Vec<String>,
 #[serde(rename = "proofEvents", skip_serializing_if = "Vec::is_empty")]
 proof_events: Vec<ProofEvent>,
}
impl ResultState {
 fn has_proof_event(&self, event: ProofEvent) -> bool {
  self.proof_events.contains(&event) || self.events.iter().any(|kind| kind == event.name())
 }
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
enum Type{Ball,Water,Stone}
#[derive(Clone,Copy,Debug)]
struct Actor{kind:Type,id:usize,at:Pos,held:bool}
impl Actor{fn key(self)->String{match self.kind{Type::Ball=>"ball".into(),Type::Water=>format!("w:{}",self.id),Type::Stone=>format!("s:{}",self.id)}}}
#[derive(Clone,Copy,Debug)]
struct Hit{d:Option<P>,distance:usize}
#[derive(Clone,Copy,Debug)]
struct Choice{d:Option<P>,distance:Option<usize>,alignment:i8}
#[derive(Clone,Copy,Debug,Serialize,PartialEq,Eq)]
enum Direction{Fall,Slide(P)}
impl State{
 fn inside(&self,q:Pos)->bool{q.z<self.layers.len()&&q.p.iter().all(|&v|v>=0&&v<self.n)}
 fn hole(&self,q:Pos)->bool{self.layers[q.z].holes.contains(&q.p)}
 fn block(&self,q:Pos)->Option<usize>{self.layers[q.z].blocks.iter().position(|b|b.cells.contains(&q.p))}
 fn cave(&self,q:Pos)->Option<&Cell>{self.layers.get(q.z)?.caves.iter().flat_map(|c|c.cells.iter()).find(|c|c.p==q.p)}
 fn passage(&self,a:Pos,b:Pos,kind:Type)->bool{
  let(x,y)=(self.cave(a),self.cave(b));if x.is_none()&&y.is_none(){return true;}
  if kind!=Type::Ball||a.z!=b.z{return false;}
  let d=sub(b.p,a.p);
  cardinal(d)&&x.map_or(true,|c|c.openings.contains(&d))&&y.map_or(true,|c|c.openings.contains(&neg(d)))
 }
 fn capture(&mut self){self.held=self.waters.iter().find(|b|b.at==self.ball).map(|b|b.id);}
 fn supported(&self)->bool{
  self.rise_support.is_some()&&self.held.is_none()&&self.waters.iter().any(|w|Some(w.id)==self.rise_support&&w.at.z==self.ball.z+1&&w.at.p==self.ball.p)
 }
 fn prune_support(&mut self){if !self.supported(){self.rise_support=None;}}
 fn sources(&self)->&[Wind]{self.winds.as_deref().or_else(||self.layers.iter().find(|l|!l.winds.is_empty()).map(|l|l.winds.as_slice())).unwrap_or(&[])}
 fn actors(&self)->Vec<Actor>{
  let mut a:Vec<Actor>=self.waters.iter().map(|b|Actor{kind:Type::Water,id:b.id,at:b.at,held:self.held==Some(b.id)})
   .chain(self.stones.iter().map(|b|Actor{kind:Type::Stone,id:b.id,at:b.at,held:false})).collect();
  if self.held.is_none(){a.push(Actor{kind:Type::Ball,id:0,at:self.ball,held:false});}
  a.sort_by_key(|b|b.key());a
 }
 fn validate(&self)->Result<(),String>{
  if !(2..=12).contains(&self.n)||self.layers.is_empty()||self.layers.len()>5{return Err("board bounds".into());}
  if self.winds.is_some()&&self.layers.iter().any(|l|!l.winds.is_empty()){return Err("mixed wind schema".into());}
  if self.winds.is_none()&&self.layers.iter().any(|l|!l.winds.is_empty()&&l.winds.as_slice()!=self.sources()){return Err("inconsistent legacy winds".into());}
  for(z,l)in self.layers.iter().enumerate(){
   if l.blocks.iter().any(|b|b.ice&&b.cells.len()!=1){return Err("ice must be one cell".into());}
   let mut parity=None;let mut used=BTreeSet::new();
   for w in self.sources(){
    if !self.inside(Pos{z,p:w.p})||!cardinal(w.d)||self.inside(Pos{z,p:sub(w.p,w.d)})||!used.insert((w.p,w.d)){return Err("invalid wind source".into());}
    let p=(w.p[0]+w.p[1])%2;if parity.is_some()&&parity!=Some(p){return Err("wind source parity".into());}parity=Some(p);
   }
   let mut cells=BTreeSet::new();
   for g in &l.caves{
    if !(1..=2).contains(&g.cells.len()){return Err("cave size".into());}
    let mut external=0;
    for c in &g.cells{
     let q=Pos{z,p:c.p};
     if !self.inside(q)||self.block(q).is_some()||!cells.insert(c.p)||!(1..=2).contains(&c.openings.len())||c.openings.iter().any(|&d|!cardinal(d))||c.openings.iter().copied().collect::<BTreeSet<_>>().len()!=c.openings.len(){return Err("invalid cave cell".into());}
     for &d in &c.openings{
      if let Some(other)=g.cells.iter().find(|o|o.p==add(c.p,d)){
       if !other.openings.contains(&neg(d)){return Err("nonreciprocal cave connection".into());}
      }else{external+=1;}
     }
    }
    if g.cells.len()==2{
     let(a,b)=(&g.cells[0],&g.cells[1]);let d=sub(b.p,a.p);
     if !cardinal(d)||!a.openings.contains(&d)||!b.openings.contains(&neg(d))||external!=2{return Err("invalid two-cell tunnel".into());}
    }
   }
  }
  if !self.inside(self.ball)||self.block(self.ball).is_some(){return Err("invalid treasure".into());}
  let mut occupied=BTreeSet::new();
  for list in [&self.waters,&self.stones]{
   let mut ids=BTreeSet::new();
   for b in list{
    if !ids.insert(b.id)||!self.inside(b.at)||self.block(b.at).is_some()||self.cave(b.at).is_some()||!occupied.insert(b.at){return Err("invalid body".into());}
   }
  }
  if self.stones.iter().any(|b|b.at==self.ball){return Err("stone overlaps treasure".into());}
  if let Some(id)=self.held{if !self.waters.iter().any(|b|b.id==id&&b.at==self.ball){return Err("invalid retained treasure".into());}}
  Ok(())
 }
 fn wind_field(&self)->BTreeMap<Pos,Vec<Hit>>{
  let mut field:BTreeMap<Pos,Vec<Hit>>=BTreeMap::new();
  for(z,_)in self.layers.iter().enumerate(){for w in self.sources(){
   let(mut p,mut d,mut distance)=(w.p,w.d,1);let mut seen=BTreeSet::new();
   loop{
    let q=Pos{z,p};if !self.inside(q)||self.block(q).is_some(){break;}
    let incoming=neg(d);
    let outgoing=if let Some(c)=self.cave(q){
     if !c.openings.contains(&incoming){break;}
     c.openings.iter().copied().find(|&v|v!=incoming)
    }else{Some(d)};
    if !seen.insert((q,d)){break;}
    field.entry(q).or_default().push(Hit{d:outgoing,distance});
    let Some(next)=outgoing else{break;};d=next;p=add(p,d);distance+=1;
   }
  }}
  field
 }
}
fn choose(hits:&[Hit])->Choice{
 if hits.is_empty(){return Choice{d:None,distance:None,alignment:0};}
 let mut nearest:BTreeMap<P,usize>=BTreeMap::new();let mut stop=usize::MAX;
 for h in hits{if let Some(d)=h.d{nearest.entry(d).and_modify(|v|*v=(*v).min(h.distance)).or_insert(h.distance);}else{stop=stop.min(h.distance);}}
 let mut cancelled=Vec::new();
 for (&d,&dist) in &nearest.clone(){if nearest.contains_key(&d)&&nearest.get(&neg(d))==Some(&dist){nearest.remove(&d);nearest.remove(&neg(d));cancelled.push((d,dist));}}
 let mut ranked:Vec<_>=nearest.into_iter().collect();
 ranked.sort_by_key(|(d,dist)|(*dist,std::cmp::Reverse(d[1])));
 let _balance=cancelled.iter().map(|(_,dist)|*dist).fold(stop,usize::min);
 if let Some(&(d,dist))=ranked.first(){
  if dist<=stop&&ranked.get(1).map_or(true,|(other,dd)|*dd!=dist||other[1]!=d[1]){return Choice{d:Some(d),distance:Some(dist),alignment:d[1] as i8};}
 }
 Choice{d:None,distance:None,alignment:0}
}
fn target_key(s:&State,q:Pos)->usize{q.z*(s.n*s.n) as usize+(q.p[1]*s.n+q.p[0]) as usize}

#[derive(Default)]
struct SettlementHistory {
 seen: HashSet<String>,
 wind_field: Option<BTreeMap<Pos, Vec<Hit>>>,
 proof_events: Vec<ProofEvent>,
}
impl SettlementHistory {
 fn board_changed(&mut self) {
  // Each freeze consumes a water. Between freezes, ice can only disappear.
  self.seen.clear();
  self.wind_field = None;
 }
 fn mark_proof(&mut self, event: ProofEvent) {
  if !self.proof_events.contains(&event) {
   self.proof_events.push(event);
  }
 }
}

fn step(s:&mut State,opt:&Options,phase:u8,momentum:&mut BTreeMap<String,Direction>,events:&mut Vec<String>,history:&mut SettlementHistory)->bool{
 let fall=phase==0;
 if phase==1&&s.sources().is_empty(){return false;}
 let actors=s.actors();let occupied:BTreeMap<_,_>=actors.iter().enumerate().map(|(i,b)|(b.at,i)).collect();
 let field=(phase==1).then(||history.wind_field.get_or_insert_with(||s.wind_field()));
 let mut proposals=Vec::new();let mut destinations=BTreeMap::new();let mut breaks=BTreeSet::new();let mut directions=BTreeMap::new();let mut freezes=Vec::new();
 for(i,b)in actors.iter().enumerate(){
  let choice=if fall{Choice{d:None,distance:Some(0),alignment:0}}else if let Some(ref field)=field{choose(field.get(&b.at).map(Vec::as_slice).unwrap_or(&[]))}else{Choice{d:Some(G),distance:Some(0),alignment:0}};
  let dir=if fall{Direction::Fall}else{let Some(d)=choice.d else{continue;};Direction::Slide(d)};
  directions.insert(i,dir);
  let q=if fall{Pos{z:b.at.z+1,p:b.at.p}}else{Pos{z:b.at.z,p:add(b.at.p,choice.d.unwrap())}};
  if fall&&(!s.hole(b.at)||s.cave(b.at).is_some()||(b.kind==Type::Ball&&s.supported())){continue;}
  if q.z==s.layers.len(){
   let allowed=b.kind==Type::Ball||if b.held{opt.held_exit=="clear"}else{opt.non_treasure_exit=="drain"};
   if !allowed{continue;}
  }else{
   if !s.inside(q)||!s.passage(b.at,q,b.kind){continue;}
   if let Some(j)=s.block(q){
    if s.layers[q.z].blocks[j].ice&&b.kind==Type::Water{freezes.push((i,q));continue;}
    if !(s.layers[q.z].blocks[j].ice&&(b.kind==Type::Ball||b.kind==Type::Stone)&&momentum.get(&b.key())==Some(&dir)){continue;}
    breaks.insert(i);
   }
  }
  let next=occupied.get(&q).copied();
  let capture=next.map_or(false,|j|{let a=actors[j];(b.kind==Type::Ball&&a.kind==Type::Water&&!a.held)||(b.kind==Type::Water&&!b.held&&a.kind==Type::Ball)});
  proposals.push(Proposal{id:i,target:target_key(s,q),distance:choice.distance,alignment:choice.alignment,occupant:next,can_capture:capture});
  destinations.insert(i,q);
 }
 let moving:BTreeSet<_>=resolve_moves(&proposals).into_iter().collect();
 let broken:BTreeSet<Pos>=moving.iter().filter(|&&i|breaks.contains(&i)).map(|i|destinations[i]).collect();
 let freezing:Vec<_>=freezes.into_iter().filter(|(_,q)|!broken.contains(q)).collect();
 if !freezing.is_empty(){
  history.board_changed();
  for (i,_) in freezing{
   let b=actors[i];s.waters.retain(|w|w.id!=b.id);
   s.layers[b.at.z].blocks.push(Block{fixed:true,ice:true,cells:vec![b.at.p]});
   momentum.remove(&b.key());if b.held{s.held=None;s.failed=true;}
   events.push("freeze".into());
  }
  s.prune_support();return true;
 }
 let mut claims:BTreeMap<usize,Vec<&Proposal>>=BTreeMap::new();
 for p in &proposals{claims.entry(p.target).or_default().push(p);}
 let rank=|p:&Proposal|(p.distance.unwrap_or(usize::MAX),std::cmp::Reverse(p.alignment));
 let mut winners=BTreeSet::new();
 for list in claims.values_mut(){list.sort_by_key(|p|rank(p));if list.len()==1||rank(list[0])!=rank(list[1]){winners.insert(list[0].id);}}
 if let Some(i)=actors.iter().position(|a|a.kind==Type::Ball){
  if winners.contains(&i){
   if let Some(&j)=occupied.get(&destinations[&i]){
    let w=actors[j];
    if w.kind==Type::Water&&!w.held&&winners.contains(&j)&&destinations[&j]==actors[i].at{
     s.ball=w.at;s.capture();s.prune_support();momentum.remove("ball");momentum.remove(&w.key());
     events.push("capture".into());return true;
    }
   }
  }
 }
 if !broken.is_empty(){history.board_changed();}
 for &i in &moving {
  if breaks.contains(&i) {
   let q=destinations[&i];
   let j=s.block(q).expect("ice target");
   s.layers[q.z].blocks.remove(j);
   momentum.remove(&actors[i].key());
   events.push("ice-break".into());
   if actors[i].kind == Type::Stone {
    history.mark_proof(ProofEvent::StoneBreak);
   }
  }
 }
 for(i,b)in actors.iter().enumerate(){let k=b.key();if moving.contains(&i){momentum.insert(k,directions[&i]);}else if directions.get(&i).is_some()&&momentum.get(&k)==directions.get(&i){momentum.remove(&k);}}
 if moving.is_empty(){return false;}
 let was=s.held;
 for &i in &moving{
  let b=actors[i];let q=destinations[&i];
  if q.z==s.layers.len(){
   match b.kind{Type::Water=>s.waters.retain(|x|x.id!=b.id),Type::Stone=>s.stones.retain(|x|x.id!=b.id),Type::Ball=>{}}
   if b.kind==Type::Ball||b.held{s.clear=true;s.held=None;}
  }else{
   match b.kind{
    Type::Ball=>{
     if !fall && s.cave(b.at).is_some() && s.cave(q).is_none() {
      history.mark_proof(ProofEvent::CaveExit);
     }
     s.ball=q;
    },
    Type::Water=>s.waters.iter_mut().find(|x|x.id==b.id).unwrap().at=q,
    Type::Stone=>s.stones.iter_mut().find(|x|x.id==b.id).unwrap().at=q,
   }
   if b.held{s.ball=q;}
  }
 }
 if !s.clear{s.capture();s.reached=s.reached.max(s.ball.z);}s.prune_support();
 if was!=s.held{momentum.remove("ball");if let Some(id)=s.held{momentum.remove(&format!("w:{id}"));}}
 events.push(if s.clear{"goal"}else if fall{"fall"}else if phase==1{"wind"}else{"slide"}.into());true
}
fn rise(s:&mut State,momentum:&mut BTreeMap<String,Direction>,events:&mut Vec<String>)->bool{
 if s.held.is_none()||s.ball.z==0{return false;}
 let q=Pos{z:s.ball.z-1,p:s.ball.p};
 if !s.hole(q)||s.block(q).is_some()||s.cave(q).is_some()||s.stones.iter().any(|b|b.at==q){return false;}
 let carrier=s.held;s.ball=q;s.capture();s.rise_support=carrier;s.prune_support();momentum.remove("ball");events.push("rise".into());true
}
fn settle(mut s:State,opt:&Options)->Result<ResultState,String>{
 if !matches!(opt.non_treasure_exit.as_str(),"drain"|"block")||!matches!(opt.held_exit.as_str(),"clear"|"block"){return Err("explicit exit policies required".into());}
 let mut events=Vec::new();if s.clear||s.failed{return Ok(ResultState{state:s,events,proof_events:Vec::new()});}
 s.validate()?;for l in &mut s.layers{for b in &mut l.blocks{if b.ice{b.fixed=true;}}}s.capture();s.prune_support();
 let(mut phase,mut history,mut momentum)=(0u8,SettlementHistory::default(),BTreeMap::new());
 while !s.clear&&!s.failed{
  let dynamic=(phase,s.ball,&s.waters,&s.stones,s.held,s.rise_support,s.reached,&momentum);
  let key=serde_json::to_string(&dynamic).map_err(|e|e.to_string())?;
  if !history.seen.insert(key){s.failed=true;events.push("cycle".into());break;}
  match phase{
   0=>{if !step(&mut s,opt,0,&mut momentum,&mut events,&mut history){phase=1;}},
   1=>{phase=if step(&mut s,opt,1,&mut momentum,&mut events,&mut history){0}else{2};},
   2=>{phase=if step(&mut s,opt,2,&mut momentum,&mut events,&mut history){0}else{3};},
   _=>{if rise(&mut s,&mut momentum,&mut events){phase=0;continue;}break;},
  }
 }
 Ok(ResultState{state:s,events,proof_events:history.proof_events})
}
// Reuse GameFactory's bounded unit-cost BFS; keep legacy solver unchanged.
#[path="../vendor/gamefactory/search.rs"]
mod search;
const DIRS:[P;4]=[[0,-1],[1,0],[0,1],[-1,0]];
#[derive(Clone,Copy,Debug,Serialize,Deserialize)]
#[serde(tag="kind",rename_all="lowercase")]
enum Action{Rotate{z:usize,d:i8},Move{z:usize,i:usize,d:usize}}
fn initial(s:State)->Result<State,String>{
 if s.ball.z!=0||s.clear||s.failed||s.rise_support.is_some(){return Err("bad initial state".into());}
 s.validate()?;
 for(z,l) in s.layers.iter().enumerate(){
  if l.holes.is_empty()||(z+1==s.layers.len()&&l.holes.len()!=1)||l.holes.iter().any(|&p|!s.inside(Pos{z,p}))||l.holes.iter().copied().collect::<BTreeSet<_>>().len()!=l.holes.len(){return Err("bad holes".into());}
  let mut used=BTreeSet::new();
  for b in &l.blocks{
   if b.cells.is_empty()||(b.ice&&(!b.fixed||b.cells.len()!=1)){return Err("bad block".into());}
   for &p in &b.cells{if !s.inside(Pos{z,p})||!used.insert(p){return Err("bad block occupancy".into());}}
   let mut seen=vec![b.cells[0]];let mut i=0;
   while i<seen.len(){let q=seen[i];for &p in &b.cells{if cardinal(sub(p,q))&&!seen.contains(&p){seen.push(p);}}i+=1;}
   if seen.len()!=b.cells.len(){return Err("disconnected block".into());}
  }
 }
 let r=settle(s,&default_options())?;
 if !r.events.is_empty()||r.state.clear||r.state.failed{return Err("unstable start".into());}
 Ok(r.state)
}
fn legal(s:&State,a:Action)->bool{
 if s.clear||s.failed{return false;}
 let z=match a{Action::Rotate{z,..}|Action::Move{z,..}=>z};
 if z>s.ball.z||z>=s.layers.len(){return false;}
 match a{
  Action::Rotate{d,..}=>d==1||d==-1,
  Action::Move{i,d,..}=>{
   let l=&s.layers[z];let Some(b)=l.blocks.get(i)else{return false;};let Some(&delta)=DIRS.get(d)else{return false;};
   if b.fixed||b.ice{return false;}
   b.cells.iter().all(|&p|{
    let q=Pos{z,p:add(p,delta)};
    s.inside(q)&&!l.blocks.iter().enumerate().any(|(j,o)|j!=i&&o.cells.contains(&q.p))&&s.cave(q).is_none()&&s.ball!=q&&
    !s.waters.iter().chain(s.stones.iter()).any(|o|o.at==q)
   })
  }
 }
}
fn actions(s:&State)->Vec<Action>{
 let mut out=Vec::new();if s.clear||s.failed{return out;}
 for z in 0..=s.ball.z{
  for d in [-1,1]{out.push(Action::Rotate{z,d});}
  for(i,b)in s.layers[z].blocks.iter().enumerate(){if !b.fixed&&!b.ice{for d in 0..4{let a=Action::Move{z,i,d};if legal(s,a){out.push(a);}}}}
 }out
}
fn apply(s:&State,a:Action)->Result<Option<ResultState>,String>{
 if !legal(s,a){return Ok(None);}
 let mut t=s.clone();
 match a{
  Action::Rotate{z,d}=>{
   let n=t.n;let rot=|[x,y]:P|if d==1{[n-1-y,x]}else{[y,n-1-x]};
   let vec=|[x,y]:P|if d==1{[-y,x]}else{[y,-x]};
   let l=&mut t.layers[z];
   for p in &mut l.holes{*p=rot(*p);}
   for b in &mut l.blocks{for p in &mut b.cells{*p=rot(*p);}}
   for g in &mut l.caves{for c in &mut g.cells{c.p=rot(c.p);for v in &mut c.openings{*v=vec(*v);}}}
   if t.ball.z==z{t.ball.p=rot(t.ball.p);}
   for b in t.waters.iter_mut().chain(t.stones.iter_mut()){if b.at.z==z{b.at.p=rot(b.at.p);}}
  },
  Action::Move{z,i,d}=>{for p in &mut t.layers[z].blocks[i].cells{*p=add(*p,DIRS[d]);}}
 }
 settle(t,&default_options()).map(Some)
}
fn key(s: &State) -> Vec<u8> {
 // Board dimensions and wind sources are constant within a search. Preserve
 // actor IDs, layer contents and piece order, including action indices.
 let cell = |[x, y]: P| (y * s.n + x) as u8;
 let position = |p: Pos| [p.z as u8, cell(p.p)];
 let mut key = Vec::new();
 key.extend(position(s.ball));
 key.extend([u8::from(s.clear), u8::from(s.failed)]);
 key.extend(s.reached.to_le_bytes());
 for id in [s.held, s.rise_support] {
  key.push(u8::from(id.is_some()));
  if let Some(id) = id {
   key.extend(id.to_le_bytes());
  }
 }
 for bodies in [&s.waters, &s.stones] {
  key.extend((bodies.len() as u16).to_le_bytes());
  for body in bodies {
   key.extend(body.id.to_le_bytes());
   key.extend(position(body.at));
  }
 }
 for layer in &s.layers {
  // A validated layer has at most 144 cells, so each count fits in a byte.
  key.push(layer.holes.len() as u8);
  key.extend(layer.holes.iter().copied().map(cell));
  key.push(layer.blocks.len() as u8);
  for block in &layer.blocks {
   key.extend([u8::from(block.fixed) | (u8::from(block.ice) << 1), block.cells.len() as u8]);
   key.extend(block.cells.iter().copied().map(cell));
  }
  key.push(layer.caves.len() as u8);
  for cave in &layer.caves {
   key.push(cave.cells.len() as u8);
   for cave_cell in &cave.cells {
    key.extend([cell(cave_cell.p), cave_cell.openings.len() as u8]);
    key.extend(cave_cell.openings.iter().map(|&[x, y]| ((y + 1) * 3 + x + 1) as u8));
   }
  }
 }
 key
}
#[derive(Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum ProofEvent {
 IceBreak,
 Freeze,
 Rise,
 Wind,
 CaveExit,
 StoneBreak,
}
impl ProofEvent {
 fn name(self) -> &'static str {
  match self {
   Self::IceBreak => "ice-break",
   Self::Freeze => "freeze",
   Self::Rise => "rise",
   Self::Wind => "wind",
   Self::CaveExit => "cave-exit",
   Self::StoneBreak => "stone-break",
  }
 }
}

#[derive(Deserialize)]
struct GameRequest {
 state: State,
 #[serde(default)]
 actions: Vec<Action>,
 #[serde(default = "default_cap")]
 cap: usize,
 #[serde(rename = "avoidEvent")]
 avoid_event: Option<ProofEvent>,
 #[serde(rename = "maxMoves")]
 max_moves: Option<usize>,
}
fn default_cap()->usize{50000}
#[derive(Serialize)]
struct GameResult{status:&'static str,path:Vec<Action>,visited:usize,expanded:usize,legal:Vec<Action>,replay:Vec<Option<ResultState>>}
fn game_request(req:GameRequest)->Result<GameResult,String>{
 let root=initial(req.state)?;
 let legal=actions(&root);
 let mut replay=Vec::new();let mut cur=root.clone();
 for a in req.actions{let r=apply(&cur,a)?;if let Some(ref r)=r{cur=r.state.clone();}replay.push(r);}
 // Unexpected physics errors must not be treated as unsolvable edges.
 let avoided = req.avoid_event;
 let mut error=None;
 let result = search::bounded_bfs(
  (root, 0),
  req.cap,
  |(state, _)| key(state),
  |(state, _)| state.clear,
  |(state, depth)| if Some(*depth) == req.max_moves { Vec::new() } else { actions(state) },
  |(state, depth), action| match apply(state, action) {
   Ok(Some(r)) if !r.state.failed && !avoided.is_some_and(|event| r.has_proof_event(event)) =>
    Some((r.state, depth + 1)),
   Ok(_) => None,
   Err(e) => { error = Some(e); None }
  },
 );
 if let Some(e)=error{return Err(e);}
 let status = if req.max_moves.is_some() && result.status == "unsolvable" {
  "no-solution-within-depth"
 } else {
  result.status
 };
 Ok(GameResult{status,path:result.path,visited:result.visited,expanded:result.expanded,legal,replay})
}
fn main()->Result<(),Box<dyn std::error::Error>>{
 let mut input=String::new();io::stdin().read_to_string(&mut input)?;
 if std::env::args().nth(1).as_deref()==Some("game"){
  let requests:Vec<GameRequest>=serde_json::from_str(&input)?;
  let output:Vec<_>=requests.into_iter().map(game_request).collect();
  println!("{}",serde_json::to_string(&output)?);
 }else{
  let requests:Vec<Request>=serde_json::from_str(&input)?;
  let output:Vec<_>=requests.into_iter().map(|r|settle(r.state,&r.options)).collect();
  println!("{}",serde_json::to_string(&output)?);
 }Ok(())
}

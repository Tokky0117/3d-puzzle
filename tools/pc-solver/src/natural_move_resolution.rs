//! Discrete movement arbitration: game supplies geometry, ranking and capture policy.
//! None distance = unforced/infinite; None occupant = empty. Actor/target IDs are opaque.
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Copy, Debug)]
pub struct Proposal {
    pub id: usize, pub target: usize, pub distance: Option<usize>,
    pub alignment: i8, pub occupant: Option<usize>, pub can_capture: bool,
}
fn rank(p: &Proposal) -> (usize, std::cmp::Reverse<i8>) {
    (p.distance.unwrap_or(usize::MAX), std::cmp::Reverse(p.alignment))
}
pub fn resolve_moves(proposals: &[Proposal]) -> Vec<usize> {
    let mut claims: BTreeMap<usize, Vec<Proposal>> = BTreeMap::new();
    for &p in proposals { claims.entry(p.target).or_default().push(p); }
    let mut candidates = BTreeMap::new();
    for list in claims.values_mut() {
        list.sort_by_key(rank);
        if list.len()==1 || rank(&list[0])!=rank(&list[1]) {
            candidates.insert(list[0].id,list[0]);
        }
    }
    fn eligible(id:usize,c:&BTreeMap<usize,Proposal>,memo:&mut BTreeMap<usize,bool>,
        stack:&mut Vec<usize>,ring:&mut BTreeSet<usize>)->bool {
        if let Some(&v)=memo.get(&id){return v;}
        if let Some(i)=stack.iter().position(|&v|v==id){
            ring.extend(stack[i..].iter().copied());return false;
        }
        let Some(p)=c.get(&id).copied() else{return false;};
        stack.push(id);
        let ok=match p.occupant {
            None=>true,
            Some(other)=>eligible(other,c,memo,stack,ring)||p.can_capture,
        };
        stack.pop();
        let ok=ok&&!ring.contains(&id);
        memo.insert(id,ok);ok
    }
    let(mut memo,mut stack,mut ring)=(BTreeMap::new(),Vec::new(),BTreeSet::new());
    candidates.keys().copied().filter(|&id|eligible(id,&candidates,&mut memo,&mut stack,&mut ring)).collect()
}
#[cfg(test)]
mod tests {
    use super::*;
    fn p(id:usize,target:usize,distance:Option<usize>,alignment:i8,occupant:Option<usize>,can_capture:bool)->Proposal {
        Proposal{id,target,distance,alignment,occupant,can_capture}
    }
    #[test] fn fixtures(){
        let f=Some(1);let g=Some(3);
        let cases=vec![
            (vec![p(0,1,f,0,None,false),p(1,1,g,1,None,false)],vec![0]),
            (vec![p(0,1,f,0,None,false),p(1,1,f,1,None,false)],vec![1]),
            (vec![p(0,1,f,0,None,false),p(1,1,f,0,None,false)],vec![]),
            (vec![p(0,1,None,1,None,false),p(1,1,g,-1,None,false)],vec![1]),
            (vec![p(0,1,f,0,Some(1),false),p(1,2,f,0,None,false)],vec![0,1]),
            (vec![p(0,1,f,0,Some(1),true),p(1,2,f,0,Some(2),false)],vec![0]),
            (vec![p(0,1,f,0,Some(1),true),p(1,0,f,0,Some(0),true)],vec![]),
            (vec![p(0,1,f,0,Some(1),false),p(1,2,f,0,Some(2),false),p(2,0,f,0,Some(0),false)],vec![]),
        ];
        for (input,expected) in cases {assert_eq!(resolve_moves(&input),expected);}
    }
}

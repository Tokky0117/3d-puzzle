//! Dependency-free bounded unit-cost BFS and compact path reconstruction.
//! The caller owns state identity, action ordering and transition legality.
use std::{collections::HashSet,hash::Hash};
#[derive(Debug,PartialEq,Eq)]
pub struct SearchResult<A>{pub status:&'static str,pub path:Vec<A>,pub visited:usize,pub expanded:usize}
pub fn bounded_bfs<S,K,A,FKey,FGoal,FActions,FNext>(
 root:S,cap:usize,mut key:FKey,mut goal:FGoal,mut actions:FActions,mut next:FNext
)->SearchResult<A>
where K:Eq+Hash,A:Copy,FKey:FnMut(&S)->K,FGoal:FnMut(&S)->bool,
 FActions:FnMut(&S)->Vec<A>,FNext:FnMut(&S,A)->Option<S>{
 if cap==0{return SearchResult{status:"limit",path:vec![],visited:0,expanded:0};}
 struct Node<S,A>{state:S,parent:usize,action:Option<A>}
 let mut seen=HashSet::new();seen.insert(key(&root));
 let mut nodes=vec![Node{state:root,parent:0,action:None}];let mut i=0;
 while i<nodes.len(){
  if goal(&nodes[i].state){
   let mut path=Vec::new();let mut j=i;
   while let Some(a)=nodes[j].action{path.push(a);j=nodes[j].parent;}
   path.reverse();return SearchResult{status:"solved",path,visited:seen.len(),expanded:i};
  }
  let mut limited=false;
  for a in actions(&nodes[i].state){
   let Some(s)=next(&nodes[i].state,a)else{continue;};let k=key(&s);
   if seen.contains(&k){continue;}
   if seen.len()>=cap{limited=true;continue;}
   seen.insert(k);nodes.push(Node{state:s,parent:i,action:Some(a)});
  }
  if limited{return SearchResult{status:"limit",path:vec![],visited:seen.len(),expanded:i+1};}
  i+=1;
 }
 SearchResult{status:"unsolvable",path:vec![],visited:seen.len(),expanded:i}
}
/// The root record is index zero. Each non-root parent must precede its child.
/// Preserves the caller's 8-byte [parent, packed_action] history layout.
#[inline]
pub fn reconstruct_packed<A,F:FnMut(u32)->A>(history:&[[u32;2]],mut index:u32,mut decode:F)->Vec<A>{
 let mut path=Vec::new();
 while index!=0{let [parent,a]=history[index as usize];assert!(parent<index,"invalid parent");path.push(decode(a));index=parent;}
 path.reverse();path
}
#[cfg(test)]
mod tests{
 use super::*;
 fn run(cap:usize,target:u8)->SearchResult<u8>{
  bounded_bfs(0u8,cap,|s|*s,|s|*s==target,|_|vec![1,2,0],|s,a|s.checked_add(a).filter(|&v|v<=4))
 }
 #[test]fn exact_and_deterministic(){let r=run(10,4);assert_eq!(r.status,"solved");assert_eq!(r.path,vec![2,2]);assert_eq!(r.visited,5);assert_eq!(r.expanded,4);}
 #[test]fn cap_and_exhaustion(){assert_eq!(run(0,0),SearchResult{status:"limit",path:vec![],visited:0,expanded:0});assert_eq!(run(1,0).status,"solved");assert_eq!(run(2,1),SearchResult{status:"limit",path:vec![],visited:2,expanded:1});assert_eq!(run(10,9).status,"unsolvable");assert_eq!(run(5,4).status,"solved");}
 #[test]fn rejected_edges(){let r=bounded_bfs(0u8,8,|s|*s,|s|*s==3,|_|vec![1,2],|s,a|if a==2{None}else{s.checked_add(a).filter(|&v|v<=3)});assert_eq!(r.path,vec![1,1,1]);}
 #[test]fn history(){assert_eq!(std::mem::size_of::<[u32;2]>(),8);assert_eq!(reconstruct_packed(&[[0,0],[0,8],[0,9],[1,7]],3,|a|a),vec![8,7]);assert!(reconstruct_packed(&[[0,0]],0,|a|a).is_empty());}
 #[test]#[should_panic(expected="invalid parent")]fn malformed_history(){reconstruct_packed(&[[0,0],[1,2]],1,|a|a);}
}

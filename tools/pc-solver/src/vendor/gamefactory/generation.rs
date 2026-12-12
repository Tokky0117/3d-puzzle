//! Deterministic candidate generation and conservative proof classification.
pub struct SeededRng {state:u64}
impl SeededRng{
 pub fn new(seed:u64)->Self{Self{state:seed}}
 // Exact legacy LCG: high 32 bits reduced modulo bound, not a cryptographic RNG.
 pub fn index(&mut self,bound:usize)->usize{
  assert!(bound>0);self.state=self.state.wrapping_mul(6364136223846793005).wrapping_add(1);((self.state>>32)as usize)%bound
 }
}
#[derive(Debug,PartialEq,Eq)]
pub enum Necessity{Required,Optional,Unknown}
/// Only exhaustive failure of the restricted search proves necessity.
pub fn necessity(status:&str)->Necessity{match status{"unsolvable"=>Necessity::Required,"solved"=>Necessity::Optional,_=>Necessity::Unknown}}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn rng_parity(){for seed in [0,1,44019,u64::MAX]{let mut old:u64=seed;let mut new=SeededRng::new(seed);for bound in [1,2,5,144,1000,3].into_iter().cycle().take(300){old=old.wrapping_mul(6364136223846793005).wrapping_add(1);assert_eq!(new.index(bound),((old>>32)as usize)%bound);}}}
 #[test]fn proof_status(){assert_eq!(necessity("unsolvable"),Necessity::Required);assert_eq!(necessity("solved"),Necessity::Optional);for s in ["limit","not-run","error",""]{assert_eq!(necessity(s),Necessity::Unknown);}}
}

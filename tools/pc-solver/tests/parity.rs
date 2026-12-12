use puzzle_pc::{Action,State,Stage,solve,shapes,orientations,dense_candidate};
use serde::Deserialize;
use serde_json::Value;
#[derive(Deserialize)]
struct FixtureSet { cases:Vec<Case> }
#[derive(Deserialize)]
struct Case { name:String,stage:Stage,initial:Value,steps:Vec<Step>,shortest:Option<usize> }
#[derive(Deserialize)]
struct Step { action:Action,frames:Vec<Frame> }
#[derive(Deserialize)]
struct Frame { kind:String,state:Value }
fn cases()->Vec<Case>{serde_json::from_str::<FixtureSet>(include_str!("../fixtures.json")).unwrap().cases}
#[test]
fn javascript_frame_parity(){
    let mut actions=0;let mut frames=0;
    for c in cases(){
        let mut s=State::new(&c.stage).unwrap();
        assert_eq!(s.snapshot(),c.initial,"initial {}",c.name);
        for (i,step) in c.steps.iter().enumerate(){
            let mut seen=0;
            s=s.apply_traced(step.action,|state,kind|{
                let expected=step.frames.get(seen).expect("extra native frame");
                assert_eq!(kind,expected.kind.as_str(),"kind {} step {i} frame {seen}",c.name);
                assert_eq!(state.snapshot(),expected.state,"state {} step {i} frame {seen}",c.name);
                seen+=1;
            }).expect("reference action rejected");
            assert_eq!(seen,step.frames.len(),"frame count {}",c.name);
            actions+=1;frames+=seen;
        }
    }
    println!("JS reference: {actions} actions, {frames} frames");
    assert_eq!(actions,206);assert_eq!(frames,377);
}
#[test]
fn shortest_paths_and_replay(){
    for c in cases(){
        if let Some(expected)=c.shortest{
            let s=State::new(&c.stage).unwrap();let result=solve(s.clone(),50_000);
            assert_eq!(result.status,"solved","{}",c.name);
            assert_eq!(result.path.len(),expected,"{}",c.name);
            let mut t=s;for a in result.path{t=t.apply(a).expect("native path invalid");}
            assert_eq!(t.snapshot()["clear"],true,"{}",c.name);
        }
    }
}
#[test]
fn catalog_and_packing(){
    let all=shapes().unwrap();assert_eq!(all.len(),11);
    let variants:Vec<_>=all.iter().flat_map(orientations).collect();
    assert_eq!(variants.len(),28);
    let unique:std::collections::HashSet<_>=variants.iter().collect();
    assert_eq!(unique.len(),28);
    for (n,p) in [(5,80),(6,85),(8,90),(10,80),(11,90),(12,90)]{
        let s=dense_candidate(n,p,123).unwrap();
        let filled:usize=s.layers[0].blocks.iter().map(|b|b.cells.len()).sum();
        assert_eq!(filled,(n*n*p/100).min(n*n-2));
        State::new(&s).unwrap();
    }
}
#[test]
fn bounded_search_and_invalid_actions(){
    let c=cases().remove(0);let s=State::new(&c.stage).unwrap();
    assert_eq!(solve(s.clone(),1).status,"limit");
    assert!(!s.legal(Action::Rotate{z:1,d:1}));
    assert!(!s.legal(Action::Rotate{z:0,d:0}));
    assert!(!s.legal(Action::Insert{z:0,p:[0,0]}));
    assert!(!s.legal(Action::Move{z:0,i:100,d:0}));
}

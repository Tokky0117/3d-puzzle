use puzzle_pc::{Action,Block,Layer,Stage,State,solve_astar};
use serde_json::{json,Value};
fn record(stage:Stage,path:Vec<Action>)->Value{
    let mut s=State::new(&stage).unwrap();let initial=s.snapshot();
    let mut steps=Vec::new();
    for a in path{
        let mut frames=Vec::new();
        s=s.apply_traced(a,|state,kind|frames.push(json!({"kind":kind,"state":state.snapshot()}))).unwrap();
        steps.push(json!({"action":a,"frames":frames}));
    }
    json!({"stage":stage,"initial":initial,"steps":steps})
}
fn main(){
    let mut cases=Vec::new();
    for n in [10,11,12]{
        let dry=Stage{name:format!("wide-{n}-3layer"),n,start:[n-1,n-1],
            layers:(0..3).map(|_|Layer{holes:vec![[0,n-1]],blocks:vec![]}).collect(),water_enabled:false};
        let sol=solve_astar(State::new(&dry).unwrap(),10000);
        assert_eq!(sol.status,"solved");assert_eq!(sol.path.len(),3);
        cases.push(record(dry,sol.path));
        let wet=Stage{name:format!("wide-{n}-water"),n,start:[n-1,n-1],layers:vec![
            Layer{holes:vec![[n-2,n-1]],blocks:vec![]},Layer{holes:vec![[0,0]],blocks:vec![]}
        ],water_enabled:true};
        cases.push(record(wet,vec![Action::Insert{z:0,p:[n-2,n-1]},Action::Rotate{z:0,d:-1}]));
        // >64 pieces: legal move with index 70, in the upper bits of the mask.
        let high_index=if n==12{130}else{70};
        let mut blocks:Vec<Block>=(0..high_index).map(|i|Block{fixed:true,cells:vec![[i%n,i/n]]}).collect();
        blocks.push(Block{fixed:false,cells:vec![[n-2,n-1]]});
        let stage=Stage{name:format!("wide-{n}-pieces"),n,start:[n-1,n-1],layers:vec![
            Layer{holes:vec![[0,n-1]],blocks}
        ],water_enabled:false};
        cases.push(record(stage,vec![Action::Move{z:0,i:high_index,d:3},Action::Rotate{z:0,d:-1}]));
    }
    println!("{}",json!({"cases":cases}));
}

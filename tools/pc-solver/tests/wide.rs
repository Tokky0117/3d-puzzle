use puzzle_pc::{Action,Layer,State,Stage,solve,solve_astar,solve_baseline};
fn dry(n:usize)->Stage{
    Stage{name:format!("wide-{n}-3layer"),n,start:[n-1,n-1],
        layers:(0..3).map(|_|Layer{holes:vec![[0,n-1]],blocks:vec![]}).collect(),water_enabled:false}
}
#[test]
fn wide_three_layer_shortest(){
    for n in [10,11,12]{
        let root=State::new(&dry(n)).unwrap();
        for r in [solve_baseline(root.clone(),10000),solve(root.clone(),10000),solve_astar(root.clone(),10000)]{
            assert_eq!(r.status,"solved");assert_eq!(r.path.len(),3);
            let mut s=root.clone();for a in r.path{s=s.apply(a).unwrap();}
            assert_eq!(s.snapshot()["clear"],true);
        }
        assert_eq!(solve(root.clone(),1).status,"limit");
        assert_eq!(solve_astar(root,1).status,"limit");
    }
    assert!(State::new(&dry(13)).is_err());
}
#[test]
fn water_above_bit_63(){
    for n in [10,11,12]{
        let stage=Stage{name:"wide-water".into(),n,start:[n-1,n-1],layers:vec![
            Layer{holes:vec![[n-2,n-1]],blocks:vec![]},
            Layer{holes:vec![[0,0]],blocks:vec![]}
        ],water_enabled:true};
        let s=State::new(&stage).unwrap();
        let t=s.apply(Action::Insert{z:0,p:[n-2,n-1]}).unwrap();
        assert_eq!(t.snapshot()["waters"],serde_json::json!([{"z":1,"p":[n-2,n-1]}]));
        assert_eq!(t.snapshot()["ball"],serde_json::json!({"z":0,"p":[n-1,n-1]}));
        let t=t.apply(Action::Rotate{z:0,d:-1}).unwrap();
        assert_eq!(t.snapshot()["waters"],serde_json::json!([{"z":1,"p":[n-2,n-1]}]));
    }
}

#[test]
fn twelve_by_twelve_five_layers(){
    let mut stage=dry(12);stage.layers.resize(5,stage.layers[0].clone());
    let root=State::new(&stage).unwrap();
    // A rotation can allow several aligned holes to be traversed in one action.
    for r in [solve_baseline(root.clone(),100_000),solve(root.clone(),100_000),solve_astar(root.clone(),100_000)]{
        assert_eq!(r.status,"solved");assert_eq!(r.path.len(),4);
        let mut s=root.clone();for a in r.path{s=s.apply(a).unwrap();}
        assert_eq!(s.snapshot()["clear"],true);
    }
    stage.layers.push(stage.layers[0].clone());assert!(State::new(&stage).is_err());
}

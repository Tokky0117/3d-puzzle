use puzzle_pc::{solve_astar, Stage, State};
use serde_json::Value;

#[test]
fn stored_reference_local_optima() {
    for (json, expected) in [(include_str!("../reference-400.json"), 53usize), (include_str!("../reference-600.json"), 59usize)] {
        let c: Value = serde_json::from_str(json).unwrap();
        let stage: Stage = serde_json::from_value(c["stage"].clone()).unwrap();
        assert_eq!(c["shortest"].as_u64().unwrap() as usize, expected);
        assert!(!stage.water_enabled);
        let reports = c["layers"].as_array().unwrap();
        let mut total = 0;
        for (z, report) in reports.iter().enumerate() {
            let mut single = stage.clone();
            single.layers = vec![stage.layers[z].clone()];
            single.start = serde_json::from_value(report["entrance"].clone()).unwrap();
            let sol = solve_astar(State::new(&single).unwrap(), 500_000);
            assert_eq!(sol.status, "solved", "layer {}", z);
            assert_eq!(sol.path.len(), report["local_shortest"].as_u64().unwrap() as usize);
            total += sol.path.len();
        }
        assert_eq!(total, expected);
    }
}

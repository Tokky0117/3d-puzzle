# Natural gimmicks: Rust comparison prototype

- JS reference: `tools/layered-test/natural-physics.mjs`.
- Rust comparison binary: `tools/pc-solver/src/bin/natural_physics.rs`.
- Shared move arbitration: `natural_move_resolution.rs`, copied from GameFactory experimental branch `multi-body-physics-work` (commit 01ecde5bb9613ec0d10026076ba4ed8dbabee2d1).
- No changes to the legacy puzzle state, proof data or released prototype.
- The Rust binary accepts a batch of JSON requests on stdin and returns serialized Result values. It is a reference settle implementation, not yet a shortest-path solver.
- Exit policy remains explicit and experimental; cave vertical movement remains disabled.

## Verification

```sh
cargo build --manifest-path tools/pc-solver/Cargo.toml --bin natural_physics
node tools/layered-test/natural-rust-parity-test.mjs tools/pc-solver/target/debug/natural_physics
```

The comparison covers 10,368 single-layer placements plus 136 rotated special fixtures (17 fixtures, 2 exit policies, 4 orientations), comparing the normalized final state and event kind sequence. Event payloads/intermediate states, stage action legality, shortest-path search, optimized state representation, full generation and runtime performance are not yet verified. The 12x12 five-layer fixture is a boundary-size settling check, not a solved/proven puzzle.

CI: `.github/workflows/natural-gimmicks.yml`. Do not interpret a successful compile as proof of gameplay parity or shortest paths.

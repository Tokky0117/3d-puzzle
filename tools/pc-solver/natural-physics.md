# Natural gimmicks: Rust comparison prototype

- JS reference: `tools/layered-test/natural-physics.mjs`.
- Rust comparison binary: `tools/pc-solver/src/bin/natural_physics.rs`.
- Shared move arbitration: `natural_move_resolution.rs`, copied from GameFactory experimental branch `multi-body-physics-work` (commit 01ecde5bb9613ec0d10026076ba4ed8dbabee2d1).
- No changes to the legacy puzzle state, proof data or released prototype.
- The Rust binary accepts a JSON batch on stdin and returns serialized Result values. Its default mode settles each state. The `game` mode validates the starting board, lists legal actions, replays supplied actions and runs bounded shortest-path BFS.
- Exit policy remains explicit and experimental; cave vertical movement remains disabled.

## Verification

```sh
cargo build --manifest-path tools/pc-solver/Cargo.toml --bin natural_physics
node tools/layered-test/natural-rust-parity-test.mjs tools/pc-solver/target/debug/natural_physics
node tools/layered-test/natural-game-parity-test.mjs tools/pc-solver/target/debug/natural_physics
```

Physics parity covers 10,632 cases and compares normalized settled states and event kinds. Game parity covers 14 cases and compares legal actions at the starting state, search status, shortest witnesses, visited and expanded counts, and the settled states and event kinds of 45 legal replay transitions.

The 12×12 regression boards solve in six moves at three layers and ten moves at five layers. A five-layer fixture containing water, stone, ice, a cave, wind and a movable block solves in eight moves. These are verification boards. Gimmick necessity and production puzzle generation at five layers remain open.

## Search benchmarks

```sh
node tools/layered-test/natural-game-benchmark.mjs 12 5 25000 load
cargo build --release --manifest-path tools/pc-solver/Cargo.toml --bin natural_physics
node tools/layered-test/natural-game-benchmark.mjs 12 5 25000 load --rust-input > natural-benchmark.json
/usr/bin/time -v tools/pc-solver/target/release/natural_physics game < natural-benchmark.json
```

Set the workload to `mixed` and the cap to 5,000 to benchmark the five-layer solve. The `load` workload uses six movable pieces and a covered top-layer hole. It stresses the visit cap while the treasure stays on the top layer. Its `limit` result records that the visit budget ran out.

Median of three fresh Linux processes per runtime, using Node 24.24.0 and Rust 1.100.1 in release mode. The baseline is commit `6cf7bd68d7f08f8e672c2aa70077861e48f55d65`. Peak RSS includes the runtime. JS timing starts after initial board validation. Rust timing includes reading and writing one batch item.

| Board and workload | Visited / expanded | JS time | JS peak RSS | Rust time | Rust peak RSS |
| --- | ---: | ---: | ---: | ---: | ---: |
| 8×8, 3 layers, load | 25,000 / 4,331 | 4,606 → 2,459 ms | 252 → 250 MiB | 918 → 243 ms | 53 → 30 MiB |
| 12×12, 3 layers, load | 25,000 / 4,295 | 6,123 → 2,782 ms | 252 → 250 MiB | 1,006 → 248 ms | 53 → 30 MiB |
| 12×12, 5 layers, load | 25,000 / 4,295 | 5,571 → 3,149 ms | 264 → 253 MiB | 1,074 → 281 ms | 59 → 38 MiB |
| 12×12, 5 layers, mixed | 1,517 / 572 | 1,255 → 603 ms | 94 → 89 MiB | 188 → 73 ms | 11 → 11 MiB |

Both runtimes reuse wind calculations within a settlement and rebuild them after an ice change. Cycle detection stores only the changing fields for that ice configuration. JS search releases expanded boards while keeping the links needed to reconstruct the path. Rust packs the visit keys while retaining piece order and actor identities. Search order, explored states and witness paths agreed with the baseline on the benchmarks.

CI runs both comparisons in `.github/workflows/natural-gimmicks.yml`.

## Generated stages and shortest-path gimmick proofs

`tools/layered-test/natural-generated-stages.json` contains reproducible generation batches. Each stage records its board, shortest witness and a depth-bounded proof for each required event. The batches include 6×6 two-layer boards and a 12×12 three-layer board with a movable domino and an ice-covered exit.

```sh
node tools/layered-test/natural-generate.mjs '{"seed":24,"n":6,"depth":2,"required":["ice-break","wind"],"attempts":65,"cap":4000,"minMoves":5,"movableSize":2}'
node tools/layered-test/natural-generation-test.mjs tools/pc-solver/target/release/natural_physics
```

The generator first proves the shortest move count with ordinary BFS. For each required event it runs BFS again on the same board, rejecting every action whose settlement produces that event. It searches through the proved shortest move count, inclusive. A solution of the same length demonstrates that the event is optional for a shortest clear. A longer route may avoid the event. A search budget hit is inconclusive and excludes the candidate. The Rust batch endpoint accepts the same restrictions as `avoidEvent` and `maxMoves` in `game` mode.

Supported events are ice break, freeze, treasure rise, a wind movement step by any actor, a cave exit by the treasure, and an ice break caused by a stone. For generated cave stages the treasure starts outside the cave. `cave-exit` requires a resolved automatic move from a cave cell into an ordinary cell, so entry alone and motion between cave cells do not qualify. A return through the same opening qualifies. `stone-break` requires the stone to be the actor that breaks the ice. The two labels are reported in per-settlement `proofEvents`, alongside the existing replay events.

A compound stage proves each selected event independently. The current generator covers up to three layers. The catalog uses shortest move count for ordering within each batch.

# PC専用 Rust 探索ツール v0.1

PWAと独立したPC上のコマンドラインツール。ゲーム本体はJavaScriptのまま。ステージJSONを手動で受け渡す。Rust、Cargo、serde/serde_jsonを使用。PCにRust stableを導入し、初回は依存ライブラリ取得用のネット接続が必要。

## 実行

リポジトリのルートから以下を実行。

```sh
cargo test --release --manifest-path tools/pc-solver/Cargo.toml
cargo run --release --manifest-path tools/pc-solver/Cargo.toml -- solve tools/pc-solver/dense-5x5.json 1000000
cargo run --release --manifest-path tools/pc-solver/Cargo.toml -- generate 5 80 42 100 1000000 15
```

generateの引数は盤面N、積み木占有率%、シード、最大候補数、1候補の最大探索状態数、最小手数。単層・水球なしの高密度候補を生成し、BFSの解があり、最短解に積み木移動を含み、最小手数以上の候補をJSONに出力する。出力のstageだけを採用データに用いる。採用決定やPWAへの組み込みは手動。占有率はボールを除く積み木マスの割合。整数マスに切り捨て、ボール以外の空きマスを最低1つ残す。

## 実装

- shapes.json: 1〜4マスの片面ポリオミノ11基本形状、回転で重複しない28方向。鏡像のL/J・S/Zを区別。ゲームルール自体の最大形状を変更しない。生成対象の初期カタログ。
- Rust State: 2〜8の正方形盤面（u64）、階層は可変。固定/可動積み木、穴、水球、ボール、到達履歴を保持。積み木の境界判定、同時落下・水平移動・浮上・排出を実装。
- 探索: BFS、経路復元、固定/可動を区別した順序非依存キー。JSONを探索内部で使用しない。個々のピースの元の順番は経路復元のため保持。上限到達はlimit、完全探索で解なしはunsolvable。動作は現行JavaScriptの水球投入仮仕様に合わせる。
- fixtures.json: JavaScriptエンジン由来23ケース、206操作、377フレーム。既存10問の最短解、5×5高密度問題、ランダム操作列。Rustのフレーム照合、最短手数、経路再生、形状と高密度生成をcargo testで確認する。
- dense-5x5.json: JavaScriptで生成・探索済みの5×5、占有20/25マス（80%）、8積み木、最短21手（積み木移動17・回転4）、JS探索で発見3132状態。Rust版も21手、発見2197状態・展開1900状態、探索時間5ms（GitHub Actions run 48427179685）。

## 未完了

GitHub Actions run 48427179685 でRustコンパイル、23ケース206操作377フレーム、11問の最短手数・経路再生、形状と高密度配置、探索上限のテストに合格。状態メモリ量・大規模探索性能は追加ベンチマークで検証する。A*/IDA*、並列化、複数階層の高密度生成、全最短解・穴利用・詰みの品質評価の移植は後続。従来のJavaScriptソルバーは検証用に残す。生成したステージのPWAへの追加は今回行わない。

## 高密度ベンチマーク

`cargo run --release --manifest-path tools/pc-solver/Cargo.toml --example dense_bench -- 100000 > benchmark.json`

5×5・6×6・8×8、目標占有率80%・90%（5×5は80%のみ）、各8候補、計40候補。1候補10万状態上限。各候補の結果・探索時間・発見/展開状態数を出力し、各条件の積み木移動を含む最長最短解をJSONに記録。`node tools/pc-solver/verify-benchmark.mjs benchmark.json` で選出解をJS再生し、5×5基準問題のJS探索時間も測る。候補の選出は難易度や面白さの保証ではない。
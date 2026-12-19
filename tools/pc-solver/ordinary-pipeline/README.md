# 通常1層のPC量産

Node.js 22.13以上で、リポジトリ直下から実行する。対象は4×4〜12×12の可動積み木のみの1層ステージ。GameFactoryや追加パッケージは不要。

| コード | 工程 | 入出力 |
|---|---|---|
| `01-generate/run.mjs` | 盤面だけを大量生成する。既存PC資産も取り込める | 候補と配置番号をSQLiteに保存 |
| `02-search/run.mjs` | 最短手順を証明し、最短手数と積み木使用率の足切りを判定する | 探索途中、最短手順、監査結果、Lv用の整数指標を同じDBに保存 |
| `03-level/run.mjs` | 足切りを通った盤面の表示Lvを算出する | `03-level/stages.ndjson` に1行1盤面で出力 |

実行時の `--dir` は3工程で同じパスを指定する。同じ盤面を工程ごとに複製せず、DB内でつなぐ。同じディレクトリでは1プロセスずつ実行する。

- `ordinary-pipeline-data/boards.sqlite` に候補、探索途中、証明と判定を保存する。
- `ordinary-pipeline-data/03-level/stages.ndjson` にLv付き盤面を出力する。

## VS CodeからPythonで実行

VS Codeで `C:\Users\Tokunaka\Documents\3d-puzzle` を開き、Python拡張でリポジトリ直下の `pc_pipeline.py` を「ターミナルで Python ファイルを実行」で起動する。Python 3.10以上と Node.js 22.13以上が必要。メニューの1が盤面生成、2が最短探索・足切り、3がLv算出。Pythonは実行入口となり、各工程は既存のNode.jsコードを呼ぶ。

WindowsでTokunakaアカウントを使う場合の既定の保存先は `C:\Users\Tokunaka\Documents\3d-puzzle\pc-data`。このフォルダの `boards.sqlite` を3工程で共有し、Lv付き盤面は `pc-data/03-level/stages.ndjson` に出力する。

引き継ぎ済みの `boards.sqlite` が別の場所にある場合は、最初にメニューの4を選び、現在使っているファイルを指定する。SQLiteのバックアップ機能で進捗ごとコピーする。保存先に `boards.sqlite` があればコピーを拒否する。すでに既定の保存先にDBがあれば、メニューの1〜3でそのまま続行できる。既存の4×4をもう一度生成する必要はなく、①で次に処理するサイズを選ぶ。

## Windows PowerShell

```powershell
$pipeline = 'tools/pc-solver/ordinary-pipeline'
$data = Join-Path $HOME '3d-puzzle-data/ordinary-pipeline'

node "$pipeline/01-generate/run.mjs" --dir $data --size 4 --target 1000
node "$pipeline/02-search/run.mjs" --dir $data --slices 1000 --budget 1024 --limit 1000
node "$pipeline/03-level/run.mjs" --dir $data
```

`--target` はサイズ・seed・生成条件ごとの累計配置数。`--size all` は4〜12を対象とする。球と穴の候補を1配置から複数作るため、配置数と候補数は異なる。seed、配置ごとの候補数、積み木個数、占有率範囲を指定できる。対応するオプションは `--seed`、`--pairs`、`--minPieces`、`--maxPieces`、`--minDensity`、`--maxDensity`。条件の違う生成同士も同じDBで重複を除く。

## 既存PC蓄積の引き継ぎ

既存のPC用v2カタログがあれば、生成コマンドの代わりに次を実行する。既存DBから証明済み資産を読み取り、旧配置番号と生成条件から未確定だった候補も復元する。通常1層の物理・カタログ版を確認し、証明済みの手順は公式ルールで再生してから取り込む。

```powershell
$legacy = Join-Path $HOME '3d-puzzle-data/ordinary.sqlite'
node "$pipeline/01-generate/run.mjs" --dir $data --catalogue $legacy --size all --limit 1000
node "$pipeline/02-search/run.mjs" --dir $data --catalogue $legacy --slices 1000 --limit 1000
```

証明済み資産は全サイズを取り込み、`--size` は旧配置の復元対象を指定する。`--limit` は1回の取り込み量を制限する。証明済みの走査とサイズ別の配置復元は進捗を保存する。再実行し、`proofsScanned` と各サイズの `layouts` が0になれば読み込み時点の範囲が完了。探索時の `--catalogue` は既存の確定距離の再利用に使い、取り込み元を書き換えない。

## 探索・判定・出力

- `--budget` は1区間の展開数、`--slices` は1回の起動で処理する区間数。手数上限を設けず、次回は同じDBの探索途中から再開する。`--memoryNodes` を超える探索は既存のディスク探索で継続する。
- 最短が列数×2−1以上、全最短解での最少使用積み木数が全積み木の半数以上なら `passed`。7×7以上はこの条件を比較用に適用する。結果は `below-moves`、`below-usage`、`passed`、`audit-pending` に分かれる。探索途中の `queued` と証明済みの `unsolvable` も区別する。
- 算出に必要な全最短解の監査が上限で止まれば `audit-pending`。状態数・比較用マスク数の上限 `--auditCap` を前回より増やして再監査する。監査自体は対象盤面の初期位置から行う。`--slices 0` は監査だけ、`--limit 0` は探索だけを実行する。
- 確定した最短操作列を表示するには `02-search/run.mjs --dir DIR --show BOARD_ID` を使う。`BOARD_ID` は出力NDJSONの `id`。
- 表示Lvは `ceil(最短手数 + 最少方向の移動回数 + 0.5 × 球が移動する手数 − 7)`。2つの最小値は全最短解で別々に求める。Lv出力は開発用で、手数・指標も含む。アプリへ載せる際は表示Lvと盤面を取り出す。

工程をまとめた処理を確認するには `node tools/pc-solver/ordinary-pipeline/test.mjs` を実行する。

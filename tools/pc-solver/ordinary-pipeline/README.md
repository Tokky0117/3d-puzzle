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

## ローカルHTMLアプリで選定・公開

VS CodeのPowerShellターミナルで、リポジトリ直下から `py pc_dashboard.py` を実行する。既存の `pc-data/boards.sqlite` を読み、ブラウザーをローカルの127.0.0.1に開く。既定の保存先とは違う場合は `--data-dir` で指定できる。Python・Node.jsに加え、GitとGitHubへの書き込み権限が必要。

- **PCの蓄積状況**でサイズ別の盤面数、探索・監査の進捗、合格盤面のLv分布を確認できる。
- **Lvを指定して抽選**では、指定したLvと個数、必要ならサイズを指定する。合格・証明済みの未公開盤面から重複なしで抽選し、盤面を表示する。件数不足のときは指定した件数を変更する。
- **確認した盤面を公開**を押すと、抽選結果を既存の公開ステージ一覧に追加し、`prototype` へpushする。開発ブランチの作業ファイルやDBは触らない。Gitの作業ツリーは一時ディレクトリに作成する。別の公開が先に進んだ場合は再抽選する。
- **アプリで公開中の通常ステージ**はGitHub Pagesが配信している採用ステージの一覧。push後にPagesの配信が更新されたら「状況を更新」で確認できる。各行から該当ステージを直接開ける。

## VS CodeからPythonで実行

VS Codeで `C:\Users\Tokunaka\Documents\3d-puzzle` を開き、PowerShellターミナルで `py pc_pipeline.py` を実行する。Python 3.10以上と Node.js 22.13以上が必要。Pythonは実行入口となり、各工程は既存のNode.jsコードを呼ぶ。

WindowsでTokunakaアカウントを使う場合の既定の保存先は `C:\Users\Tokunaka\Documents\3d-puzzle\pc-data`。このフォルダの `boards.sqlite` を3工程で共有し、Lv付き盤面は `pc-data/03-level/stages.ndjson` に出力する。

引き継ぎ済みの `boards.sqlite` が別の場所にある場合は、最初にメニューの4を選び、現在使っているファイルを指定する。SQLiteのバックアップ機能で進捗ごとコピーする。保存先に `boards.sqlite` があればコピーを拒否する。すでに既定の保存先にDBがあれば、メニューの1〜3でそのまま続行できる。既存の4×4をもう一度生成する必要はなく、①で次に処理するサイズを選ぶ。


## 進捗ログ

メニュー1〜7は、工程名・処理件数・経過時間を標準エラーに表示する。②は探索25区間ごとと探索終了時に累計展開数、監査は対象数と10盤面ごとの完了数を表示する。監査の後も、監査結果・探索ジョブ・探索状態数の集計と、DB終了処理をそれぞれ表示する。

長く進捗が見えない処理でも30秒ごとに処理中の工程と経過時間を表示する。Node.jsでは独立したワーカーが生存ログを出すため、同期SQLite処理中も表示される。④のDBコピーではバックアップ済みページ数を表示する。失敗時は工程名と処理箇所を表示し、成功時は全体の処理時間を表示する。最終結果のJSONは標準出力に分け、これまでどおり他の処理から読める。

## 蓄積状況と採用ファイル

- **5 蓄積状況・進捗確認**。端末には全体の要点と保存先だけを表示する。全体・4×4〜12×12の詳細集計は `pc-data/status/status.json` にUTF-8で保存し、実行のたびに最新版へ更新する。盤面数は同じIDを一度だけ数え、取り込み済みの証明と探索ジョブが重なれば証明を優先する。探索待ちは未開始、探索途中は探索区間を処理済みの未証明。最短証明済みは監査待ち・監査未完了・手数不足・積み木使用率不足・合格の小計で、盤面数とは別に足さない。新規・旧復元の配置数は処理済み配置番号の件数で、充填失敗を含む。合格率は **合格 ÷（合格＋手数不足＋積み木使用率不足）**。分母0は `null`。最短手数分布は証明済み盤面、Lv分布は合格盤面。容量はDB本体とWALを表示する。
- **6 ChatGPT選定用出力**。合格かつ最短証明済みの盤面を `04-selection/candidates.ndjson`、集計と出力条件を `04-selection/summary.json` に保存する。候補は盤面ID順で、盤面データ（積み木の形状・配置、球、穴）、Lv、最短操作列、最少使用積み木数・使用率、Lv指標、占有率、代表最短解の回転数を含む。`geometryFamily` は盤面サイズと積み木初期配置の比較キー。回転・鏡映で一致する積み木配置は同じキーになり、球と穴は比較キーから外している。
- 出力既定は1,000件か8 MiBの早い方。サイズ・Lv範囲・件数で絞れ、`hasMore` が真なら同じ条件で `nextAfter` を指定して次ページを出力できる。再出力すると同名の派生ファイルを更新するため、前のページを使う場合はその前にコピーする。ファイルのSHA-256を概要に記録する。
- **7 採用ステージのアプリ用出力**。採用順に並べたIDを `04-selection/selected.json` に `{"ids":["盤面ID1","盤面ID2"]}` の形で保存して実行する。重複・存在しない盤面・未証明・足切り未合格があれば出力を止める。同じDBとID一覧なら同じ出力を再現できる。
- 採用結果は `05-app/stages.json` と `05-app/ordinary-selected-stages.mjs`。既存の自然ステージと同じレコード形状とし、モジュールは `ordinarySelectedStages` を公開する。最短操作列と計算内訳は選定用データにのみ入れる。ファイルを生成した時点でアプリのステージ一覧や公開版は更新されない。

メニュー5〜7は `boards.sqlite` を読み取り専用で開く。マスターDBの再初期化や移行は不要。コマンドから直接実行する場合も `py` を使う。

```powershell
py pc_pipeline.py status
py pc_pipeline.py selection --size 6 --min-lv 8 --max-lv 20 --limit 500
py pc_pipeline.py selection --size 6 --min-lv 8 --max-lv 20 --limit 500 --after <nextAfterの値>
py pc_pipeline.py app
```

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

①盤面生成、②最短探索・足切りとも、メニューで4〜12のサイズを選べる。未入力または `all` は全サイズ。②でサイズを選んだ場合、そのサイズだけ探索・手数の一括判定・個別監査を進める。最後に出る集計はDB全体。既存の `boards.sqlite` と探索途中の状態を引き継げる。

```powershell
py pc_pipeline.py generate --size 6 --target 1000
py pc_pipeline.py search --size 6 --slices 1000 --limit 1000
```


- `--budget` は1区間の展開数、`--slices` は1回の起動で処理する区間数。手数上限を設けず、次回は同じDBの探索途中から再開する。`--memoryNodes` を超える探索は既存のディスク探索で継続する。
- 最短が列数×2−1以上、全最短解での最少使用積み木数が全積み木の半数以上なら `passed`。7×7以上はこの条件を比較用に適用する。結果は `below-moves`、`below-usage`、`passed`、`audit-pending` に分かれる。探索途中の `queued` と証明済みの `unsolvable` も区別する。
- 最短が確定済みで最低手数に届かない盤面は、サイズごとに一括して手数不足と記録する。積み木使用率・Lv指標の監査枠（`--limit`）は、最低手数を満たす盤面に使う。5×5・6×6を優先する。一括判定件数は `audit.belowMovesBatched`、個別監査件数は `audit.audited` に出る。`--limit 0` ではどちらの判定も行わない。
- 算出に必要な全最短解の監査が上限で止まれば `audit-pending`。状態数・比較用マスク数の上限 `--auditCap` を前回より増やして再監査する。監査自体は対象盤面の初期位置から行う。`--slices 0` は監査だけ、`--limit 0` は探索だけを実行する。
- 確定した最短操作列を表示するには `02-search/run.mjs --dir DIR --show BOARD_ID` を使う。`BOARD_ID` は出力NDJSONの `id`。
- 表示Lvは `ceil(最短手数 + 最少方向の移動回数 + 0.5 × 球が移動する手数 − 7)`。2つの最小値は全最短解で別々に求める。Lv出力は開発用で、手数・指標も含む。アプリへ載せる際は表示Lvと盤面を取り出す。

工程をまとめた処理を確認するには `node tools/pc-solver/ordinary-pipeline/test.mjs` を実行する。

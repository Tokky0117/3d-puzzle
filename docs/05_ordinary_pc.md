# 通常1層のPC生成手順

## 3工程のPC実行コード

通常1層は、[盤面生成・最短探索・Lv算出の実行手順](../tools/pc-solver/ordinary-pipeline/README.md)を使用できる。既存カタログの取り込みと探索再開に対応する。このページの Windows PowerShell 以降は、従来のカタログ生成および比較実験の手順。

## 大量生成の比較方針

現行コマンドは盤面を蓄積する入口として使用できる。採用条件と表示Lvは [要件定義15節](01_requirements.md#15-通常1層のステージ表示lvとpc大量生成2026-12-19) に定めた。新しい3工程では採用判定とLv算出を行える。サイズ別の生成条件と長時間の収量比較はこれから行う。

1. **生成条件をサイズ別に比較する。** 4×4〜6×6では、積み木個数・占有マス数の複数条件を残し、通路や受け止め位置に関われる積み木が多い球・穴候補を優先する方式を、現行の順序と複数seed・同一総実行時間で比較する。単一seedで通過の多かった4個／10マス、7個／19マス、8個／27マスは、それぞれ4×4・5×5・6×6の比較の起点とする。
2. **大盤面は証明を再開できる探索に配分する。** 現行の7×7以上の初回12手上限では、最低手数の比較基準である13〜23手以上を証明済み資産として回収できない。この上限は初回スクリーニングとして扱い、候補を保存して区間ごとに継続する。既存の独立した実験用DBで、現行並列方式と保存・再開できる方式を同一時間で比較し、7〜12の各サイズに計算枠を確保する。候補数だけを増やす運用や一律の状態上限引き上げを比較基準にしない。
3. **証明の作業を再利用する。** 短い合法解で手数の足切り未達を判定できる場合は採用用の追加探索を省く。最短手数を証明できた通過見込み候補は、最短経路の状態・遷移を再利用し、使用積み木数、盤面基準での4方向の移動回数、球移動手数の各最小値を調べる方式を比較する。最少使用個数には積み木の同一性、方向には盤面の初期向きが必要。ある指標だけ未判定の場合は確定済み指標を保持して続行する。既存DBと証明は再利用する。
4. **出題できる盤面数で評価する。** サイズ・表示Lv帯ごとに毎時の重複なし採用候補数（足切り・Lv確定済み）、候補からの通過率、未判定数、盤面の多様性、メモリとDBの増加量を比較する。低いLvも含めて揃える。必要なLv帯と候補数の目標は、初回比較で実際の分布を見て決める。


## 前提
Node.js 22.13以上（検証は22系）、Git、ローカルSSD。GitHubの本ブランチを取得する。GameFactory・Python・npm installは不要。DBはGit管理外のローカルパスに置く。DBごとに生成プロセスは1つのみ。稼働中のDBをクラウド同期しない。別プロセスから書き込まない。

## Windows PowerShell
初回のみ（既存クローンがあれば再cloneせず、対象ブランチを取得する）。

```powershell
git clone --branch python-generator-concept-cegis-v29 https://github.com/Tokky0117/3d-puzzle.git
cd 3d-puzzle
node --version
$db = Join-Path $HOME "3d-puzzle-data/ordinary.sqlite"
node tools/pc-solver/ordinary-pc.mjs init --db $db
node tools/pc-solver/ordinary-pc.mjs generate --db $db --target 2
node tools/pc-solver/ordinary-pc.mjs check --db $db
node tools/pc-solver/ordinary-pc.mjs status --db $db
```

認証が必要な場合はGitHubへのアクセス権を持つアカウントで認証。既存データ122件の移行・再証明はinitで行う。初回生成前にinit出力のimported=122（新規DBの場合）、checkのintegrity=okを確認する。失敗した場合は量産に進まない。

## 生成・再開
generateは対象seed・サイズ・固定設定ごとに配置番号0からtarget-1までの未処理分を生成する。targetは追加数ではなく累計配置数。中断後は同じコマンドを再実行すれば未処理分を再開する。サイズを指定しなければ4〜12を順に生成する。既定seed34123、4〜6は4候補/配置・3000状態/20手、7〜12は2候補/配置・1024状態/12手。密度50〜75%、形状1〜4セル、積み木個数は規模別CIと同じ。成立数は配置数とは異なり、短手数も保存する。品質審査は別工程。

```powershell
node tools/pc-solver/ordinary-pc.mjs generate --db $db --size 4 --target 100
node tools/pc-solver/ordinary-pc.mjs generate --db $db --size 12 --target 20
node tools/pc-solver/ordinary-pc.mjs generate --db $db --target 100
node tools/pc-solver/ordinary-pc.mjs status --db $db
```

初回の少量生成・再開・整合性確認が成功した後、少しずつtargetを増やす。上記100は操作例で長時間量産の推奨数ではない。全サイズ同数の配置を作る設定であり、同数の成立資産になるとは限らない。生成条件の変更や別seedは別の進捗となる。重複盤面はDBで除外する。

未確定候補の再探索（全サイズ対象）は任意。総時間短縮は未確認で、初期蓄積を優先する場合は後回しでよい。

```powershell
node tools/pc-solver/ordinary-pc.mjs retry --db $db --retryCap 12000 --retryLimit 10
```

再探索は初期盤面から行う。同一・低いcapの再試行を避ける。上限到達を解なしとはみなさない。既定のretry上限は100件だが、大盤面を含む場合は少数から始める。

## 監視・バックアップ
statusはサイズ別の成立資産、距離レコード、未確定件数、分類数、完了配置数、DB/WAL容量をJSONで出す。生成時の各バッチ時間も記録する。必要ならPowerShellの Tee-Object でログをGit管理外に保存する。メモリとCPUの長時間計測は現時点ではOS側で確認する。プロセスの強制終了後の復旧はCIで確認したが電源断・SSD障害は未検証。

バックアップは生成停止後に整合性を確認して行う。DBを開いているプロセスがなく、WAL/SHMが残っている場合はSQLiteのチェックポイントを実行できる環境で安全に処理するか、停止状態のDBと付随ファイルをまとめてコピーする。原本に上書きしない。物理や生成・分類コードの変更で版署名が変わった場合、CLIは既存DBへの生成を拒否する。DBを削除せず旧版を保管し、移行方針を別途決める。

## 現状
4〜12の基本動作と既存122資産移行・単一プロセスの強制終了復旧・未確定再探索はCIで確認済み。PC用入口スクリプトもCI 49313584005でWindows/Ubuntu両方成功。実PCの導入・全サイズ100配置試験蓄積・再開確認は成功済み。実PCでの長時間安定性・容量増加に伴う性能・大盤面量産速度は未確認。ゲームの公開仕様やGameFactoryは変更しない。

## 並列生成への切替（CI 49410310692 成功）
既存の逐次生成をCtrl+Cで停止し、対象のNodeプロセスが残っていないことを確認する。同じDBに別のwriterを起動しない。停止後に対象ブランチで更新する。既存DBを削除・再初期化しない。

```powershell
git pull --ff-only
$db = Join-Path $HOME "3d-puzzle-data/ordinary.sqlite"
node tools/pc-solver/ordinary-pc.mjs check --db $db
node tools/pc-solver/ordinary-pc.mjs status --db $db
```

整合性が正常なら、同じ累計targetを指定して再開する。

```powershell
node tools/pc-solver/ordinary-pc.mjs generate --db $db --target 10000 --workers 3 --schedule rolling --batch 64 --measure 1
```

初期設定3並列、batch64は暫定値。各バッチのsummary.performance（経過ms・CPU時間・最大RSS KiB）とsummary.parallel（並列統計）を確認する。実PCでの速度改善・長時間安定性は未確認。過熱・メモリ圧迫時は停止し、workersを2または1に変更して同targetを再開する。強制終了から欠番を補完する試験はWindows/Ubuntuで成功済み。最短証明・既存DBの互換性は維持する設計。電源断は未検証。

## 未確定候補の優先探索（実験用）
通常のPC量産は変更しない。以下は独立した実験用DBでの比較手順。旧実験DBの再開には作成時の版を使用する。既存の ordinary.sqlite は指定しない。

```powershell
$trial = Join-Path $HOME '3d-puzzle-data/priority-trial-v1.sqlite'
node tools/pc-solver/ordinary-search-pc.mjs generate --db $trial --size 12 --seed 34131 --count 8 --heuristic support
node tools/pc-solver/ordinary-search-pc.mjs work --db $trial --heuristic support --schedule priority --memoryNodes 40000 --budget 128 --slices 64
node tools/pc-solver/ordinary-search-pc.mjs status --db $trial --heuristic support
```

同じworkで再開可能。初回は各候補を最大128展開し、以降は4区間中1回を処理回数の少ない候補に配分する。既定の --schedule round と比較するときは別の新規実験DBに同条件で生成する。自動比較は node tools/pc-solver/ordinary-priority-benchmark.mjs で一時DBを使用し、終了時に削除する。

## 12×12 高密度の実験（既存PCでの切替不要）

新規の実験DBに最短17手・14手の候補を登録して再証明する例。dense は穴を無作為選択する。route は経路から穴を選び、証拠解を登録する。生成後のworkで最短性を判定する。

```powershell
$trial = Join-Path $HOME '3d-puzzle-data/route-trial-12.sqlite'
node tools/pc-solver/ordinary-search-pc.mjs dense --db $trial --size 12 --seed 34152 --from 2 --count 1 --heuristic support
node tools/pc-solver/ordinary-search-pc.mjs route --db $trial --size 12 --seed 34152 --from 20 --count 1 --heuristic support
node tools/pc-solver/ordinary-search-pc.mjs work --db $trial --schedule priority --memoryNodes 40000 --budget 128 --slices 100 --heuristic support
```

route の --probe は経路作成の展開数（既定640）。候補なしの場合もある。未確定なら同じworkで再開。比較試験の ordinary-route-benchmark.mjs 3000 は一時DBを削除する。第2引数に未使用の出力ファイル名を指定すると集計と10手以上の確定例を保存する。資産蓄積には上記CLIを使う。

## 12×12の積み木削減試験

上記の実験DBで最短証明が済んだ盤面を対象にする。元のジョブは残し、派生候補を登録してworkで再証明する。稼働中の量産DBは使わない。

```powershell
node tools/pc-solver/ordinary-search-pc.mjs prune --db $trial --size 12 --minDepth 10 --from 1 --limit 2 --cap 5000 --extra 8 --heuristic support
node tools/pc-solver/ordinary-search-pc.mjs work --db $trial --schedule priority --memoryNodes 40000 --budget 128 --slices 100 --heuristic support
```

prune の --from は親ジョブIDの下限。次の範囲は出力の next から指定する。--cap は各削除試験で保持する状態数の目安。incomplete は未確定で、同じ親IDから上限を変えて再試行できる。--extra は単独削除の後に比較する組合せの上限。最短手数に上限は設けない。

## 12×12の必須積み木を増やす実験

実験DBの最短確定済みジョブを親として使用する。--from は親ジョブIDの下限。--limit は処理する親の最大数。追加候補を別ジョブとして登録し、workで証明する。実験DBで使っている下界を指定する。

```powershell
node tools/pc-solver/ordinary-search-pc.mjs strengthen --db $trial --size 12 --from 1 --limit 1 --minDepth 10 --cap 32000 --heuristic support
node tools/pc-solver/ordinary-search-pc.mjs work --db $trial --heuristic support --schedule priority --memoryNodes 40000 --budget 128 --slices 100
```

best は親の必須個体を維持して新しい個体を必須にした選択案。追加した他の解や未確定案もキューに残す。親自体が上限で未確定なら同じ親IDから --cap を増やして再試行できる。次の親からは next の値を使う。

## 未選抜配置の比較試験

開発用。既存生成を切り替える手順ではない。空き容量に余裕のあるローカルSSD上の未作成ディレクトリ名を使う。各方式ごとにSQLiteを残すため、空き容量と負荷に注意する。

```powershell
$bench = Join-Path $HOME '3d-puzzle-data/pipeline-12-run1'
node tools/pc-solver/ordinary-pipeline-benchmark.mjs $bench 5000 34201
node tools/pc-solver/ordinary-pipeline-check.mjs $bench
node tools/pc-solver/ordinary-pipeline-followup.mjs $bench
```

5000 は各方式・各seedの時間予算（ミリ秒）。4方式×4seed。results.json が時間内の集計、followup/results.json は時間外の独立した再試験。未確定探索は各DBで work --heuristic support により再開可能。計測後にDBを更新すると計測時との照合に使えなくなるので、検査を先に行う。

## 4×4～12×12のサイズ別測定

通常のPC量産DBとは別に、独立した短時間の初回測定を実行する。測定データを消さずに残す場合は、workspace側の出力パスを指定する。

```powershell
node tools/pc-solver/ordinary-size-survey.mjs 1200 34301 2 tools/pc-solver/joint-trials/size-survey.json
```

引数は1サイズ・1seed当たりの時間（ms）、開始seed、seed数。各サイズ別に短時間だけ実行し、未確定をstatusへ残す。これは生成能力や品質の認定ではなく、サイズ別データ蓄積の初回値。

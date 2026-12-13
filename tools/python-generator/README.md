# PC用 条件指定型ステージ生成 v0.14（高速変換実験）
Python 3.11以上の標準ライブラリのみ。Node.js、Rust、ネット接続、有料API、GameFactory本体の起動は不要。
ゲーム固有物理は natural_rules.py、汎用SQLite探索は GameFactory の版固定コピー vendor/。
既存試遊画面、公開アプリ、難易度算出、ヒント機能には変更を加えない。

## 実行（リポジトリルート）
    python tools/python-generator/generate.py tools/python-generator/example.toml --check
    python tools/python-generator/generate.py tools/python-generator/example.toml --output generation-output
Windowsで python が見つからない場合は py -3.11 を使用。
同じコマンドで中断再開。条件ファイルや実装版を変更したときは別の出力フォルダを使用する。
同じ出力先での多重起動はOSファイルロックで拒否する。再開には同じPythonメジャー・マイナー版も使用する。

## 条件
TOMLはPython標準で読める可読性のある形式。example.toml をコピーして編集する。
正方形 3～12、1～5層。充填率は通常積み木の占有セルのみ（氷・洞窟・水球・石は別計数）。
層別の率を配列で指定可。セル数は四捨五入し、指定許可形状で正確に構成する。
可動割合もセル数基準。形状: single, domino, line3, L3, square, T4, L4, line4, S4。
ギミック数は盤面全体の初期個数。洞窟1個は1～2セル。風1個は全層共通の固定風源。
実際の最短解で必須にする現象は required_events に ice-break, freeze, rise, wind, cave-exit, stone-break から指定。
min_moves は任意の最低手数条件（初期値1）。品質評価は出力後に本プロジェクトで行う。

## 証明と出力
候補の充填率・個数を満たし、初期状態が安定している場合のみ完全BFSを実行する。
探索状態数・時間・候補数に固定上限なし。指定問数に達するまで生成する。
最短解の証明後、現象別に最短手数以内で回避解がないことを証明する。
stage-0001.json 等は既存 catalogue の stage, shortest, path, search, proofs と同形式の証明を含む。
run.json は条件、実装ハッシュ、進捗・不採用理由を記録する。
work/ 内のSQLiteは探索中に逐次保存。Ctrl+Cで中断でき、同条件で再開する。
容量不足やエラーは解なしと扱わない。終了済みDBは既定で削除、keep_search_databases=true で保持する。

## 制約
現段階は直列・ランダム配置＋完全BFS。高充填率では生成成功まで非常に長い場合があり、
組み合わせ爆発・SSD容量の限界は残る。算術的に明らかな不可能条件は拒否するが、全条件の成立可能性は事前証明しない。
4～5層は生成実験で、正式試遊上限3層は変更しない。ステージが面白いかは別途評価する。
既存JS/Rustとの照合をCIで行う。ユーザーPCの性能・実機動作は別途検証が必要。

## 生成後のゲーム側評価（任意）
既存のNode.js開発ツールで操作列を再生して暫定難易度を算出する。
    node tools/pc-solver/evaluate-generated.mjs generation-output/stage-0001.json
これは生成実行には不要。既定では操作列の再生のみで、最短性・必須性の独立再探索はしない。
小規模な証明の独立照合には末尾に --verify-certificate を追加できる。
この監査はJSのRAM探索を使用するため大規模な結果に対しては注意する。

## v0.2の変更
- 完全状態キーを可逆圧縮して一重保存。既訪問キャッシュは探索上限ではない。
- 重複状態はキューへの保存と状態圧縮を省略。現象回避証明では操作履歴を保存しない。
- 各探索（通常・現象別）の結果を小さなJSONに確定してから、既定でDBを削除する。途中再開では確定済み探索をやり直さない。
- 物理の占有・洞窟・穴の検索を索引化し、JSON状態コピーを軽量化。ルール・操作順は変更しない。
- **旧v0.1出力フォルダはv0.2で再開できない。** 旧実行を続ける場合は旧コードを変更せず、新版は別フォルダを指定する。比較は同一候補の一定展開数で行い、生成完了時間は別途評価する。
- 依然として単一プロセス。並列化とさらなる状態表現の改善は別課題。

## 複数コアで生成（任意）
単独探索は従来どおり generate.py。並列生成は別入口:
    py tools/python-generator/parallel.py tools/python-generator/custom.toml --output generation-8x8-parallel --workers 2
各ワーカーは異なる候補番号を担当し、合格した順に重複のないステージを集める。指定数に到達したら他の探索を停止する。
単独候補のBFSは依然として直列。並列化により最初の良い候補を得やすくするが、CPU/SSD/RAMを同時に使うため速さを保証しない。
Ctrl+Cで全子プロセスを停止し、同一条件・同一ワーカー数・同一出力先で再開。ワーカー数変更は別出力先。並列実行では採用候補の順序は完了時刻に依存する。
全問収集後は既定でワーカーの未完了探索DBも削除する。中断時は保持する。親プロセス強制終了時は子プロセスが残る場合がある。
SSD空き容量とRAMに応じ、初めは2ワーカー以下を推奨する。旧版の出力は再開できない。

## v0.3（探索範囲の改善実験）
従来の順序付きBFSを既定として残す。--search canonical-bfs は積み木順・セル順のみを同等視する完全BFS、--search astar は同じキーと許容的な回転下界を使う完全A*。どちらも正確な状態・操作履歴を保持。A*の下界は固定非氷ブロックと穴・洞窟風路を残し、可動物体を無視して風・落下・浮上・スライドを自由に許容し、任意層の回転回数を最小化する。実際の手数を過大評価しない。到達不能の推定だけでは不採用にしない。推定値が弱い盤面ではA*が遅い可能性がある。
    py tools/python-generator/parallel.py tools/python-generator/custom.toml --output generation-8x8-v03 --workers 2 --search astar
設定・モード・ワーカー数・実装が異なる場合は別出力。v0.2の探索DBは再開不可。最短解が複数あると操作列と探索件数は変わる。JS独立監査では最短手数と必須性を比較し、監査上限到達は合格にしない。

## v0.4（候補選別・公平な探索切替）
従来の直列候補順を既定として維持。--schedule fair を追加すると、各ラウンドで新候補を2件（--admit-candidates）入れ、初期配置と1手の実物理遷移を調べる。安定初期状態で1手クリアが最短下限未満なら不採用、最短1手で必須現象を回避できる場合も不採用、合法な非失敗遷移が皆無なら解なし。その他は初手での到達層・必要現象・穴との距離・分岐数等で順番を付けるだけで、スコアを理由に捨てない。
各ラウンドですべての保留候補を一度ずつ優先順位順に探索。約4096展開（--slice-expansions）ごとにコミット済みのDBを保留し、次の候補へ移る。1バッチの粒度で切り替えるので厳密な状態数/時間上限ではない。保留候補は次ラウンドで必ず再探索する。run.json に schedule.round/pending/queue/paused_slices を記録。通常探索と必須性証明の確定結果を再利用。
    py tools/python-generator/parallel.py tools/python-generator/custom.toml --output generation-8x8-v04 --workers 2 --search astar --schedule fair
設定、探索モード、切替設定、ワーカー数、実装は再開時に固定。旧出力は非互換。目標達成時は既定で保留DBも削除する。中断時は保存。保留候補が無制限に増えうるため、SSD使用量はむしろ増える場合がある。順位付けは経験的で、生成時間短縮は保証しない。容量監視・候補内並列は今後の課題。

## v0.5（資源監視とバイナリ盤面）
SSDの空き20GiB、利用可能物理RAM 1024MiBを既定予約量として監視する。下回ると終了コード75で一時停止し、探索DBを保持する。--min-free-gib と --min-available-mib で変更でき、0は当該監視を無効化する。予約量は実行時設定であり、再開時の変更は可能（盤面・探索設定は変更不可）。Windows/LinuxのRAM監視を実装。他OS等でRAM取得不能なら通知する。各コミット後等に約1秒間隔で確認するため急激な消費を完全には防げない。並列親も監視し、ワーカーが保留したら他ワーカーを終了する。
--search binary-bfs / binary-astar はブロック座標・属性をバイト列にした可逆キーと、実際のブロック順序を保持する可逆キューを使用する。他のJSON情報は保持し、未知属性を持つブロックは完全JSONへフォールバックする。既存JSONモードは比較基準として維持。
    py tools/python-generator/parallel.py tools/python-generator/custom.toml --output generation-8x8-v05 --workers 2 --search binary-astar --schedule fair
旧版DB非互換。容量監視は資源不足時の停止であって検索打切りや不採用ではない。保留候補を自動削除したり、OSのメモリを強制解放したりはしない。実機と大規模生成性能は別途検証する。

## v0.6（最短解・必須現象の同時証明）
--search binary-proof を追加。バイナリ盤面を使う完全BFSで、各状態に最短到達経路のうち個別現象を回避できたかのビット集合を保持する。同じ最短深さからの到達は和集合にし、より長い到達は最短解に寄与しないため無視する。最初のゴール深さの全親を処理し、全最短解で個別現象が必須かを証明する。各現象の回避探索を別々に実行しない。proofs.without の method が shared-shortest-prefix の場合、visited/expanded は共有探索全体の件数（個別回避探索件数ではない）。
    py tools/python-generator/parallel.py tools/python-generator/custom.toml --output generation-8x8-v06 --workers 2 --search binary-proof --schedule fair
旧モードは維持する。A*との合体は未実装。BFSの探索範囲が広いため、盤面によっては binary-astar より遅くなる可能性がある。DB形式・実装が変わるため既存出力には上書き・再開しない。ユーザー実機と8×8完走性能は未検証。

## v0.7（解経路誘導生成）
TOMLの [stage] に construction = "witness" を指定すると、奇数候補番号で正方向の操作を試行し、到達した最下層座標を初期向きに戻した排出口候補を作る。初期状態から合法操作を再生し、最低手数以上かつ指定現象を含むクリア経路を確認できた場合のみ採用する。元の盤面の排出口だけを変更し、それ以外の条件は維持。提案失敗は元候補へ戻し、偶数番号はランダム生成のまま。有限の提案試行は探索打切りではない。公平スケジュールでは再生済み候補を優先するが、全保留候補を探索する。指定なし／"random" は従来生成。誘導経路は最短性・必須性を保証しないため完全探索は省略しない。
    py tools/python-generator/parallel.py tools/python-generator/custom.toml --output generation-8x8-v07 --workers 2 --search binary-proof --schedule fair
旧出力は再開不可。benchmark_proof.py は小規模の個別証明と共有証明、8×8を含む誘導試行を比較する。試行成功率は正式合格率とは異なる。

## v0.8（単一候補内の並列遷移）
--search binary-proof のみ、TOMLの [storage] に transition_workers = 2 などを指定して有効化（既定1）。各バッチの同じ深さの状態を子プロセスで物理計算し、親だけが入力順でDB更新する。同じ深さの全親の確定後に次の深さへ進む。ワーカー異常時は未確定トランザクションを破棄。旧DBは非互換。
    py tools/python-generator/generate.py tools/python-generator/custom.toml --output generation-8x8-v08 --search binary-proof --schedule fair
parallel.py の候補並列と併用すると候補ワーカー数×遷移ワーカー数の子計算プロセスが起動し得る。最初は generate.py の単一候補内2プロセスから比較する。子プロセスのRAMと転送コストが増え、資源監視はコミット間隔で行うためピーク消費を保証しない。直列より遅い場合もある。benchmark_parallel.py は同一盤面・同一探索量の比較専用で、固定展開数は本番の探索制限ではない。

## v0.9（A*による全最短解の同時証明）
--search binary-astar-proof を追加。許容的下界を使い、同じ最短距離の回避可能現象集合を統合し、増加した場合は再展開する。より短い到達では旧集合を置換。最初のゴールで終了せず、残りの f=g+h が最短手数を超えるまで探索を続ける。既存の個別A*と同時証明BFSは比較基準として保持する。visited は異なる状態キー数、expanded は再展開とゴールの処理を含む回数、reopened は展開済みノードを再投入した回数。
    py tools/python-generator/parallel.py tools/python-generator/custom.toml --output generation-8x8-v09 --workers 2 --search binary-astar-proof --schedule fair
このモードでは [storage] transition_workers = 1（既定）を使用する。候補内プロセス並列は binary-proof のみ。別worktree・別出力フォルダで実行し、旧DBは再開しない。大規模盤面の完走時間や実機性能は保証しない。

## v0.10（多層解経路誘導）
TOMLの [stage] に construction = "witness-chain" を指定する。奇数候補に対し、複数の優先順位で合法操作を試し、途中層の穴も変更して全操作列を再生する。実際により深い層へ進める中間案を選択し、最後に条件を満たすクリア経路を再確認する。失敗すれば従来 witness、さらに元候補へ戻す。偶数候補はランダム生成のまま。初期配置の穴座標以外は変えない。
benchmark_witness_chain.py は同じ候補番号で誘導成功数と試行時間を比較する。誘導成功は正式な合格ステージ数ではない。探索本体には固定打切りを設けない。新しいworktreeと出力フォルダを使用する。

## v0.11（固定盤面テンプレート共有）
--search compact-astar-proof は候補ごとに4方向の固定盤面テンプレートを作り、穴・洞窟・通常固定ブロック・風源の重複保存を削減する。氷・可動ブロックと物体情報は動的に保持。実際のブロック順序とセル順序を復元し、テンプレートにない属性・配置は従来の可逆形式へ退避する。固定テンプレートは同じ初期盤面から再構成するため、別候補のキーとは比較できない。探索の意味は binary-astar-proof と同じ。
    py tools/python-generator/parallel.py tools/python-generator/custom.toml --output generation-8x8-v11 --workers 2 --search compact-astar-proof --schedule fair
[storage] transition_workers は1（既定）。旧版とDB非互換のため別worktree・別出力フォルダを使用する。benchmark_root_codec.py は同じ探索順・状態数のDB容量と処理時間を比較する。テンプレート照合コストがあるため高速化は保証しない。

## v0.12（操作可能層を反映した下界）
--search compact-access-astar-proof は従来の compact-astar-proof の緩和回転下界に、宝玉の現在層より下の回転禁止、固定非氷ブロックへの落下禁止、初期水球が存在しない場合の浮上禁止を反映する。実物理は変更しない。緩和グラフでの到達不能だけでは不採用にしない。
    py tools/python-generator/parallel.py tools/python-generator/custom.toml --output generation-8x8-v12 --workers 2 --search compact-access-astar-proof --schedule fair
[storage] transition_workers は1（既定）。別worktree・別出力フォルダを使用する。benchmark_access_bound.py は4×4完走と8×8・12×12の部分探索を比較する。大規模完走性能は別途検証。

## v0.13（実解経路による上界）
--search bounded-access-astar-proof は compact-access-astar-proof と同じ下界・圧縮方式に、誘導済みの実解経路による安全な上界を追加する。GameFactory v0.9 が実際の合法遷移を再生して上界を検証する。f=g+h が解長を超える状態のみ省略し、等しい状態は全最短解証明のため残す。解経路のない候補は上界なしで探索する。
TOML [stage] の construction = "witness-chain" と併用できる。誘導結果を prepared.json に保存し、公平スケジュールでの再計算を省く。旧版とのDB互換性はない。
    py tools/python-generator/parallel.py tools/python-generator/custom.toml --output generation-8x8-v13 --workers 2 --search bounded-access-astar-proof --schedule fair
[storage] transition_workers は1（既定）。benchmark_upper_witness.py は同一候補で上界の有無を比較する。実解の上界が長い場合は削減効果が小さいことがある。再生検証にも処理時間が必要で、大規模完走時間は保証しない。

## v0.14（高速な固定テンプレート変換）
--search fast-bounded-astar-proof は v0.13 の実解上界・操作制限付き下界・固定情報共有を維持し、固定情報照合とブロックの変換処理を軽量化する。通常の形状では旧形式と同じキー・保存バイト列を出力する。未対応属性は旧変換を使用する。
    py tools/python-generator/parallel.py tools/python-generator/custom.toml --output generation-8x8-v14 --workers 2 --search fast-bounded-astar-proof --schedule fair
別worktree・別出力を使う。TOML [stage] construction = "witness-chain" と併用可。[storage] transition_workers は1（既定）。benchmark_fast_codec.py は同一候補・同一探索状態数で実測する。容量の追加削減ではなく、変換コストの削減が目的。速度改善は実測で判断する。

## v0.15（適応型候補配分）
--schedule adaptive は保留数に応じて候補追加の間隔を調整し、各ラウンド上位約25%の候補に2倍の探索枠を割り当てる。全保留候補は各ラウンド少なくとも基本枠を得る。候補数上限ではなく、順位による不採用は行わない。
    py tools/python-generator/parallel.py tools/python-generator/custom.toml --output generation-8x8-v15 --workers 2 --search fast-bounded-astar-proof --schedule adaptive
別worktree・別出力を使用する。既存 fair と serial も選択可能。benchmark_adaptive_schedule.py は全候補が未完了の合成モデルを比較するもので、実盤面の完走時間やディスク容量の測定ではない。上位候補の優先度が実際の探索費用や合格確率と一致する保証はない。

## v0.16（同時証明A*の候補内並列）
共有証明BFSに加え、すべての共有証明A*モードで [storage] transition_workers = 2 などを指定可能。既定1。GameFactory v0.11が同一(f,g)の最大16状態の物理遷移を先行計算し、結果は正確な優先度順で採用する。置換された状態IDの先行結果は破棄。SQLiteは親プロセスのみが更新する。従来の再開・必然性証明・実解上界を維持する。
    py tools/python-generator/generate.py tools/python-generator/custom.toml --output generation-8x8-v16 --search fast-bounded-astar-proof --schedule adaptive
候補並列と併用する場合はプロセス数・RAMに注意する。benchmark_parallel_astar.py で1、2、4プロセスの実測を比較する。先行計算が無駄になる場合や転送が遅い場合もあるため、高速化を保証しない。旧DBを再開せず別worktree・別出力を使う。

## v0.17（物理演算高速化）
探索用Python物理の操作列挙と相互捕捉判定の重複処理を削減した。操作順序・物理結果・イベントラベルは従来と同じ。検索モードは変えず、fast-bounded-astar-proof 等に適用する。benchmark_physics.py はv0.16の natural_rules.py を指定して差分検証と同一探索量の速度比較を行う。
    py tools/python-generator/benchmark_physics.py --baseline <v0.16のnatural_rules.py>
新実装のため別worktree・別出力フォルダを使用する。公開ゲームの物理ルール変更ではない。大盤面の完走時間は未確認。

## v0.18（次層進行を優先した解経路誘導）
TOML [stage] に construction = "witness-targeted" を指定可能。奇数候補では宝玉の現在層の回転を必ず試し、他の合法手を抽出して、落下先の空きや現象の証拠を考慮する。選んだ複数の穴変更案を実際に再生し、次層に進む案を採用する。失敗時は witness-chain に戻る。変更対象は穴位置のみ。既存のランダム・witness・witness-chain は維持する。
benchmark_witness_targeted.py は同一候補番号で旧誘導と比較する。誘導は提案にすぎず、探索本体に手数や状態数の固定打切りを設けない。正式な採用は従来の完全証明による。別worktree・別出力フォルダを使用する。

## v0.19（上界解経路の短縮）
--search shortened-bounded-astar-proof は、誘導済み実解経路の完全一致状態によるループ除去と合法な1手の短絡を試みる。生成時の条件付き解経路は維持し、短縮経路は上界専用とする。短縮結果を候補別に保存し、完全再生・最短性・全最短解の必然性を検証する。
    py tools/python-generator/parallel.py tools/python-generator/custom.toml --output generation-8x8-v19 --workers 2 --search shortened-bounded-astar-proof --schedule adaptive
TOML [stage] construction = "witness-targeted" などと併用可能。旧版と別worktree・別出力フォルダを使う。
benchmark_scale_completion.py --output <測定用フォルダ> は疎な既知構成で三規模の完走証明を行い、通常密度8×8の解経路短縮と探索を別に測定する。--dense-seconds は比較測定のチェックポイントで、未完了は paused-benchmark として記録する。通常生成の探索時間制限ではない。

## v0.20（初期版完成後の同一盤面比較）
初期版の総当たり探索を停止・更新せず、完了するまで旧worktree・出力を維持する。初期版が完成してから、改良版の別worktreeで以下を実行する（パスは実際の保存先に置換）。
    py tools/python-generator/compare_completed.py <旧出力>/stage-0001.json --output comparison-8x8-v20
旧版の完成済みステージ報告（stage、path、shortest、search、proofs、conditions を持つJSON）が必要。旧版の解経路を上界に使用せず、同一盤面を改良版で再証明する。最短手数と必須ギミックが一致すれば match、不一致なら mismatch。比較DB・comparison.json・一致時の optimized-stage.json は新しい出力のみに保存する。旧出力と親子関係のあるフォルダは拒否する。
中断・資源不足で停止した場合は同じコマンドで再開できる。旧データの変更・実装変更は別出力が必要。--seed-witness は旧解を上界として使う別実験なので、既定比較とは別フォルダで実行する。--baseline-seconds は実測済みの同一盤面探索時間がある場合だけ指定する。旧版の時間・DB容量・RAM実測がなければ不明。観測稼働時間は比較処理開始以降の累積で、停止中の時間を含まず、強制終了時には未記録区間があり得る。RSSは単一プロセスのピーク、空きRAMはサンプル値。
一致後の独立監査:
    node tools/pc-solver/evaluate-generated.mjs comparison-8x8-v20/optimized-stage.json --verify-certificate
JSの独立監査には別の検証用予算があり、大規模では監査未完了になり得る。通常生成の完全探索には固定上限を加えない。
v0.19の疎な10×10の氷必然性の想定を修正。benchmark_scale_completion.py の通常密度測定は --dense-seconds を明示した場合だけ実施する。通常密度8×8の完走を意味しない。

## v0.21（短い実解による厳密な事前不採用判定）
shortened-bounded-astar-proof では短縮経路を一度再生し、最低手数より短い合法なクリアが存在する場合のみ too-short として探索DBを作らず次の候補へ進む。最低手数と同じ長さでは不採用にしない。経路未発見の場合も完全探索する。既存の最短性・必然性証明を維持する。
初期版8×8が完了するまでは旧探索環境を維持し、v0.21をPC側に適用しない。通常密度の新旧比較は初期版の完了後に別worktree・別出力で行う。

## v0.22（条件外の解あり候補を保存）
[storage] retain_solved_candidates = true（既定）で、短すぎる・指定現象が最短解で必須でないなどの理由で不採用になった解あり盤面を pool/candidate-*.json に保存する。並列生成の場合は workers/<番号>/pool に保存する。未証明の短い実解は feasible-only（shortest=null）、完全探索済みは shortest-verified と区別する。ギミック証明のない現象は未確認。採用数に加えず、公開を承認しない。保存容量は増加するため不要なら false を指定する。
    node tools/pc-solver/evaluate-pool.mjs <生成出力フォルダ>
採用済みと保留候補を読み取り専用で集計し、同じ stage_id をまとめる。既存JSでクリア経路を再生し、最短確認済みのみ難易度を算出する。品質は別項目として準備操作の連続数、上層操作、ギミックの同時発生、反復等を表示する。人間の面白さや因果関係は未評価で、総合点・採用閾値を設けない。初期版8×8の稼働環境は変更しない。

## v0.23（回転＋穴閉塞移動の下界）
--search gate-bounded-astar-proof は v0.21 の探索方式に、穴を塞ぐ通常可動積み木を退かすための必要移動手数を追加する。現在層以降の各層で最も安価な穴を選ぶ緩和下界と、従来の必要回転数を加算する。氷は壊せるため移動数に数えない。空き穴があればその層の移動下界は0。別の障害物や移動制約は無視するため、この値を実際の最短手数とみなさない。
    py tools/python-generator/parallel.py tools/python-generator/custom.toml --output generation-8x8-v23 --workers 2 --search gate-bounded-astar-proof --schedule adaptive
初期版8×8が完了するまではPCで実行せず、別worktreeでの開発・回帰検証のみを行う。benchmark_gate_bound.py は専用の閉塞盤面、小規模完走と8×8・12×12の部分探索の比較用。部分探索の状態数は本番探索の打切りではない。下界改善の効果は実測で判断する。

## v0.24（解法先行型の比較実験）
plan_first.py は、各層の穴を開ける積み木操作、回転、風・氷破壊を組み合わせる既存 gated-elbow-3 の攻略構造をパラメータ化した実験用の解法先行構築器。先に操作列と層到達の条件を決定して配置を逆算し、実物理で全操作を再生する。対象は5〜12マス・2〜3層。普通積み木の充填率・可動率は強制しない。まだ任意のギミック構成を設計する汎用生成器ではない。
    py tools/python-generator/benchmark_plan_first.py --output experiment-plan-first-v24 --samples 4 --proof-seconds 8
5×5・3層（最低10手）と8×8・3層（最低15手）、氷破壊・風必須で、従来密度の誘導生成、同一セル数の低密度誘導生成、先行設計を比較する。各方式とも共通の完全探索・上界短縮を使う。既存誘導は偶数候補がランダムのまま、奇数候補が解経路誘導。各4候補の小規模試験であり、密度による効果と設計による効果を切り分ける。8秒はベンチマークの1候補あたり証明チェックポイントのみ。paused-benchmark は未完了、テンポラリDBは測定後に破棄し、正式生成を打ち切る設定ではない。comparison.json に行別結果、accepted-*.json に条件を満たした完全証明結果を保存する。鏡像を除くパラメータ数は別途表示。実際の試遊で面白さを評価する必要がある。初期版8×8のPC環境には適用しない。

## v0.25（攻略構造の拡張・独立監査）
v0.24のCI（49100643584）は全33テストを両OSで通過。8×8では先行設計4/4件が最短15手・氷破壊と風必須で採用判定（合計9.353秒、平均2.338秒）、高密度・低密度誘導は採用0/4。5×5は鏡像を含む2/4件（最短13手）。8×8はJSで実解再生のみ、5×5は独立証明済み。サンプルが少なく高速化倍率は未確定。セル数を揃えてもピース数・形状が異なる点に注意。
plan_families.py は既存の証明済み構造を基準とした凍結＋風、浮上、洞窟＋風、洞窟＋風＋氷破壊の実験用レシピ。先に操作列・必要現象を定義し、端基準の配置を構築して順方向再生する。既知構造の再現と8×8・12×12への拡張案を比較する。拡張は物理的同等性を保証しない。各レシピ・サイズにつき1組、低密度誘導とは通常セル・可動セル・現象数を揃えるが、ピース構成や配置は異なる。比較には共通の既存短縮上界A*（RelaxedRotations）を使用する。サイズ拡張で元の操作列が成立するかを測るため最低手数は元構造と同一に設定し、拡張盤面の15手以上は別の meets_scale_target 指標で記録する。既存の短い操作列を単に拡大しても15手以上にはならないため、別の連結設計が必要。設計手順が失敗しても完全探索で別解を調べる。実解・最短証明・現象必然性・目標手数を区別する。生成本体へ未統合。
    py tools/python-generator/benchmark_plan_families.py --output experiment-plan-families-v25 --proof-seconds 8
独立JS BFS監査は最短手数まで・25万状態の検証予算。limit は audit-incomplete と表示し、矛盾とは区別。これは本番の打切りではない。実験候補は公開せず、既存ゲーム・物理・初期版PC環境を変更しない。

## v0.26（攻略構造の連結）
v0.25最終CI（49101401450）は両OS34テスト合格。先行設計12候補中10件が元構造の最低手数・必須現象を満たし、全10件のJS独立証明成功。凍結＋風の8×8・12×12は解なし。浮上4手、洞窟＋風は8×8で7手・12×12で11手、洞窟＋風＋氷破壊は両サイズ6手。拡張候補の15手目標は未達。低密度誘導の合格は1/12件。単一サンプルの比較で一般化は不可。v0.24の代表8×8・15手もJS独立証明済み。
plan_compound.py はゲート＋風＋氷破壊の最終層に洞窟を風の通路または副重力の通路へ逆算配置する2案と、上層のゲートから水球浮上構造へ接続する1案を提案する。風は全層共通、層間到達を再生で確認。イベントは操作単位の集合であり、同一操作内の厳密な発生順序や因果関係はまだ証明しない。洞窟位置の違いを独立した攻略構造の数とみなさない。5・8・12マス、3層、最低15手で試験する。ゲート＋浮上の設計手順は6手なので難易度目標達成ではなく接続成立性の試験。すべて既存物理・gate-bounded-astar-proof を使用し、失敗案も記録する。低密度誘導とのセル数・ギミック数を揃えた比較は各構造・サイズ1組のみ。実験用の8秒チェックポイント、JS監査25万状態上限は本番制限ではない。
    py tools/python-generator/benchmark_plan_compound.py --output experiment-plan-compound-v26 --proof-seconds 8
未検証の実験構造は正式生成器へ統合しない。初期版PC環境・既存ゲーム・公開URL・mainを変更しない。

## v0.27（洞窟通路の逆算配置・再生選別）
plan_cave_routing.py はv0.24のゲート操作列を先に定め、最終回転後の風・副重力経路に合わせて洞窟を逆算配置する。風直線、副重力直線、1マスL字、2マス曲がり通路の4案を5・8・12マス3層で試す。氷の位置は比較中固定。既存物理の再生により層間到達・クリア・必要現象を確認し、設計経路が成立した案だけを比較実験の完全証明へ進める。失敗案は design-rejected として全数記録し、解なしとみなさない。合法だが必要現象を欠く解は feasible-only として保存する。証明済み候補も最低15手・全最短解の必然性・独立JS監査・試遊品質を区別する。洞窟内の風の因果関係はイベント集合だけでは証明しない。
    py tools/python-generator/benchmark_cave_routing.py --output experiment-cave-routing-v27 --proof-seconds 8
これは実験専用の選別で、通常生成・既存候補の完全探索に打切りや選別規則を追加しない。8秒チェックポイントとJS監査25万状態予算は実験用。構造の多様性や速度改善は未確認。既存ゲーム、物理、公開URL、main、初期版PC環境を維持する。

## v0.28（内側への風経路・洞窟除去対照）
v0.26 CI（49101801557）はWindows・Linux両方成功。Linuxで連結9候補すべて最短性と指定現象の必然性を独立JSでも証明。8×8・12×12の洞窟案4件が15手、生成・証明1.56〜1.80秒。低密度対照0/9合格（未完了含む）。洞窟を足しても従来ゲートの最短手数・探索状態数が変わらないため、攻略構造の変化は未確認。
plan_interior_route.py は、盤面内側の氷付きゴールと、風を途中で曲げるL字洞窟を最終回転前に逆算配置し、既存のゲート操作列を再生する。5・8・12マス3層で2座標案ずつ。比較では洞窟のみを除いた対照盤面を生成し、他の初期条件を固定して同じ探索方式を適用する。元の設計解・得られた最短解が対照で成立するか、対照の最短手数・解なし・未完了を区別して記録する。片方の実解が成立しないことは解なしの証明ではない。最短手数差や解なしはこの対照に対する効果であり、人間の面白さ、全最短解の同一性、一般的な因果関係を保証しない。成立した設計を完全証明へ進め、最低15手と必須現象を判定する。8秒・JS25万状態は実験用予算。
    py tools/python-generator/benchmark_interior_route.py --output experiment-interior-route-v28 --proof-seconds 8
未検証の設計を正式生成や公開へ統合しない。既存ゲーム、物理、公開URL、main、初期版PC環境は維持する。

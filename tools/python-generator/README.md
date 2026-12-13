# PC用 条件指定型ステージ生成 v0.1（実験）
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

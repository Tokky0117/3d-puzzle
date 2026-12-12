# GameFactory / 3d-puzzle adapter v0.1

既存の3d-puzzleを変更せず、制作PC上で既存CLIを統括する試作。Python標準ライブラリのみ。AI API、Codex、GitHub Actionsを実行時に必要としない。

## 準備
- Python 3.9以上、Node.js（既存ESモジュールを実行できる版）、Git。
- solver/fullにはRust stable・Cargo。初回の依存取得にネット接続が必要な場合がある。
- リポジトリのルートを作業場所とする。Windowsでは `python` を `py -3` に置き換えてもよい。

## 操作
```sh
python tools/game-factory/run.py list
python tools/game-factory/run.py plan quick
python tools/game-factory/run.py check quick
python tools/game-factory/run.py run quick
python tools/game-factory/run.py run quality
python tools/game-factory/run.py run solver
```
- quick: ルール、水、投影、壁、描画、モーションの既存テスト。
- quality: 生成・品質・JS参照データの検証。
- solver: Rustテスト、既存5x5問題の10万状態上限探索。
- full: 全登録タスク（網羅テストを含む）。既存Actionsの全処理を移植したものではない。初回はquickを推奨。
- 個別実行: `python tools/game-factory/run.py run motion` 等。失敗後は該当タスクから手動で再実行する。

## 実行方針
- adapter.jsonに役割とコマンド、制限時間、プロファイルを記述。信頼できるリポジトリの設定だけを使用する。
- Core i5第8世代・メモリ未確定のため直列実行。追加プロセス並列化はしない（各ツール内部の並列性は別）。
- 実行ログとreport.jsonは .runs/ の実行別ディレクトリに保存し、Git追跡しない。
- 終了コード0をpassedと記録する。solverの「limit」「unsolvable」等のJSON結果と終了コードは別概念。解の採用判定はまだ自動化しない。
- 失敗・タイムアウト・Ctrl+Cで後続タスクを停止する。タイムアウトは直接起動したプロセスに対するもので、子孫プロセスの完全な停止は未保証。
- 探索途中の状態保存・自動再開は未実装。既存の探索コード・PWA・Actionsは変更しない。
- GitHubへの自動push、外部API呼び出し、AIによる自動修正はしない。

## 今後の共通化
汎用ランナーを独立したGameFactoryに移し、ゲームごとのadapter.jsonで接続する。現在は検証・探索の役割を接続済み。次に描画・モーション・UIコードの責務分離と実行可能な素材生成タスク、品質ゲート、成果物の受け渡しを追加する。iPhone Safari / プロコン / TVの実機試験は別途必要。

## 検証範囲
本ブランチの追加コードは既存ファイル名・CLIに合わせた初版。制作PCでの動作・実行時間・メモリ消費は未確認。既存描画・モーションテストの合格は実機での描画品質を保証しない。

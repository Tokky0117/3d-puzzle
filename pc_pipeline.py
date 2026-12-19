"""Run the three ordinary-puzzle PC stages from VS Code's Python runner."""

import argparse
from contextlib import closing
from pathlib import Path
import os
import shutil
import sqlite3
import subprocess
import sys
from threading import Event, Thread
from time import monotonic
from tempfile import NamedTemporaryFile

PROJECT = Path(__file__).resolve().parent
PIPELINE = PROJECT / "tools" / "pc-solver" / "ordinary-pipeline"
DEFAULT_DATA = Path.home() / "Documents" / "3d-puzzle" / "pc-data"
STAGE_FILES = {
    "generate": "01-generate",
    "search": "02-search",
    "level": "03-level",
}
MENU = {"1": "generate", "2": "search", "3": "level", "4": "copy-db",
        "5": "status", "6": "selection", "7": "app"}
EXTRA_FILES = {"status": "04-selection", "selection": "04-selection", "app": "05-app"}


def parse_args():
    parser = argparse.ArgumentParser(description="通常1層ステージの生成・探索・Lv算出")
    parser.add_argument("stage", nargs="?", choices=(*STAGE_FILES, *EXTRA_FILES, "copy-db"))
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA)
    parser.add_argument("--size", choices=[str(n) for n in range(4, 13)] + ["all"])
    parser.add_argument("--target", type=int)
    parser.add_argument("--slices", type=int)
    parser.add_argument("--limit", type=int)
    parser.add_argument("--audit-cap", type=int)
    parser.add_argument("--catalogue", type=Path, help="既存の ordinary.sqlite")
    parser.add_argument("--source-db", type=Path, help="引き継ぎ済みの boards.sqlite")
    parser.add_argument("--min-lv", type=int)
    parser.add_argument("--max-lv", type=int)
    parser.add_argument("--max-bytes", type=int)
    parser.add_argument("--after", help="選定用出力の次ページ開始ID")
    parser.add_argument("--selected", type=Path, help="採用順の selected.json")
    return parser.parse_args()


def absolute(path):
    return path.expanduser().resolve()


def prompt_int(label, default, minimum):
    while True:
        value = input(f"{label} [{default}] > ").strip()
        if not value:
            return default
        try:
            number = int(value)
            if number >= minimum:
                return number
        except ValueError:
            pass
        print(f"{minimum}以上の整数を入力してください。")


def prompt_path(label, default=None):
    suffix = f" [{default}]" if default is not None else ""
    raw = input(f"{label}{suffix} > ").strip().strip('"')
    if raw:
        return absolute(Path(raw))
    return default


def choose(args):
    default_db = args.data_dir / "boards.sqlite"
    if default_db.is_file():
        print(f"既存データ: {default_db}")
    else:
        print(f"既定の保存先: {args.data_dir}")
        print("4×4などの完了済みデータが別の場所にあれば、4でコピーして続行できます。")
    print("\n1 盤面生成\n2 最短探索・足切り\n3 Lv算出\n4 既存の boards.sqlite をコピー"
          "\n5 蓄積状況・進捗確認\n6 ChatGPT選定用出力\n7 採用ステージのアプリ用出力\n0 終了")
    choice = input("実行する処理 > ").strip()
    if choice == "0":
        return False
    if choice not in MENU:
        raise ValueError("0〜7を選んでください。")

    args.stage = MENU[choice]
    args.data_dir = prompt_path("データフォルダ", args.data_dir)
    if args.stage == "generate":
        while True:
            args.size = input("盤面サイズ (4〜12、全サイズは all) > ").strip()
            if args.size in {"all", *(str(n) for n in range(4, 13))}:
                break
            print("4〜12の数字か all を入力してください。")
        args.target = prompt_int("累計配置数", 100, 1)
    elif args.stage == "search":
        args.slices = prompt_int("今回の探索区間数", 100, 0)
    elif args.stage == "copy-db":
        args.source_db = prompt_path("今まで使っていた boards.sqlite のパス")
    elif args.stage == "selection":
        while True:
            args.size = input("対象サイズ (4〜12、未入力は全サイズ) > ").strip() or "all"
            if args.size == "all" or args.size in {str(n) for n in range(4, 13)}:
                break
            print("4〜12の数字か all を入力してください。")
        args.min_lv = prompt_int("最小Lv", 1, 1)
        maximum = input("最大Lv (未入力なら上限なし) > ").strip()
        if maximum:
            args.max_lv = int(maximum)
            if args.max_lv < args.min_lv:
                raise ValueError("最大Lvは最小Lv以上を指定してください。")
        args.limit = prompt_int("最大出力件数", 1000, 1)
        args.after = input("次ページの開始ID (初回は未入力) > ").strip() or None
    elif args.stage == "app":
        args.selected = prompt_path("採用IDのJSON", args.data_dir / "04-selection" / "selected.json")
    return True


def log_step(label, text, start=None):
    if start is not None:
        seconds = int(monotonic() - start)
        text += f"（経過 {seconds // 3600}時間{seconds // 60 % 60}分{seconds % 60}秒）"
    print(f"[{label}] {text}", file=sys.stderr, flush=True)


def copy_database(source_path, data_dir, report):
    if source_path is None:
        raise ValueError("コピー元の boards.sqlite を指定してください。")
    source_path = absolute(source_path)
    destination = data_dir / "boards.sqlite"
    if not source_path.is_file():
        raise FileNotFoundError(f"コピー元が見つかりません: {source_path}")
    if destination.exists():
        raise FileExistsError(f"保存先に既存のDBがあります: {destination}")

    report("DB", "コピー先を準備中")
    data_dir.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=data_dir, prefix=".boards-", suffix=".sqlite", delete=False) as temp:
        temporary = Path(temp.name)
    try:
        report("DB", "コピー元を読み取り専用で開く")
        with closing(sqlite3.connect(source_path.as_uri() + "?mode=ro", uri=True)) as source:
            tables = {
                row[0] for row in source.execute("SELECT name FROM sqlite_master WHERE type='table'")
            }
            if not {"jobs", "pipeline_audit", "pipeline_generation"} <= tables:
                raise ValueError("コピー元は3工程用の boards.sqlite を指定してください。")
            with closing(sqlite3.connect(temporary)) as target:
                report("DBコピー", "SQLiteのバックアップを開始")
                last_bucket = -1

                def progress(_status, remaining, total):
                    nonlocal last_bucket
                    if total:
                        done = total - remaining
                        bucket = 10 * done // total
                        if bucket > last_bucket:
                            report("DBコピー", f"{done} / {total} ページ完了")
                            last_bucket = bucket

                source.backup(target, pages=256, progress=progress)
                report("DB", "コピーの整合性を確認中")
                if target.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                    raise ValueError("コピーしたDBの整合性を確認できませんでした。")
        report("DB", "コピー先を確定中")
        # Publish the completed backup without replacing an existing database.
        os.link(temporary, destination)
    finally:
        temporary.unlink(missing_ok=True)
    report("DB", "終了処理完了")
    print(f"保存先: {destination}")


def run_stage(args):
    node = shutil.which("node")
    if not node:
        raise FileNotFoundError("Node.js が見つかりません。VS Codeのターミナルで node --version を確認してください。")
    data_dir = absolute(args.data_dir)
    if args.stage != "generate" and not (data_dir / "boards.sqlite").is_file():
        raise FileNotFoundError(f"boards.sqlite がありません: {data_dir}\n既存DBのフォルダを選ぶか、先に生成してください。")
    folder = STAGE_FILES.get(args.stage) or EXTRA_FILES[args.stage]
    script = PIPELINE / folder / "run.mjs"
    mode = {"status": ["status", "--save", "1"], "selection": ["export"]}.get(args.stage, [])
    command = [node, str(script), *mode, "--dir", str(data_dir)]
    selections = {
        "generate": (("size", "size"), ("target", "target"), ("catalogue", "catalogue"), ("limit", "limit")),
        "search": (("slices", "slices"), ("limit", "limit"), ("audit_cap", "auditCap"), ("catalogue", "catalogue")),
        "level": (),
        "status": (),
        "selection": (("size", "size"), ("min_lv", "minLv"), ("max_lv", "maxLv"),
                      ("limit", "limit"), ("max_bytes", "maxBytes"), ("after", "after")),
        "app": (("selected", "selected"),),
    }
    for field, option in selections[args.stage]:
        value = getattr(args, field)
        if value is not None and not (args.stage == "selection" and field == "size" and value == "all"):
            command.extend((f"--{option}", str(absolute(value) if isinstance(value, Path) else value)))
    print(f"保存先: {data_dir}", flush=True)
    # Node workers write UTF-8 directly to stderr so synchronous SQLite
    # cannot delay heartbeats. Let Python render the decoded text on Windows.
    with subprocess.Popen(
        command, cwd=PROJECT, stderr=subprocess.PIPE, encoding="utf-8", errors="replace"
    ) as process:
        for line in process.stderr:
            print(line, end="", file=sys.stderr, flush=True)
        return process.wait()


def run_copy(args):
    started = monotonic()
    stopped = Event()
    current = ("DBコピー", "入力を確認中")

    def report(label, detail):
        nonlocal current
        current = (label, detail)
        log_step(label, detail, started)

    def heartbeat():
        while not stopped.wait(30):
            label, detail = current
            log_step(label, f"{detail}・処理中", started)

    thread = Thread(target=heartbeat, daemon=True)
    thread.start()
    try:
        report("DBコピー", "開始")
        copy_database(args.source_db, absolute(args.data_dir), report)
    except (OSError, ValueError, sqlite3.Error) as error:
        label, detail = current
        log_step("エラー", f"{label}・{detail} — {error}", started)
        return 1
    finally:
        stopped.set()
        thread.join()
    log_step("完了", "DBコピーの処理時間", started)
    return 0


def main():
    args = parse_args()
    try:
        if args.stage is None and not choose(args):
            return 0
        if args.stage == "copy-db":
            return run_copy(args)
        return run_stage(args)
    except (OSError, ValueError, sqlite3.Error) as error:
        log_step("エラー", f"起動準備 — {error}")
        return 1
    except (KeyboardInterrupt, EOFError):
        return 130


if __name__ == "__main__":
    sys.exit(main())

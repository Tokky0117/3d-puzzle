"""Local, API-free task runner. Python 3.9+, standard library only."""
import argparse
import datetime
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CONFIG = HERE / "adapter.json"


def load():
    data = json.loads(CONFIG.read_text(encoding="utf-8"))
    if data["schema"] != 1:
        raise ValueError("unsupported adapter schema")
    tasks = {task["id"]: task for task in data["tasks"]}
    if len(tasks) != len(data["tasks"]):
        raise ValueError("duplicate task IDs")
    for task in tasks.values():
        argv = task["argv"]
        if (not isinstance(argv, list) or not argv
                or not all(isinstance(arg, str) and arg for arg in argv)
                or argv[0] not in {"node", "cargo"}
                or task["role"] not in data["roles"]
                or not isinstance(task["timeout"], int)
                or task["timeout"] <= 0):
            raise ValueError("invalid task: " + task["id"])
    for ids in data["profiles"].values():
        if not ids or any(task_id not in tasks for task_id in ids):
            raise ValueError("invalid profile")
    return data, tasks


def select(data, tasks, name):
    if name in data["profiles"]:
        return [tasks[i] for i in data["profiles"][name]]
    if name in tasks:
        return [tasks[name]]
    raise ValueError("unknown profile or task: " + name)


def write_report(path, report):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n",
                    encoding="utf-8")
    temp.replace(path)


def preflight(selected):
    missing = sorted({t["argv"][0] for t in selected
                      if not shutil.which(t["argv"][0])})
    if missing:
        print("Missing from PATH: " + ", ".join(missing), file=sys.stderr)
        return False
    return True


def run(selected, name):
    if not preflight(selected):
        return 2
    logs = HERE / ".runs"
    logs.mkdir(exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S-")
    folder = Path(tempfile.mkdtemp(prefix=stamp, dir=logs))
    report = {"schema": 1, "selection": name, "status": "running",
              "tasks": [{"id": t["id"], "role": t["role"],
                         "argv": t["argv"], "status": "pending"}
                        for t in selected]}
    report_path = folder / "report.json"
    write_report(report_path, report)
    print("Logs:", folder, flush=True)
    for i, (task, record) in enumerate(zip(selected, report["tasks"])):
        logfile = folder / f"{i:02d}-{task['id']}.log"
        record.update(status="running", log=logfile.name)
        write_report(report_path, report)
        print(f"[{i+1}/{len(selected)}] {task['id']}", flush=True)
        start = time.monotonic()
        code = None
        try:
            with logfile.open("wb") as output:
                result = subprocess.run(task["argv"], cwd=ROOT, shell=False,
                                        stdout=output, stderr=subprocess.STDOUT,
                                        timeout=task["timeout"])
            code = result.returncode
            status = "passed" if code == 0 else "failed"
        except subprocess.TimeoutExpired:
            status = "timeout"
        except KeyboardInterrupt:
            status = "interrupted"
        except OSError as exc:
            status = "error"
            record["error"] = str(exc)
        record.update(status=status, returncode=code,
                      seconds=round(time.monotonic()-start, 3))
        print(f"  {status} ({record['seconds']}s)", flush=True)
        if status != "passed":
            report["status"] = status
            write_report(report_path, report)
            return 130 if status == "interrupted" else 1
        write_report(report_path, report)
    report["status"] = "passed"
    write_report(report_path, report)
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["list", "plan", "check", "run"])
    parser.add_argument("selection", nargs="?", default="quick")
    args = parser.parse_args()
    try:
        data, tasks = load()
        if args.command == "list":
            for name, ids in data["profiles"].items():
                print(name + ": " + ", ".join(ids))
            for task in tasks.values():
                print(task["id"] + " [" + task["role"] + "]")
            return 0
        selected = select(data, tasks, args.selection)
        if args.command == "plan":
            for task in selected:
                print(task["id"], json.dumps(task["argv"]), f"timeout={task['timeout']}s")
            return 0
        if args.command == "check":
            if not preflight(selected):
                return 2
            for exe in sorted({t["argv"][0] for t in selected}):
                print(exe + ": " + str(shutil.which(exe)))
            return 0
        return run(selected, args.selection)
    except (ValueError, KeyError, OSError) as exc:
        print(str(exc), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())

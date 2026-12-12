"""GameFactory local task runner (Python 3.9+, standard library only)."""
import argparse
import datetime
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time

HOME = Path(__file__).resolve().parents[1]
ID = re.compile(r'^[a-zA-Z0-9][a-zA-Z0-9_-]*$')
TOOLS = {'node', 'cargo', 'python'}


def load_adapter(path):
    data = json.loads(path.read_text(encoding='utf-8'))
    if data['schema'] != 1 or not ID.fullmatch(data['game']):
        raise ValueError('Invalid adapter schema or game ID')
    tasks = {}
    for t in data['tasks']:
        key = t['id']
        argv = t['argv']
        if (not ID.fullmatch(key) or key in tasks or t['role'] not in data['roles']
                or not isinstance(argv, list) or not argv
                or not all(isinstance(x, str) and x for x in argv)
                or argv[0] not in TOOLS or type(t['timeout']) is not int
                or t['timeout'] <= 0 or not isinstance(t.get('requires'), list)
                or not all(isinstance(x, str) and x for x in t['requires'])):
            raise ValueError('Invalid task: ' + key)
        tasks[key] = t
    for key, ids in data['profiles'].items():
        if (not ID.fullmatch(key) or key in tasks or not isinstance(ids, list)
                or not ids or len(set(ids)) != len(ids) or any(i not in tasks for i in ids)):
            raise ValueError('Invalid profile: ' + key)
    return data, tasks


def select(data, tasks, name):
    if name in data['profiles']:
        return [tasks[i] for i in data['profiles'][name]]
    if name in tasks:
        return [tasks[name]]
    raise ValueError('Unknown profile/task: ' + name)


def executable(name):
    return sys.executable if name == 'python' else shutil.which(name)


def check(root, selected):
    errors = []
    if not root.is_dir():
        return ['Game directory does not exist: ' + str(root)]
    for name in sorted({t['argv'][0] for t in selected}):
        if not executable(name):
            errors.append('Missing executable: ' + name)
    for t in selected:
        for required in t['requires']:
            path = (root / required).resolve()
            if Path(required).is_absolute() or not path.is_relative_to(root):
                errors.append('Invalid required path: ' + required)
            elif not path.is_file():
                errors.append('Missing file: ' + str(path))
    return sorted(set(errors))


def write_report(path, report):
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    temp.replace(path)


def run(root, selected, name, game, log_root):
    errors = check(root, selected)
    if errors:
        print('\n'.join(errors), file=sys.stderr)
        return 2
    dest = log_root / game
    dest.mkdir(parents=True, exist_ok=True)
    stamp = datetime.datetime.now().strftime('%Y%m%d-%H%M%S-')
    folder = Path(tempfile.mkdtemp(prefix=stamp, dir=dest))
    report = {'schema': 1, 'game': game, 'game_root': str(root), 'selection': name,
              'status': 'running', 'tasks': [{'id': t['id'], 'role': t['role'],
                'argv': t['argv'], 'status': 'pending'} for t in selected]}
    report_path = folder / 'report.json'
    write_report(report_path, report)
    print('Logs:', folder, flush=True)
    for i, (task, record) in enumerate(zip(selected, report['tasks'])):
        logfile = folder / f'{i:02d}-{task["id"]}.log'
        record.update(status='running', log=logfile.name)
        write_report(report_path, report)
        print(f'[{i+1}/{len(selected)}] {task["id"]}', flush=True)
        start = time.monotonic()
        code = None
        try:
            with logfile.open('wb') as output:
                result = subprocess.run([executable(task['argv'][0]), *task['argv'][1:]],
                    cwd=root, shell=False, stdout=output, stderr=subprocess.STDOUT,
                    timeout=task['timeout'])
            code = result.returncode
            status = 'passed' if code == 0 else 'failed'
        except subprocess.TimeoutExpired:
            status = 'timeout'
        except KeyboardInterrupt:
            status = 'interrupted'
        except OSError as exc:
            status = 'error'
            record['error'] = str(exc)
        record.update(status=status, returncode=code, seconds=round(time.monotonic()-start, 3))
        print(f'  {status} ({record["seconds"]}s)', flush=True)
        if status != 'passed':
            report['status'] = status
            write_report(report_path, report)
            return 130 if status == 'interrupted' else 1
        write_report(report_path, report)
    report['status'] = 'passed'
    write_report(report_path, report)
    return 0


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('command', choices=['list', 'plan', 'check', 'run'])
    p.add_argument('selection', nargs='?', default='quick')
    p.add_argument('--game', required=True, help='Adapter ID under adapters/')
    p.add_argument('--root', type=Path, help='Game repository path (default: sibling directory)')
    p.add_argument('--log-root', type=Path, help='Override run log directory (default: .runs under GameFactory)')
    args = p.parse_args()
    try:
        if not ID.fullmatch(args.game):
            raise ValueError('Invalid game ID')
        data, tasks = load_adapter(HOME / 'adapters' / args.game / 'adapter.json')
        if data['game'] != args.game:
            raise ValueError('Adapter game ID mismatch')
        root = (args.root or (HOME.parent / args.game)).resolve()
        if args.command == 'list':
            for name, ids in data['profiles'].items():
                print(name + ': ' + ', '.join(ids))
            for task in tasks.values():
                print(task['id'] + ' [' + task['role'] + ']')
            return 0
        selected = select(data, tasks, args.selection)
        if args.command == 'plan':
            print('Game root:', root)
            for t in selected:
                print(t['id'], json.dumps(t['argv']), f'timeout={t["timeout"]}s')
            return 0
        if args.command == 'check':
            errors = check(root, selected)
            print('\n'.join(errors) if errors else 'Preflight OK: ' + str(root))
            return 2 if errors else 0
        return run(root, selected, args.selection, args.game, (args.log_root or (HOME / '.runs')).resolve())
    except (ValueError, KeyError, TypeError, AttributeError, OSError) as exc:
        print(str(exc), file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())

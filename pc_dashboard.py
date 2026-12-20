"""Local dashboard for ordinary stage inventory and GitHub Pages publishing."""
import argparse
import json
import re
import secrets
import subprocess
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen
import webbrowser

from pc_pipeline import DEFAULT_DATA

ROOT = Path(__file__).resolve().parent
DASHBOARD = ROOT / "tools/pc-solver/ordinary-pipeline/dashboard"
APP_DIR = Path("tools/layered-test")
MODULE = APP_DIR / "ordinary-selected-stages.mjs"
PUBLIC_URL = "https://tokky0117.github.io/3d-puzzle/tools/layered-test/"
REMOTE_REF = "refs/remotes/origin/prototype"
BRANCH_REF = "refs/heads/prototype"
EXPORT_PREFIX = "export const ordinarySelectedStages = "
ORIGIN_PATTERN = re.compile(r"(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)tokky0117/3d-puzzle(?:\.git)?/?", re.I)


def run(args, cwd, payload=None):
    result = subprocess.run(
        args, cwd=cwd, input=payload, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        text=True, encoding="utf-8", errors="replace", check=False
    )
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or result.stdout.strip() or "コマンドが失敗しました。")
    return result.stdout


def parse_stages(source):
    source = source.strip()
    if not source.startswith(EXPORT_PREFIX) or not source.endswith(";"):
        raise ValueError("公開ステージのファイル形式が変わりました。")
    stages = json.loads(source[len(EXPORT_PREFIX):-1])
    if not isinstance(stages, list) or any(
        not isinstance(x, dict) or not isinstance(x.get("id"), str) for x in stages
    ):
        raise ValueError("公開ステージの一覧を読み取れません。")
    return stages


def replace_once(pattern, replacement, text):
    result, count = re.subn(pattern, replacement, text)
    if count != 1:
        raise ValueError("公開版のバージョン表記が変わりました。")
    return result


def require_range(value, minimum, maximum, name):
    if type(value) is not int or not minimum <= value <= maximum:
        raise ValueError(f"{name}は{minimum}〜{maximum}の整数を指定してください。")
    return value


class StageDashboard:
    def __init__(self, repo, data):
        self.repo = repo
        self.data = data
        self.draft = None

    def git(self, *args, cwd=None):
        return run(["git", *args], cwd or self.repo).strip()

    def catalogue(self, mode, data=None):
        return json.loads(run(
            ["node", str(DASHBOARD / "catalogue.mjs"), mode, str(self.data)],
            self.repo, json.dumps(data or {}, ensure_ascii=False)
        ))

    def prototype(self):
        origin = self.git("config", "--get", "remote.origin.url")
        if not ORIGIN_PATTERN.fullmatch(origin):
            raise ValueError("origin が Tokky0117/3d-puzzle を指していません。")
        self.git("fetch", "--no-tags", "origin", f"{BRANCH_REF}:{REMOTE_REF}")
        head = self.git("rev-parse", REMOTE_REF)
        return head, parse_stages(self.git("show", f"{head}:{MODULE.as_posix()}"))

    def published(self):
        try:
            with urlopen(PUBLIC_URL + MODULE.name, timeout=12) as response:
                if not response.geturl().startswith(PUBLIC_URL):
                    raise ValueError("公開先が変更されています。")
                return {"stages": parse_stages(response.read().decode("utf-8")), "url": PUBLIC_URL}
        except (OSError, ValueError) as error:
            return {"stages": None, "url": PUBLIC_URL, "error": str(error)}

    def draw(self, request):
        self.draft = None
        level = require_range(request.get("level"), 1, 1_000_000, "Lv")
        count = require_range(request.get("count"), 1, 1000, "件数")
        size = request.get("size")
        if size is not None:
            require_range(size, 4, 12, "サイズ")
        head, existing = self.prototype()
        draw = self.catalogue("draw", {
            "level": level, "count": count, "size": size, "excluded": [v["id"] for v in existing],
        })
        if not draw["stages"]:
            raise ValueError(f"条件に合う未公開盤面は{draw['available']}問です。件数を変更してください。")
        token = secrets.token_urlsafe(24)
        self.draft = (token, head, [v["id"] for v in draw["stages"]])
        return {**draw, "token": token, "queued": len(existing)}

    def publish(self, token):
        if not self.draft or token != self.draft[0]:
            raise ValueError("公開する抽選結果を選び直してください。")
        _, expected, ids = self.draft
        head, existing = self.prototype()
        if head != expected:
            self.draft = None
            raise ValueError("公開ブランチが抽選後に更新されました。再抽選してください。")
        fresh = self.catalogue("stages", {"ids": ids})
        known = {v["id"] for v in existing}
        if any(v["id"] in known for v in fresh):
            raise ValueError("公開済みの盤面が含まれています。再抽選してください。")
        for i, stage in enumerate(fresh, start=len(existing) + 1):
            n = stage["n"]
            stage["name"] = f"通常 {n}×{n} {i}"

        # Work on a detached checkout. Git rejects a push if the remote advanced.
        with TemporaryDirectory(prefix="ordinary-publish-") as temporary:
            work = Path(temporary) / "release"
            self.git("worktree", "add", "--detach", str(work), head)
            try:
                module, index, worker = (work / APP_DIR / name for name in (MODULE.name, "index.html", "sw.js"))
                html, sw = index.read_text(encoding="utf-8"), worker.read_text(encoding="utf-8")
                if MODULE.name not in html or MODULE.name not in sw:
                    raise ValueError("公開版に採用ステージの取込設定がありません。")
                cache = re.search(r"const VERSION = 'v(\d+)';", sw)
                if not cache:
                    raise ValueError("PWAのバージョンを読み取れません。")
                previous = cache[1]
                version = int(previous) + 1
                sw = replace_once(r"const VERSION = 'v\d+';", f"const VERSION = 'v{version}';", sw)
                html = replace_once(r'data-pwa-cache="v'+previous+'"', f'data-pwa-cache="v{version}"', html)
                html = replace_once(r"試作 (\d+)(?=</h1>)", lambda m:f"試作 {int(m[1])+1}", html)
                payload = json.dumps(existing + fresh, ensure_ascii=False, separators=(",", ":"))
                module.write_text(EXPORT_PREFIX + payload + ";\n", encoding="utf-8")
                index.write_text(html, encoding="utf-8")
                worker.write_text(sw, encoding="utf-8")
                run(["node", "--check", str(module)], work)
                run(["node", "--check", str(worker)], work)
                self.git("add", "--", *(str(APP_DIR / name) for name in (MODULE.name, "index.html", "sw.js")), cwd=work)
                self.git("commit", "-m", f"Publish {len(fresh)} ordinary puzzle stages", cwd=work)
                commit = self.git("rev-parse", "HEAD", cwd=work)
                self.git("push", "origin", f"HEAD:{BRANCH_REF}", cwd=work)
            finally:
                self.git("worktree", "remove", "--force", str(work))
        self.draft = None
        return {"commit": commit, "count": len(fresh), "version": f"v{version}", "url": PUBLIC_URL}


def handler(dashboard, token):
    class Handler(BaseHTTPRequestHandler):
        def reply(self, content, content_type, status=HTTPStatus.OK):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def as_json(self, data, status=HTTPStatus.OK):
            self.reply(json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8", status)

        def do_GET(self):
            if self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}":
                return self.as_json({"error": "無効なアクセス先です。"}, HTTPStatus.FORBIDDEN)
            try:
                if self.path == "/":
                    html = (DASHBOARD / "index.html").read_text(encoding="utf-8").replace("__LOCAL_TOKEN__", token)
                    return self.reply(html.encode(), "text/html; charset=utf-8")
                if self.path == "/api/status":
                    return self.as_json(dashboard.catalogue("status"))
                if self.path == "/api/published":
                    return self.as_json(dashboard.published())
                return self.as_json({"error": "ページがありません。"}, HTTPStatus.NOT_FOUND)
            except (OSError, ValueError, RuntimeError) as error:
                self.as_json({"error": str(error)}, HTTPStatus.BAD_REQUEST)

        def do_POST(self):
            host = f"127.0.0.1:{self.server.server_port}"
            if (
                self.headers.get("Host") != host or self.headers.get("Origin") != "http://" + host
                or self.headers.get("X-Local-Token") != token
            ):
                return self.as_json({"error": "この画面から操作してください。"}, HTTPStatus.FORBIDDEN)
            try:
                size = int(self.headers.get("Content-Length", 0))
                if not 1 <= size <= 16384:
                    raise ValueError("要求のサイズが無効です。")
                value = json.loads(self.rfile.read(size))
                if not isinstance(value, dict):
                    raise ValueError("要求の形式が無効です。")
                if self.path == "/api/draw":
                    return self.as_json(dashboard.draw(value))
                if self.path == "/api/publish":
                    return self.as_json(dashboard.publish(value.get("token")))
                return self.as_json({"error": "ページがありません。"}, HTTPStatus.NOT_FOUND)
            except (OSError, ValueError, RuntimeError) as error:
                self.as_json({"error": str(error)}, HTTPStatus.BAD_REQUEST)

    return Handler


def main():
    parser = argparse.ArgumentParser(description="通常1層のステージ選定・公開")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA)
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    dashboard = StageDashboard(ROOT, args.data_dir.expanduser().resolve())
    with HTTPServer(("127.0.0.1", args.port), handler(dashboard, secrets.token_hex(24))) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(url, flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()

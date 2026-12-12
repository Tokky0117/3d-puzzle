"""Game-specific bounded validation commands, usable from GameFactory or CI."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
L = "tools/layered-test/"
P = "tools/pc-solver/"
DEV = "tools/gamefactory-dev/"
CARGO = ["cargo", "run", "--release", "--manifest-path", P + "Cargo.toml"]


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def run(argv, timeout, output=None):
    print("Run:", " ".join(map(str, argv)), flush=True)
    args = dict(cwd=ROOT, check=True, timeout=timeout)
    if output is None:
        subprocess.run(argv, **args)
    else:
        with Path(output).open("wb") as f:
            subprocess.run(argv, stdout=f, **args)


def verify_vendor():
    manifests = [
        L + "vendor/gamefactory/origin.json",
        P + "src/vendor/gamefactory/origin.json",
        P + "vendor/gamefactory/origin.json",
        DEV + "origin.json",
    ]
    total = 0
    for name in manifests:
        path = ROOT / name
        m = read(path)
        for entry in [m, *m.get("additional", [])]:
            source = (path.parent / entry["local"]).resolve()
            if not source.is_relative_to(path.parent.resolve()):
                raise ValueError("vendor path outside directory")
            b = source.read_bytes()
            actual = hashlib.sha1(b"blob " + str(len(b)).encode() + b"\0" + b).hexdigest()
            if actual != entry["gitBlobSha"]:
                raise ValueError("vendor mismatch: " + str(source))
            total += 1
            print("Pinned:", source.relative_to(ROOT), actual)
    print("Vendor verification:", total, "files")


def shell_check(tmp):
    html = (ROOT / L / "index.html").read_text(encoding="utf-8")
    sw = (ROOT / L / "sw.js").read_text(encoding="utf-8")
    code = re.search(r'<script type="module">([\s\S]*?)</script>', html)
    if not code:
        raise ValueError("PWA module script missing")
    script = tmp / "page.mjs"
    script.write_text(code.group(1), encoding="utf-8")
    run(["node", "--check", str(script)], 10)
    run(["node", "--check", L + "sw.js"], 10)
    shell = re.search(r"const SHELL = \[([^\]]+)\]", sw)
    if not shell:
        raise ValueError("PWA shell missing")
    names = set(re.findall(r"'([^']+)'", shell.group(1)))
    if not {"index.html", "engine.mjs", "manifest.webmanifest"}.issubset(names):
        raise ValueError("PWA shell incomplete")
    for name in names:
        source = (ROOT / L / name).resolve()
        if not source.is_relative_to((ROOT / L).resolve()) or not source.is_file():
            raise ValueError("invalid PWA shell entry: " + name)
        if name.endswith("-test.mjs") or "gamefactory-dev" in name:
            raise ValueError("development file in PWA shell: " + name)
    # Check static local imports in the page and each cached module.
    imports = re.compile(r'\b(?:from\s*|import\s*)["\'](\.[^"\']+)["\']')
    for name in names:
        if name != "index.html" and not name.endswith(".mjs"):
            continue
        contents = code.group(1) if name == "index.html" else (ROOT / L / name).read_text(encoding="utf-8")
        for ref in imports.findall(contents):
            target = ((ROOT / L / name).parent / ref).resolve().relative_to(ROOT / L)
            if target.as_posix() not in names:
                raise ValueError("uncached local module: " + str(target))
    print("PWA shell:", len(names), "files, syntax and static imports pass")


def quality(tmp):
    run(["node", P + "gamefactory-quality-unit-test.mjs"], 20)
    actual = tmp / "difficulty.json"
    run(["node", P + "difficulty-profile.mjs", "catalogue"], 60, actual)
    run(["node", P + "gamefactory-report-parity.mjs", "difficulty", str(actual), P + "trial-difficulty-v128.json"], 20)
    actual = tmp / "ice-gen.json"
    run([*CARGO, "--example", "ice_generate", "--", "dry", "4", "44000", "96", "30000", "4"], 300, actual)
    run(["node", P + "gamefactory-report-parity.mjs", "ice-generation", str(actual), P + "ice-generation-dry-4-v134.json"], 20)


def ice(tmp):
    fixtures, result = tmp / "ice-fixtures.json", tmp / "ice-rust.json"
    run(["node", P + "ice-fixtures.mjs"], 30, fixtures)
    run([*CARGO, "--example", "ice_parity", "--", str(fixtures)], 300, result)
    run(["node", P + "verify-ice.mjs", str(result)], 120)


def smoke(tmp):
    output = tmp / "solve.json"
    run([*CARGO, "--", "solve", P + "dense-5x5.json", "100000"], 150, output)
    result = read(output)["result"]
    if result["status"] != "solved" or len(result["path"]) != 21:
        raise ValueError("expected certified 21-move solve, got " + str(result))
    print("Solver smoke: 21 moves, visited", result["visited"])


def main():
    mode = sys.argv[1] if len(sys.argv) == 2 else ""
    if mode == "vendor":
        verify_vendor()
        return
    modes = {"shell": shell_check, "quality": quality, "ice": ice, "smoke": smoke}
    if mode not in modes:
        raise ValueError("mode must be vendor, shell, quality, ice or smoke")
    with tempfile.TemporaryDirectory(prefix="gamefactory-") as folder:
        modes[mode](Path(folder))


if __name__ == "__main__":
    main()

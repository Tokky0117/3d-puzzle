"""Portable append-only JSONL experiment records (no game dependencies).

One writer per file. Each record includes an explicit schema and provenance;
incomplete or failed experiments are not logical exclusions.
"""
import hashlib
import json
from pathlib import Path

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
                      allow_nan=False)

def fingerprint(value):
    return hashlib.sha256(canonical(value).encode("utf-8")).hexdigest()

def append_record(path, record):
    path=Path(path)
    path.parent.mkdir(parents=True,exist_ok=True)
    line=canonical(record)
    with path.open("a",encoding="utf-8",newline="\n") as out:
        out.write(line+"\n")
        out.flush()

def records(path):
    """A malformed/truncated record is an error, not a silent omission."""
    with Path(path).open(encoding="utf-8") as source:
        for line in source:
            yield json.loads(line)

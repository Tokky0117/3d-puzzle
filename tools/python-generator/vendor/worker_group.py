"""Independent subprocess group for opt-in PC search. Standard library only.

The application owns commands, checkpoint semantics, result collection, and
completion criteria. This helper never deletes search data or declares a
failed worker to be an exhausted search.
"""
import subprocess
import time

def stop_workers(processes):
    for p in processes:
        if p.poll() is None:
            try: p.terminate()
            except ProcessLookupError: pass
    for p in processes:
        try: p.wait(timeout=10)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()

def _pause(seconds):
    time.sleep(seconds)

class WorkerPaused(Exception):
    """A worker requested a recoverable resource pause."""

def run_workers(commands, *, collect, done, poll_seconds=0.5, paused_exit_codes=()):
    """Run disjoint workers until caller's criterion is met; always reap them.
    Each command must provide its own durable checkpoints. On Ctrl+C or
    worker error, preserve those checkpoints and propagate the interruption.
    """
    if poll_seconds<=0: raise ValueError("poll_seconds must be positive")
    collect()
    if done(): return
    processes=[]
    try:
        for command in commands:
            processes.append(subprocess.Popen(command))
        while True:
            collect()
            if done(): return
            codes=[p.poll() for p in processes]
            if any(x is not None and x in paused_exit_codes for x in codes):
                raise WorkerPaused('worker requested a resource pause; checkpoints retained')
            if any(x is not None and x!=0 for x in codes):
                raise ValueError("worker stopped with error; checkpoints retained")
            if all(x is not None for x in codes):
                collect()
                if not done(): raise ValueError("workers ended before completion")
                return
            _pause(poll_seconds)
    finally:
        stop_workers(processes)

"""Ordered process-based transition computation, independent of any database.

The supplied successor function must be picklable (a module-level function
on Windows). Only the caller writes checkpoints; worker failures propagate.
"""
from concurrent.futures import ProcessPoolExecutor
from functools import partial
import multiprocessing


def _materialize(successors, state):
    return list(successors(state))


class TransitionPool:
    def __init__(self, successors, workers):
        if type(workers) is not int or workers < 1:
            raise ValueError("workers must be positive")
        self.workers = workers
        self.successors = successors
        self.pool = None

    def __enter__(self):
        if self.pool is not None:
            raise RuntimeError("pool already open")
        self.pool = ProcessPoolExecutor(max_workers=self.workers,
                                        mp_context=multiprocessing.get_context("spawn"))
        return self

    def expand(self, states):
        if self.pool is None:
            raise RuntimeError("pool is not open")
        # map preserves input order, including equal-depth parent order.
        return self.pool.map(partial(_materialize,self.successors), states, chunksize=1)

    def __exit__(self, exc_type, exc, tb):
        pool, self.pool = self.pool, None
        pool.shutdown(wait=True, cancel_futures=True)

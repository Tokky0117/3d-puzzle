"""Portable host resource guard for checkpointed searches, standard library.
The guard is advisory: a transaction may consume space between samples.
No resource pause proves a search exhausted or a stage unsolvable.
"""
import shutil
import sys
import time
from pathlib import Path

RESOURCE_PAUSE_EXIT=75

class ResourcePause(Exception):
    pass

def available_memory():
    if sys.platform=="win32":
        import ctypes
        from ctypes import wintypes
        class MemoryStatus(ctypes.Structure):
            _fields_=[("dwLength",wintypes.DWORD),("dwMemoryLoad",wintypes.DWORD),
                      *[(n,ctypes.c_ulonglong) for n in ("ullTotalPhys","ullAvailPhys",
                        "ullTotalPageFile","ullAvailPageFile","ullTotalVirtual",
                        "ullAvailVirtual","ullAvailExtendedVirtual")]]
        status=MemoryStatus()
        status.dwLength=ctypes.sizeof(status)
        read=ctypes.windll.kernel32.GlobalMemoryStatusEx
        read.argtypes=[ctypes.POINTER(MemoryStatus)]
        read.restype=wintypes.BOOL
        if read(ctypes.byref(status)): return int(status.ullAvailPhys)
        return None
    if sys.platform.startswith("linux"):
        try:
            with open("/proc/meminfo",encoding="ascii") as f:
                for line in f:
                    if line.startswith("MemAvailable:"): return int(line.split()[1])*1024
        except (OSError,ValueError,IndexError): pass
    return None

class ResourceGuard:
    def __init__(self,path,*,min_free_bytes=20*1024**3,min_available_bytes=1024**3,
                 interval=1.0,notice=None):
        if any(type(v) is not int or v<0 for v in (min_free_bytes,min_available_bytes)):
            raise ValueError("resource reserves must be nonnegative integers")
        if interval<0: raise ValueError("check interval must be nonnegative")
        self.path=Path(path)
        self.min_free_bytes=min_free_bytes
        self.min_available_bytes=min_available_bytes
        self.interval=interval
        self.notice=notice
        self.last=None
        self.warned=False
    def check(self,force=False):
        now=time.monotonic()
        if not force and self.last is not None and now-self.last<self.interval: return
        self.last=now
        if self.min_free_bytes:
            free=shutil.disk_usage(self.path).free
            if free<self.min_free_bytes:
                raise ResourcePause(f"SSD free {free/1024**3:.2f} GiB below reserve {self.min_free_bytes/1024**3:.2f} GiB")
        if self.min_available_bytes:
            memory=available_memory()
            if memory is None:
                if not self.warned and self.notice:
                    self.notice("Available RAM could not be measured; RAM guard inactive.")
                self.warned=True
            elif memory<self.min_available_bytes:
                raise ResourcePause(f"available RAM {memory/1024**2:.0f} MiB below reserve {self.min_available_bytes/1024**2:.0f} MiB")

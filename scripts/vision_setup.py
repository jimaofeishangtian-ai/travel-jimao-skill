"""Optional CPU vision. Only code and verified weights cross the network."""
import ctypes
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import urllib.request

NAME = "open_clip_model.safetensors"
LEGACY = "open_clip_pytorch_model.bin"
URL = ("https://huggingface.co/laion/CLIP-ViT-B-16-laion2B-s34B-b88K/"
       "resolve/7288da5a0d6f0b51c4a2b27c624837a9236d0112/" + NAME)
DIGEST = "3f25d29d3cc74e1d25d47e0593b4dd0864ced1e9b4d8e486a247ca4502f227f1"
SIZE = 598516980


def ram_gib():
    try:
        if sys.platform == "win32":
            buf = (ctypes.c_ulonglong * 8)()
            buf[0] = ctypes.sizeof(buf)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(buf)):
                return buf[1] / 2**30, buf[2] / 2**30
        elif sys.platform == "darwin":
            return int(subprocess.check_output(["sysctl", "-n", "hw.memsize"])) / 2**30, None
        else:
            m = dict((s.split(":")[0], int(s.split()[1]) / 2**20)
                     for s in Path("/proc/meminfo").read_text().splitlines())
            return m["MemTotal"], m["MemAvailable"]
    except (OSError, ValueError, IndexError, KeyError, subprocess.SubprocessError):
        pass
    return None, None


def choose(mode, out, cache):
    if mode != "auto":
        return mode
    total, free = ram_gib()
    path = cache
    while not path.exists():
        path = path.parent
    space = min(shutil.disk_usage(d).free for d in (out, path)) / 2**30
    ok = (sys.maxsize > 2**32 and (total or 0) >= 11.5 and
          (free is None or free >= 4) and space >= 6)
    print(json.dumps(dict(ram_gib=total, available_gib=free, disk_gib=round(space, 1),
                          selected="local" if ok else "light")), flush=True)
    return "local" if ok else "light"


def verified(path):
    if not path.is_file() or path.stat().st_size != SIZE:
        return False
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest() == DIGEST


def fetch(cache):
    cache.mkdir(parents=True, exist_ok=True)
    dest = cache / NAME
    if verified(dest):
        return dest
    if dest.exists():
        raise ValueError("缓存中的权重校验失败，请检查或移开该文件")
    print("下载本地视觉权重 (599 MB)，仅首次需要。", flush=True)
    with tempfile.NamedTemporaryFile(dir=cache, suffix=".part", delete=False) as f:
        part = Path(f.name)
    try:
        with urllib.request.urlopen(URL, timeout=45) as res, part.open("wb") as out:
            if not res.geturl().startswith("https://"):
                raise ValueError("不安全的模型来源")
            for chunk in iter(lambda: res.read(1024 * 1024), b""):
                if out.tell() + len(chunk) > SIZE:
                    raise ValueError("模型大小异常")
                out.write(chunk)
                if out.tell() % (64 * 1024**2) == 0:
                    print("模型下载进度", round(out.tell() * 100 / SIZE), "%", flush=True)
        if not verified(part):
            raise ValueError("模型 SHA-256 校验失败")
        os.replace(part, dest)
    finally:
        part.unlink(missing_ok=True)
    return dest


def setup(python, directory, cache, install, can_install):
    """The caller only permits package installation into a project venv."""
    try:
        target = directory or cache
        if not any((target / name).is_file() for name in (NAME, LEGACY)):
            if not can_install:
                raise ValueError("本地缺少权重")
            target = fetch(cache).parent
        elif target == cache and (cache / NAME).exists() and not verified(cache / NAME):
            raise ValueError("本地缓存校验失败")
        if subprocess.call([str(python), "-B", "-c", "import torch,open_clip,safetensors"],
                           stderr=subprocess.DEVNULL):
            if not can_install or not install(python, "--only-binary=:all:", "torch>=2.6",
                                               "torchvision", "open-clip-torch>=2.32,<4", "safetensors"):
                raise ValueError("视觉依赖不可用")
        return target
    except (ValueError, OSError, subprocess.SubprocessError) as err:
        print("本地视觉未就绪，改用轻量模式。", type(err).__name__,
              str(err)[:120] if isinstance(err, ValueError) else "", flush=True)
        return None

#!/usr/bin/env python3
"""
travel-jimao-skill · 跨平台本地运行环境自检工具
检查 Python 核心库、HEIC 支持、FFmpeg 与可选本地视觉引擎，输出结构化 JSON。
"""
import importlib.util
import json
import os
import platform
import shutil
import sys


def has_module(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def main():
    from pathlib import Path
    root=Path(__file__).resolve().parents[1]
    roots=[root/"models",Path.home()/".cache"/"travel-museum"/"models"]
    if os.environ.get("TRAVEL_MUSEUM_MODELS"): roots.insert(0,Path(os.environ["TRAVEL_MUSEUM_MODELS"]))
    caps = {
        "local_weights": any((p/"open_clip_pytorch_model.bin").is_file() for p in roots),
        "pillow": has_module("PIL"),
        "qrcode": has_module("qrcode"),
        "numpy": has_module("numpy"),
        "pillow_heif": has_module("pillow_heif"),
        "open_clip": has_module("open_clip"),
        "torch": has_module("torch"),
        "cv2": has_module("cv2"),
        "onnxruntime": has_module("onnxruntime"),
        "rapidocr": has_module("rapidocr_onnxruntime"),
        "ffmpeg": shutil.which("ffmpeg") is not None,
        "ffprobe": shutil.which("ffprobe") is not None,
    }

    if not all(caps[k] for k in ("pillow", "numpy", "qrcode")):
        tier = "missing_core"
        install_hint = "python -m pip install -r requirements.txt"
    elif caps["open_clip"] and caps["torch"] and caps["local_weights"]:
        tier = "full_ai_curator"
        install_hint = "已具备完整本地 AI 视觉分类引擎（OpenCLIP），将尝试使用本地视觉分类。"
    else:
        tier = "fast_light_mode"
        install_hint = (
            "核心依赖已就绪，可直接运行快速本地策展（EXIF + 去重 + 清晰度评分 + 文件夹线索 + 馆内选片）。"
            "如需离线 AI 语义自动分厅，可按需安装：pip install open-clip-torch torch，并提供 ViT-B-16 本地权重"
        )

    out = {
        "skill": "travel-jimao-skill",
        "os": platform.system(),
        "os_release": platform.release(),
        "python": platform.python_version(),
        "cpu_count": os.cpu_count() or 1,
        "capabilities": caps,
        "tier": tier,
        "install_hint": install_hint,
        "ready_to_run": bool(caps["pillow"] and caps["numpy"] and caps["qrcode"]),
    }
    print(json.dumps(out, ensure_ascii=False, indent=2))
    sys.exit(0 if out["ready_to_run"] else 2)


if __name__ == "__main__":
    main()

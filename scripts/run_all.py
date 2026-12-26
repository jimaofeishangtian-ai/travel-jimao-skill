#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
travel-jimao-skill · 一键端到端构建入口
一条命令完成：环境检查 → 100% 只读扫描去重与六大展厅归类 → 生成可在馆内选片的 3D 旅行博物馆。
"""
import argparse
import json
import os
import subprocess
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))


def run_step(cmd, title):
    print(f"\n>>> [{title}]", flush=True)
    proc = subprocess.run(cmd, cwd=SCRIPT_DIR)
    if proc.returncode != 0:
        raise SystemExit(f"Step failed ({title}) with exit code {proc.returncode}")


def main():
    ap = argparse.ArgumentParser(description="travel-jimao-skill 一键生成 3D 旅行数字博物馆")
    ap.add_argument("--source", required=True, help="用户的旅行照片/视频文件夹（严格只读，不改动原文件）")
    ap.add_argument("--out", required=True, help="输出工作与成品根目录（将生成 work/ 与 museum/）")
    ap.add_argument("--holder", default="旅行者", help="旅行护照持有人昵称（默认：旅行者）")
    ap.add_argument("--models-dir", default="", help="可选本地视觉模型目录（缺省自动降级为轻量模式，零报错）")
    ap.add_argument("--max-photos", type=int, default=140, help="3D 博物馆主展品上限（默认 140）")
    ap.add_argument("--skip-videos", action="store_true", help="跳过视频切片")
    ap.add_argument("--serve", action="store_true", help="构建完成后自动启动本地策展联调服务")
    ap.add_argument("--port", type=int, default=8765, help="本地联调端口（默认 8765）")
    args = ap.parse_args()

    src_abs = os.path.abspath(args.source)
    out_abs = os.path.abspath(args.out)
    from pathlib import Path
    src, dest = Path(src_abs).resolve(), Path(out_abs).resolve()
    if not src.is_dir() or src in (dest,*dest.parents) or dest in src.parents:
        raise SystemExit("请指定有效的照片目录，与独立的同级输出目录")
    if (dest/"museum"/"data.js").exists() or (dest/"work"/"collection_index.csv").exists():
        raise SystemExit("输出目录已有建馆记录。修改选片请使用原展馆，重新扫描请另选输出目录。")
    work_dir = os.path.join(out_abs, "work")
    museum_dir = os.path.join(out_abs, "museum")
    os.makedirs(work_dir, exist_ok=True)
    os.makedirs(museum_dir, exist_ok=True)

    py = sys.executable

    run_step([py, "-B", os.path.join(SCRIPT_DIR, "doctor.py")], "1/3 环境自检")

    idx_cmd = [py, "-B", os.path.join(SCRIPT_DIR, "curator_index.py"), "--source", src_abs, "--work-dir", work_dir]
    if args.skip_videos:
        idx_cmd.append("--skip-videos")
    if args.models_dir:
        idx_cmd.extend(["--models-dir", os.path.abspath(args.models_dir)])
    run_step(idx_cmd, "2/3 只读扫描去重与六大展厅归类")

    import shutil
    shutil.copyfile(os.path.join(work_dir,"collection_index.csv"),os.path.join(work_dir,"collection_final.csv"))
    bm_cmd = [
        py, "-B", os.path.join(SCRIPT_DIR, "build_museum.py"),
        "--work-dir", work_dir,
        "--museum-dir", museum_dir,
        "--source-dir", src_abs,
        "--holder", args.holder,
        "--max-photos", str(args.max_photos),
    ]
    if args.skip_videos:
        bm_cmd.append("--skip-videos")
    run_step(bm_cmd, "3/3 生成旅行博物馆")

    metadata = os.path.join(work_dir,'source.json')
    with open(metadata,'w',encoding='utf8') as f:
        json.dump({'source':str(src)},f,ensure_ascii=False)
    summary = {
        "ok": True,
        "skill": "travel-jimao-skill",

        "museum_index": os.path.join(museum_dir, "index.html"),
        "source_dir_untouched": True,
    }
    print("\n=== travel-jimao-skill 构建完成 ===")
    print(json.dumps(summary, ensure_ascii=False, indent=2))

    if args.serve:
        run_step(
            [
                py, "-B", os.path.join(SCRIPT_DIR, "curator_studio.py"),
                "--work-dir", work_dir,
                "--museum-dir", museum_dir,
                "--source-dir", src_abs,
                "--holder", args.holder,
                "--port", str(args.port),
            ],
            "启动本地实时策展联调服务",
        )


if __name__ == "__main__":
    main()

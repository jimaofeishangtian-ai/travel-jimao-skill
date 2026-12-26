# -*- coding: utf-8 -*-
"""
travel-museum 本地长视频高光切片器（离线 FFmpeg + OpenCV，严格只读原视频）
面向真实用户手机里动辄数小时的原始旅行视频：
- 自动按步长采样视频关键帧，综合评估「画面锐度 + 色彩鲜活度 + 帧间防抖稳定度」，
- 避开剧烈晃动与黑场，为每段视频精准定位最稳最美的 3.5 秒黄金片段，
- 离线裁切为静音轻量 H.264 MP4 高光切片 + 高清海报帧，直接喂给 3D 旅行博物馆与微电影导演剧本。
"""
import os, sys, json, math, argparse, subprocess
import numpy as np

try:
    import cv2
except Exception:
    cv2 = None


def probe_video(path):
    out = subprocess.check_output(
        ["ffprobe", "-v", "error", "-select_streams", "v:0",
         "-show_entries", "stream=width,height:format=duration",
         "-of", "json", path],
        timeout=20,
    )
    info = json.loads(out.decode("utf-8", errors="ignore"))
    st = (info.get("streams") or [{}])[0]
    fmt = info.get("format") or {}
    return int(st.get("width") or 0), int(st.get("height") or 0), float(fmt.get("duration") or 0.0)


def score_frame(bgr):
    h, w = bgr.shape[:2]
    scale = min(1.0, 320.0 / max(1, max(h, w)))
    small = cv2.resize(bgr, (max(32, int(w * scale)), max(32, int(h * scale))))
    gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
    hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
    sharp = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    luma = float(gray.mean())
    sat = float(hsv[:, :, 1].mean())
    # 排除过暗/过曝废帧，综合清晰度与色彩饱满度
    exp_bonus = 1.0 if (42 <= luma <= 210) else (0.55 if 22 <= luma <= 232 else 0.15)
    score = (min(1.0, math.log1p(sharp) / math.log1p(350.0)) * 0.60 + min(1.0, sat / 135.0) * 0.40) * exp_bonus
    return score, gray


def pick_best_window(path, dur, clip_sec=3.5):
    """在长视频中定位画面最稳、最清晰、色彩最好的 clip_sec 秒窗口起点"""
    if dur <= clip_sec + 0.5 or cv2 is None:
        return 0.0, 0.8
    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        return max(0.0, dur * 0.2), 0.5

    # 根据视频总长自适应采样密度（10 分钟内每 2s 采样，数小时长视频最多采 90 个均匀点，秒级完成）
    max_end = max(0.0, dur - clip_sec)
    n_samples = min(90, max(6, int(max_end / 2.0) + 1))
    times = np.linspace(0.0, max_end, n_samples)

    best_t, best_s = 0.0, -1.0
    for t in times:
        cap.set(cv2.CAP_PROP_POS_MSEC, float(t) * 1000.0)
        ok1, f1 = cap.read()
        if not ok1 or f1 is None:
            continue
        s1, g1 = score_frame(f1)
        # 读取 0.8 秒后的对照帧，惩罚剧烈镜头甩动/转场
        cap.set(cv2.CAP_PROP_POS_MSEC, float(min(dur - 0.1, t + 0.8)) * 1000.0)
        ok2, f2 = cap.read()
        stab = 1.0
        if ok2 and f2 is not None:
            _, g2 = score_frame(f2)
            diff = float(np.abs(g1.astype(np.float32) - g2.astype(np.float32)).mean())
            stab = max(0.35, 1.0 - max(0.0, diff - 12.0) / 55.0)
        total = s1 * stab
        if total > best_s:
            best_s, best_t = total, float(t)
    cap.release()
    return round(best_t, 2), round(best_s, 3)


def slice_highlight(src_path, out_mp4, out_poster, start_sec, clip_sec=3.5, max_side=720):
    vf = f"scale='if(gte(iw,ih),min({max_side},iw),-2)':'if(gte(iw,ih),-2,min({max_side},ih))'"
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-ss", f"{start_sec:.2f}", "-i", src_path,
         "-t", f"{clip_sec:.2f}", "-an", "-vf", vf,
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-movflags", "+faststart",
         out_mp4],
        check=True, timeout=90,
    )
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-ss", f"{start_sec + clip_sec * 0.35:.2f}", "-i", src_path,
         "-frames:v", "1", "-vf", vf, "-q:v", "3", out_poster],
        check=True, timeout=30,
    )


def extract_highlight(src_path, out_mp4, out_poster, target_sec=3.5):
    w,h,dur=probe_video(src_path)
    if min(w,h)<=0 or dur<1: return None
    length=min(dur,target_sec)
    start,_=pick_best_window(src_path,dur,length)
    slice_highlight(src_path,out_mp4,out_poster,start,length)
    ow,oh,actual=probe_video(out_mp4)
    return {"w":ow,"h":oh,"duration":actual}

def main():
    ap = argparse.ArgumentParser(description="travel-museum 本地长视频高光切片器")
    ap.add_argument("--input", required=True, help="单个视频路径或包含视频的只读目录")
    ap.add_argument("--out-dir", required=True, help="高光切片输出目录")
    ap.add_argument("--clip-sec", type=float, default=3.5, help="每段高光切片时长（秒，默认 3.5）")
    ap.add_argument("--max-videos", type=int, default=12, help="最多提取多少段视频高光")
    args = ap.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    exts = {".mp4", ".mov", ".m4v", ".avi", ".mkv"}
    vids = []
    if os.path.isfile(args.input):
        vids = [args.input]
    else:
        for r, _, fs in os.walk(args.input):
            for fn in sorted(fs):
                if os.path.splitext(fn)[1].lower() in exts:
                    vids.append(os.path.join(r, fn))

    results = []
    for idx, vp in enumerate(vids[:args.max_videos], 1):
        try:
            w, h, dur = probe_video(vp)
            if dur < 1.0:
                continue
            st, sc = pick_best_window(vp, dur, args.clip_sec)
            vid_id = f"hl_{idx:02d}"
            out_mp4 = os.path.join(args.out_dir, f"{vid_id}.mp4")
            out_jpg = os.path.join(args.out_dir, f"{vid_id}.jpg")
            slice_highlight(vp, out_mp4, out_jpg, st, min(args.clip_sec, dur))
            results.append({
                "id": vid_id,
                "source": os.path.basename(vp),
                "orig_duration": round(dur, 1),
                "highlight_start": st,
                "highlight_duration": round(min(args.clip_sec, dur), 1),
                "quality_score": sc,
                "mp4": out_mp4,
                "poster": out_jpg,
            })
        except Exception as e:
            results.append({"source": os.path.basename(vp), "error": str(e)})

    manifest = os.path.join(args.out_dir, "highlights_manifest.json")
    with open(manifest, "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False, indent=2)
    print(json.dumps({"count": len(results), "manifest": manifest, "items": results}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

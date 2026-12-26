#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
travel-jimao-skill · 零历史依赖全自动 3D 旅行数字博物馆构建引擎
从任意用户的策展清单 (collection_final.csv) + 原始照片/视频文件夹（100% 只读）
+ 可选人工微调 (desk_decisions.json) + 可选地名/导演文案补充 (place_map.json / director_script.json)，
从零生成完整可离线双击打开的 5 幕《旅行数字博物馆》网页（含 3D 地球、照片球开场、六大展厅、3D 画廊、旅行之最、器材胶片、立体签证护照）。
"""
import argparse
import base64
import colorsys
import csv
import io
import json
import math
import os
import re
import shutil
import sys
import time
from collections import Counter, defaultdict
from typing import Dict, List, Optional, Tuple

from PIL import Image, ImageOps

try:
    import pillow_heif
    pillow_heif.register_heif_opener()
except Exception:
    pass

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_DIR = os.path.dirname(SCRIPT_DIR)
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import geo_gazetteer as geo

HALL_ORDER = ["scenery", "food", "portrait", "culture", "wildlife", "stay_keepsake"]
HALL_META = {
    "scenery":       {"key": "scenery",       "cn": "旅途风景", "short": "旅途风景", "icon": "🏞️", "accent": "#58c9b9"},
    "food":          {"key": "food",          "cn": "地道美食", "short": "地道美食", "icon": "🍜", "accent": "#f29166"},
    "portrait":      {"key": "portrait",      "cn": "旅途人像", "short": "旅途人像", "icon": "👤", "accent": "#c996f2"},
    "culture":       {"key": "culture",       "cn": "文博展演", "short": "文博展演", "icon": "🏛️", "accent": "#e5be6a"},
    "wildlife":      {"key": "wildlife",      "cn": "生灵萌物", "short": "生灵萌物", "icon": "🐾", "accent": "#7fd17b"},
    "stay_keepsake": {"key": "stay_keepsake", "cn": "旅居印记", "short": "旅居印记", "icon": "🏨", "accent": "#6cb6f5"},
}

BANDS_DEF = [
    {"key": "sea",   "label": "蔚蓝海天"},
    {"key": "green", "label": "苍翠山野"},
    {"key": "gold",  "label": "鎏金暖阳"},
    {"key": "red",   "label": "烟火暮霞"},
    {"key": "night", "label": "午夜灯火"},
]

STAMP_STYLES = [
    ("ticket",  "skyline",   "#e49c7c"),
    ("shield",  "tower",     "#e8c474"),
    ("ellipse", "ship",      "#7fd0e6"),
    ("hexagon", "stilted",   "#d6a8f0"),
    ("circle",  "snow",      "#86d4c4"),
    ("double",  "drumtower", "#f0a668"),
    ("octagon", "longtail",  "#74d4f2"),
    ("diamond", "arch",      "#f4d27c"),
]


def _rat(v) -> Optional[float]:
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    if hasattr(v, "numerator") and hasattr(v, "denominator") and v.denominator:
        return float(v.numerator) / float(v.denominator)
    if isinstance(v, tuple) and len(v) == 2 and v[1]:
        return float(v[0]) / float(v[1])
    try:
        return float(v)
    except Exception:
        return None


def _dms_to_deg(dms, ref: str) -> Optional[float]:
    if not dms or len(dms) < 3:
        return None
    d, m, s = _rat(dms[0]), _rat(dms[1]), _rat(dms[2])
    if d is None or m is None or s is None:
        return None
    val = d + m / 60.0 + s / 3600.0
    if str(ref or "").upper() in ("S", "W"):
        val = -val
    return val if -180 <= val <= 180 else None


def extract_gps_and_color(img_path: str) -> Dict:
    out = {"lat": None, "lng": None, "hex": "#4a6678", "hue": 200, "band": "sea", "luma": 110.0}
    try:
        with Image.open(img_path) as im:
            try:
                ex = im.getexif()
                if ex:
                    gps = ex.get_ifd(34853) if hasattr(ex, "get_ifd") else ex.get(34853)
                    if isinstance(gps, dict):
                        lat = _dms_to_deg(gps.get(2), gps.get(1))
                        lng = _dms_to_deg(gps.get(4), gps.get(3))
                        if lat is not None and lng is not None and not (abs(lat) < 0.01 and abs(lng) < 0.01):
                            out["lat"] = round(lat, 5)
                            out["lng"] = round(lng, 5)
            except Exception:
                pass
            rgb = ImageOps.exif_transpose(im).convert("RGB").resize((36, 36))
            px = list(rgb.get_flattened_data() if hasattr(rgb, "get_flattened_data") else rgb.getdata())
            r = sum(p[0] for p in px) / len(px)
            g = sum(p[1] for p in px) / len(px)
            b = sum(p[2] for p in px) / len(px)
            luma = 0.299 * r + 0.587 * g + 0.114 * b
            h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
            hue = int(round(h * 360)) % 360
            out["hex"] = f"#{int(r):02x}{int(g):02x}{int(b):02x}"
            out["hue"] = hue
            out["luma"] = round(luma, 1)
            if luma < 72:
                out["band"] = "night"
            elif 170 <= hue <= 265:
                out["band"] = "sea"
            elif 70 <= hue < 170:
                out["band"] = "green"
            elif 25 <= hue < 70:
                out["band"] = "gold"
            else:
                out["band"] = "red"
    except Exception:
        pass
    return out


def encode_b64_jpeg(img_path: str, max_side: int = 360, quality: int = 78, square: bool = False) -> str:
    with Image.open(img_path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        if square:
            im = ImageOps.fit(im, (max_side, max_side), Image.Resampling.LANCZOS)
        else:
            im.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=quality, optimize=True)
        return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def save_web_jpeg(img_path: str, out_path: str, max_side: int = 1600, quality: int = 86) -> Tuple[int, int]:
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with Image.open(img_path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        im.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
        im.save(out_path, format="JPEG", quality=quality, optimize=True)
        return im.size


def clean_label(rel_path: str, city_name: str, hall_key: str) -> str:
    stem = os.path.splitext(os.path.basename(rel_path))[0]
    stem = re.sub(r"^\d{4}[-_]\d{2}[-_]\d{2}[-_\s]*", "", stem)
    stem = re.sub(r"^(IMG|DSC|PXL|MVIMG|VID|mmexport|wx_camera)[-_]?\d+", "", stem, flags=re.I)
    stem = re.sub(r"[_-]+", " ", stem).strip()
    if len(stem) >= 2 and not re.fullmatch(r"[\d\s]+", stem):
        return stem[:16]
    defaults = {
        "scenery": f"{city_name}风光",
        "food": f"{city_name}风味",
        "portrait": f"{city_name}留影",
        "culture": f"{city_name}人文",
        "wildlife": f"{city_name}生灵",
        "stay_keepsake": f"{city_name}旅居",
    }
    return defaults.get(hall_key, f"{city_name}记忆")


def load_decisions(work_dir: str, dec_path: Optional[str]) -> Dict:
    p = dec_path or os.path.join(work_dir, "desk_decisions.json")
    if os.path.exists(p):
        try:
            with open(p, encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {}


def load_json_opt(path: Optional[str]) -> Dict:
    if path and os.path.exists(path):
        try:
            with open(path, encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {}


def photo_city(row, place_map, lat, lng):
    uid, rel_path = row["uid"], row.get("rel_path", "")
    # 自动定城优先级：place_map.json > EXIF GPS 离线反查 > 文件夹/文件名地名匹配 > 默认行旅站
    cinfo = None
    pm = place_map.get(uid) or place_map.get(rel_path) or place_map.get(os.path.dirname(rel_path))
    if isinstance(pm, dict) and pm.get("name") and pm.get("lat") is not None and pm.get("lng") is not None:
        iso = str(pm.get("country") or "CN").upper()
        cinfo = {
            "id": pm.get("id") or re.sub(r"[^a-z0-9]+", "_", str(pm.get("en") or uid).lower()).strip("_") or f"city_{uid}",
            "name": pm["name"],
            "en": pm.get("en") or pm["name"].upper(),
            "country": iso,
            "intl": iso != "CN",
            "lat": float(pm["lat"]),
            "lng": float(pm["lng"]),
        }
    elif isinstance(pm, str):
        cinfo = geo.match_place_from_text(pm)

    if not cinfo and lat is not None and lng is not None:
        cinfo = geo.nearest_city(lat, lng)
    if not cinfo:
        cinfo = geo.match_place_from_text(rel_path)
    return cinfo


def cover_cities(candidates, selected, pinned, place_map, limit):
    """Reserve one slot per recognized city, after explicit user choices."""
    if len(candidates) <= len(selected):
        return selected
    ranked = sorted(candidates, key=lambda row: row["_score"], reverse=True)
    keep = {row["uid"]: row for row in ranked if row["uid"] in pinned}
    seen = set()
    for row in [*keep.values(), *ranked]:
        if len(keep) >= limit:
            break
        lat, lng = row.get("lat"), row.get("lng")
        try:
            lat, lng = float(lat), float(lng)
        except (ValueError, TypeError):
            lat = lng = None
        city = photo_city(row, place_map, lat, lng)
        if city and city["id"] not in seen:
            keep[row["uid"]] = row
            seen.add(city["id"])
    for row in selected:
        if len(keep) >= limit:
            break
        keep[row["uid"]] = row
    return sorted(keep.values(), key=lambda r: (r["uid"] not in pinned, -r["_score"]))


def copy_template(museum_dir: str):
    tpl_dir = os.path.join(REPO_DIR, "template")
    if not os.path.isdir(tpl_dir):
        raise FileNotFoundError(f"Template directory missing: {tpl_dir}")
    os.makedirs(museum_dir, exist_ok=True)
    for root, dirs, files in os.walk(tpl_dir):
        rel = os.path.relpath(root, tpl_dir)
        dst_root = museum_dir if rel == "." else os.path.join(museum_dir, rel)
        os.makedirs(dst_root, exist_ok=True)
        for fn in files:
            src_f = os.path.join(root, fn)
            dst_f = os.path.join(dst_root, fn)
            shutil.copy2(src_f, dst_f)


def build_museum(
    work_dir: str,
    museum_dir: str,
    source_dir: str,
    dec_path: Optional[str] = None,
    holder: str = "旅行者",
    place_map_path: Optional[str] = None,
    director_script_path: Optional[str] = None,
    max_exhibit_photos: int = 140,
    max_gallery_items: int = 42,
    skip_videos: bool = False,
) -> Dict:
    from pathlib import Path
    src,dest=Path(source_dir).resolve(),Path(museum_dir).resolve()
    if src in (dest,*dest.parents) or dest in src.parents:
        raise ValueError('照片目录和展馆目录必须分开')
    existing=dest/'data.js'
    if existing.exists() and (Path(work_dir)/'original.js').exists():
        from collection_store import read_data
        if read_data(existing)['revision'] != read_data(Path(work_dir)/'original.js')['revision']:
            raise ValueError('展馆已有手动选片，请通过展馆修改或使用新目录重建')
    t0 = time.time()
    csv_path = os.path.join(work_dir, "collection_final.csv")
    if not os.path.exists(csv_path):
        csv_path = os.path.join(work_dir, "collection_index.csv")
    if not os.path.exists(csv_path):
        raise FileNotFoundError(f"Curator CSV not found in {work_dir}. Run curator_index.py first.")

    decisions = load_decisions(work_dir, dec_path)
    reass = decisions.get("reassignments", {}) if isinstance(decisions, dict) else {}
    exhibit_ov = decisions.get("exhibit_overrides", {}) if isinstance(decisions, dict) else {}
    tier_ov = decisions.get("tier_overrides", {}) if isinstance(decisions, dict) else {}
    dec_overrides = decisions.get("decisions", {}) if isinstance(decisions, dict) else {}
    if not isinstance(dec_overrides, dict):
        dec_overrides = {}

    place_map = load_json_opt(place_map_path or os.path.join(work_dir, "place_map.json"))
    custom_script = load_json_opt(director_script_path or os.path.join(work_dir, "director_script.json"))

    with open(csv_path, encoding="utf-8-sig") as f:
        all_rows = list(csv.DictReader(f))

    # 应用策展台人工微调（所见即所得：决定展厅归属与是否 S 级入馆展出）
    raw_total_images = 0
    raw_total_videos = 0
    all_hero_photos = []
    all_hero_videos = []
    device_counter = Counter()
    device_years = defaultdict(list)
    device_mps = defaultdict(list)
    device_reps = defaultdict(list)

    for r in all_rows:
        uid = r.get("uid", "")
        media_type = r.get("media_type") or r.get("kind") or "image"
        is_vid = media_type == "video"
        if is_vid:
            raw_total_videos += 1
        else:
            raw_total_images += 1

        ov = dec_overrides.get(uid, {})
        ra = reass.get(uid, {})
        hall = (ra.get("to") if isinstance(ra, dict) else None) or ov.get("hall") or r.get("hall") or "scenery"
        tier = tier_ov.get(uid) or ov.get("tier") or r.get("tier") or "A"
        if uid in exhibit_ov:
            tier = "S" if exhibit_ov[uid] else ("A" if tier == "S" else tier)
        elif ov.get("include") is True:
            tier = "S"
        elif ov.get("include") is False and tier == "S":
            tier = "A"

        # Manual exclusions outrank minimum sizes, cover selection and gallery fill.
        if exhibit_ov.get(uid) is False or (uid not in exhibit_ov and ov.get('include') is False):
            continue
        r["_hall"] = hall if hall in HALL_META else "scenery"
        r["_exhibitable"] = hall in HALL_META
        r["_tier"] = tier
        r["_score"] = float(r.get("curation_score") or 50)
        r["_is_hero"] = str(r.get("is_hero", "1")) in ("1", "True", "true")

        dev = (r.get("device") or "").strip()
        yr_m = re.search(r"(19|20)\d{2}", str(r.get("date") or r.get("year") or ""))
        yr = int(yr_m.group(0)) if yr_m else 0
        r["_year"] = yr
        if dev and not is_vid and yr:
            device_counter[dev] += 1
            device_years[dev].append(yr)
            try:
                mp = float(r.get("mp") or 0)
                if mp > 0:
                    device_mps[dev].append(mp)
            except Exception:
                pass

        if r["_is_hero"] and r["_exhibitable"]:
            if is_vid:
                all_hero_videos.append(r)
            else:
                all_hero_photos.append(r)

    # 精选 S 级入馆；若用户尚未标 S 或 S 过少，则按分数自动补足至合理规模
    s_photos = [r for r in all_hero_photos if r["_tier"] == "S"]
    if len(s_photos) < min(18, len(all_hero_photos)):
        seen_u = {r["uid"] for r in s_photos}
        rest = sorted([r for r in all_hero_photos if r["uid"] not in seen_u], key=lambda x: x["_score"], reverse=True)
        need = min(max(36, len(all_hero_photos)), max_exhibit_photos) - len(s_photos)
        s_photos.extend(rest[:max(0, need)])
    s_photos.sort(key=lambda x: x["_score"], reverse=True)
    s_photos.sort(key=lambda r: exhibit_ov.get(r['uid']) is not True)
    selected_photos = s_photos[:max(max_exhibit_photos,sum(v is True for v in exhibit_ov.values()))]

    pinned = {r["uid"] for r in all_hero_photos
              if exhibit_ov.get(r["uid"]) is True or dec_overrides.get(r["uid"], {}).get("include") is True
              or tier_ov.get(r["uid"]) == "S" or dec_overrides.get(r["uid"], {}).get("tier") == "S"}
    selected_photos = cover_cities(all_hero_photos, selected_photos, pinned, place_map,
                                   max(max_exhibit_photos, len(pinned)))

    if not selected_photos:
        raise ValueError("没有可展出的照片。请至少选择一张可读取的照片。")
    copy_template(museum_dir)
    photos_out_dir = os.path.join(museum_dir, "assets", "photos")
    videos_out_dir = os.path.join(museum_dir, "assets", "videos")
    os.makedirs(photos_out_dir, exist_ok=True)
    os.makedirs(videos_out_dir, exist_ok=True)

    # 逐张读取原图 EXIF/GPS/主色并输出离线高清副本 + Base64 缩略图
    built_photos = []
    city_buckets = defaultdict(list)
    city_meta_map = {}

    for idx, r in enumerate(selected_photos):
        uid = r["uid"]
        rel_path = r.get("rel_path", "")
        src_path = os.path.join(source_dir, rel_path)
        if not os.path.exists(src_path):
            continue

        gcol = extract_gps_and_color(src_path)
        out_jpg_rel = f"assets/photos/{uid}.jpg"
        out_jpg_abs = os.path.join(museum_dir, out_jpg_rel)
        try:
            w, h = save_web_jpeg(src_path, out_jpg_abs, max_side=1600, quality=85)
            thumb_b64 = encode_b64_jpeg(out_jpg_abs, max_side=360, quality=76)
        except Exception:
            continue

        cinfo = photo_city(r, place_map, gcol["lat"], gcol["lng"])
        if not cinfo:
            cinfo = {"id": "journey", "name": "旅途记忆", "en": "JOURNEY", "country": "", "intl": False, "lat": 0, "lng": 0}

        cid = cinfo["id"]
        if cid not in city_meta_map:
            city_meta_map[cid] = dict(cinfo)

        date_str = (r.get("date") or "").strip()[:10] or "日期待确认"
        dev = (r.get("device") or "").strip() or None
        mp = round((w * h) / 1e6, 2)
        try:
            raw_mp = float(r.get("mp") or 0)
            if raw_mp > 0:
                mp = round(raw_mp, 2)
        except Exception:
            pass

        item = {
            "id": uid,
            "label": clean_label(rel_path, cinfo["name"], r["_hall"]),
            "photo": out_jpg_rel,
            "thumb": thumb_b64,
            "date": date_str,
            "year": r["_year"],
            "place": cinfo["name"],
            "cityId": cid,
            "hall": r["_hall"],
            "filter": r["_hall"],
            "tier": r["_tier"],
            "curationScore": int(round(r["_score"])),
            "device": dev,
            "focal": (r.get("focal") or "").strip() or None,
            "fnum": (r.get("fnum") or "").strip() or None,
            "shutter": (r.get("shutter") or "").strip() or None,
            "iso": (r.get("iso") or "").strip() or None,
            "lat": gcol["lat"],
            "lng": gcol["lng"],
            "hex": gcol["hex"],
            "hue": gcol["hue"],
            "band": gcol["band"],
            "mp": mp,
            "w": w,
            "h": h,
            "orientation": "portrait" if h > w * 1.08 else "landscape",
        }
        built_photos.append(item)
        city_buckets[cid].append(item)
        if dev and len(device_reps[dev]) < 3:
            device_reps[dev].append({
                "id": uid, "thumb": thumb_b64, "photo": out_jpg_rel,
                "label": item["label"], "date": date_str, "place": cinfo["name"],
                "device": dev, "mp": mp, "hex": item["hex"],
            })

    # 处理动态视频（可选，有 FFmpeg 时调用 video_highlights.py 截取 3.5 秒精华无声片段 + 封面）
    if not built_photos:
        raise ValueError("无法读取已选照片，请检查文件格式及 HEIC 支持")
    built_videos = []
    if not skip_videos and all_hero_videos and shutil.which("ffmpeg") and shutil.which("ffprobe"):
        try:
            import video_highlights as vh
            for vi, vr in enumerate(sorted(all_hero_videos, key=lambda x: x["_score"], reverse=True)[:10]):
                vsrc = os.path.join(source_dir, vr.get("rel_path", ""))
                if not os.path.exists(vsrc):
                    continue
                vid_id = f"v{vi + 1:02d}"
                out_mp4 = os.path.join(videos_out_dir, f"{vid_id}.mp4")
                out_jpg = os.path.join(videos_out_dir, f"{vid_id}.jpg")
                try:
                    res = vh.extract_highlight(vsrc, out_mp4, out_jpg, target_sec=3.6)
                except Exception as exc:
                    print(f"跳过无法切片的视频 #{vr['uid']} ({type(exc).__name__})", flush=True)
                    continue
                if not res or not os.path.exists(out_mp4):
                    continue
                cinfo = geo.match_place_from_text(vr.get("rel_path", ""))

                if not cinfo:
                    cinfo = {"id": "journey", "name": "旅途记忆", "en": "JOURNEY", "country": "", "intl": False, "lat": 0, "lng": 0}
                cid = cinfo["id"]
                if cid not in city_meta_map:
                    city_meta_map[cid] = dict(cinfo)
                poster_b64 = encode_b64_jpeg(out_jpg, max_side=480, quality=78) if os.path.exists(out_jpg) else ""
                vobj = {
                    "id": vid_id,
                    "label": clean_label(vr.get("rel_path", ""), cinfo["name"], vr["_hall"]),
                    "src": f"assets/videos/{vid_id}.mp4", "uid":vr["uid"],
                    "duration": res["duration"],
                    "poster": poster_b64,
                    "place": cinfo["name"],
                    "cityId": cid,
                    "year": vr["_year"],
                    "date": vr.get("date") or "日期待确认",
                    "hall": vr["_hall"],
                    "wall": vi < 8,
                    "band": "sea",
                    "hue": 200,
                    "hex": "#528296",
                    "w": res.get("w", 1280),
                    "h": res.get("h", 720),
                }
                built_videos.append(vobj)
        except Exception as e:
            print(f"[build_museum] video highlight warn: {e}", flush=True)

    # 组装城市与严格时间轴顺序路线 D.route
    cities = []
    for cid, meta in city_meta_map.items():
        c_photos = sorted(city_buckets.get(cid, []), key=lambda x: (x["date"], -x["curationScore"]))
        c_vids = [v["id"] for v in built_videos if v["cityId"] == cid]
        if not c_photos and not c_vids:
            continue
        yrs = sorted({p["year"] for p in c_photos} | {v["year"] for v in built_videos if v["cityId"] == cid})
        yrs = [y for y in yrs if y]
        first_date = min([p["date"] for p in c_photos] + [f"{y}-01-01" for y in yrs] + ["9999"])
        if not yrs: yrs=["日期待确认"]
        years_str = str(yrs[0]) if len(yrs) == 1 else f"{yrs[0]} / {yrs[-1]}"
        years_short = str(yrs[0])[2:] if len(yrs) == 1 else f"{str(yrs[0])[2:]}/{str(yrs[-1])[2:]}"
        if years_str == "日期待确认": years_short = ""
        sc_city = (custom_script.get("cities") or {}).get(cid, {}) if isinstance(custom_script, dict) else {}
        note = sc_city.get("note") or sc_city.get("line") or f"{meta['name']}的真实行旅光影切片"
        cities.append({
            "id": cid,
            "name": meta["name"],
            "en": meta["en"],
            "country": meta["country"],
            "intl": bool(meta["intl"]),
            "lat": meta["lat"],
            "lng": meta["lng"],
            "years": years_str,
            "yearsShort": years_short,
            "firstDate": first_date,
            "note": note,
            "photos": c_photos,
            "videos": c_vids,
        })

    cities = [c for c in cities if c['id']!='journey']
    cities.sort(key=lambda c: (c["firstDate"], c["id"]))
    route = [c["id"] for c in cities]

    # 3D 画廊（挑选最多 max_gallery_items 张，内嵌 760px Base64 gl 纹理，确保 file:/// 零黑屏！）
    gal_pool = sorted(built_photos, key=lambda x: x["curationScore"], reverse=True)[:max_gallery_items]
    gallery_items = []
    for gp in gal_pool:
        abs_p = os.path.join(museum_dir, gp["photo"])
        gl_b64 = encode_b64_jpeg(abs_p, max_side=760, quality=80) if os.path.exists(abs_p) else gp["thumb"]
        gallery_items.append({**gp, "gl": gl_b64, "type": "photo", "src": gp["photo"]})

    # 器材统计与跨设备/跨时段对比组 D.compare
    devices_list = []
    for dname, cnt in device_counter.most_common(10):
        ys = device_years[dname]
        mps = sorted(device_mps[dname])
        med_mp = round(mps[len(mps) // 2], 1) if mps else 12.0
        reps = device_reps.get(dname, [])
        if not reps and built_photos:
            reps = [{"id": built_photos[0]["id"], "thumb": built_photos[0]["thumb"], "photo": built_photos[0]["photo"], "label": built_photos[0]["label"], "date": built_photos[0]["date"]}]
        devices_list.append({
            "name": dname,
            "first": min(ys) if ys else int(time.strftime("%Y")),
            "last": max(ys) if ys else int(time.strftime("%Y")),
            "count": cnt,
            "mpMedian": med_mp,
            "repIds": [x["id"] for x in reps],
            "repSrc": [x["thumb"] for x in reps],
            "reps": reps,
        })
    if not devices_list and built_photos:
        yr_all = [p["year"] for p in built_photos]
        devices_list.append({
            "name": "旅途相机",
            "first": min(yr_all) or "—", "last": max(yr_all) or "—",
            "count": len(built_photos), "mpMedian": 12.0,
            "repIds": [p["id"] for p in built_photos[:3]],
            "repSrc": [p["thumb"] for p in built_photos[:3]],
            "reps": [{"id": p["id"], "thumb": p["thumb"], "photo": p["photo"], "label": p["label"], "date": p["date"]} for p in built_photos[:3]],
        })

    chron_photos = sorted(built_photos, key=lambda x: (x["date"], -x["curationScore"]))
    cmp_groups = []
    if len(chron_photos) >= 2:
        cmp_groups.append({
            "label": "跨时空对比",
            "before": chron_photos[0],
            "after": chron_photos[-1],
            "desc": f"{chron_photos[0]['place']} vs {chron_photos[-1]['place']}",
        })
        for c in cities:
            if len(c["photos"]) >= 2 and len(cmp_groups) < 4:
                cmp_groups.append({
                    "label": f"{c['name'].split('·')[-1]}双景",
                    "before": c["photos"][0],
                    "after": c["photos"][-1],
                    "desc": f"{c['name']} · 不同光线与视角",
                })
    compare_obj = {
        "before": cmp_groups[0]["before"] if cmp_groups else (built_photos[0] if built_photos else None),
        "after": cmp_groups[0]["after"] if cmp_groups else (built_photos[-1] if built_photos else None),
        "groups": cmp_groups,
    }

    # 护照头像候选（优先人像展厅，其次高分风景）
    av_src = [p for p in built_photos if p["hall"] == "portrait"][:6] or built_photos[:6]
    avatars = []
    for p in av_src:
        abs_p = os.path.join(museum_dir, p["photo"])
        b64 = encode_b64_jpeg(abs_p, max_side=420, quality=84, square=True) if os.path.exists(abs_p) else p["thumb"]
        avatars.append({"id": p["id"], "src": p.get("photo") if os.path.isfile(abs_p) else b64, "data": b64, "label": p["label"], "date": p["date"]})

    # 竖版打卡海报底图
    poster_src = next((p for p in built_photos if p["hall"] == "scenery"), built_photos[0] if built_photos else None)
    poster_b64 = ""
    if poster_src:
        abs_p = os.path.join(museum_dir, poster_src["photo"])
        if os.path.exists(abs_p):
            poster_b64 = encode_b64_jpeg(abs_p, max_side=1080, quality=82)

    # 动态生成最多 8 枚异形地标签证印章
    top_stamp_cities = sorted(cities, key=lambda c: (1 if c["intl"] else 0, len(c["photos"]) + len(c["videos"])), reverse=True)[:8]
    stamps = []
    for si, c in enumerate(top_stamp_cities):
        shape, icon, ink = STAMP_STYLES[si % len(STAMP_STYLES)]
        short_cn = c["name"].split("·")[-1][:4]
        stamps.append({
            "cn": short_cn,
            "en": c["en"].split("·")[0].strip()[:14],
            "yr": c["years"],
            "shape": shape,
            "icon": icon,
            "ink": ink,
            "extra": f"{abs(c['lat']):.2f}°{'N' if c['lat'] >= 0 else 'S'}",
        })

    # 足迹跨度与极值
    countries = sorted({geo.COUNTRY_CN.get(c["country"], c["country"]) for c in cities})
    lats = sorted(cities, key=lambda c: c["lat"]) if cities else []
    south_c = lats[0] if lats else {"name": "旅途", "lat": 20.0, "lng": 105.0}
    north_c = lats[-1] if lats else {"name": "旅途", "lat": 35.0, "lng": 115.0}
    lat_span = max(0, int(round(abs(north_c["lat"] - south_c["lat"]))))
    years_all = sorted({p["year"] for p in built_photos if p["year"]} or {"待确认"})

    footprint = {
        "countries": countries,
        "countryCount": len(countries),
        "cityCount": len(cities),
        "north": {"name": north_c["name"], "lat": north_c["lat"], "lng": north_c["lng"]} if cities else None,
        "south": {"name": south_c["name"], "lat": south_c["lat"], "lng": south_c["lng"]} if cities else None,
        "latSpan": lat_span if cities else 0,
        "firstYear": years_all[0],
        "lastYear": years_all[-1],
    }

    # 世界海岸线轻量点阵（来自仓库公开静态 references/geo_points.json）
    geo_pts = load_json_opt(os.path.join(REPO_DIR, "references", "geo_points.json"))
    if not geo_pts:
        geo_pts = {"coast": [], "points": []}

    # 自动导演微电影剧本（可被用户或大模型写入的 director_script.json 覆盖）
    auto_cities_script = {}
    for c in cities:
        sc_c = (custom_script.get("cities") or {}).get(c["id"], {}) if isinstance(custom_script, dict) else {}
        auto_cities_script[c["id"]] = {
            "hero": sc_c.get("hero", len(c["photos"]) >= 4 or len(c["videos"]) > 0),
            "line": sc_c.get("line") or c["note"] or f"抵达{c['name']}，把这一站的风景与光影收入档案。",
            "beats": sc_c.get("beats") or [p["id"] for p in c["photos"][:5]],
        }
    director_script = {
        "opening": (custom_script.get("opening") if isinstance(custom_script, dict) else None) or {
            "kicker": f"行旅档案 · {footprint['countryCount']} 国 {footprint['cityCount']} 城",
            "line": "把散落在相册里的山海、灯火与欢笑，按时间重新连成一条线。",
        },
        "cities": auto_cities_script,
        "acts": (custom_script.get("acts") if isinstance(custom_script, dict) else None) or {
            "gallery":  {"kicker": "第二幕 · 3D 影像画廊", "line": "换一个维度，与走过的风景、烟火和生灵重逢。"},
            "spectrum": {"kicker": "第三幕 · 旅行之最 · 人生高光榜", "line": "跨越山海与昼夜，每一项数字背后都是滚烫的实拍记忆。"},
            "film":     {"kicker": "第四幕 · 器材与画质档案", "line": "镜头不断迭代，陪你看世界的眼睛始终炽热。"},
            "passport": {"kicker": "终章 · 个人旅行护照", "line": "一枚枚签证章落纸成印 · 山海有期，下一站见。"},
        },
    }

    night_cnt = sum(1 for p in built_photos if p["band"] == "night")
    food_cnt = sum(1 for r in all_hero_photos if r["_hall"] == "food")
    stats = {
        "total": max(raw_total_images, len(built_photos)),
        "selected": len(built_photos),
        "videoTotal": raw_total_videos,
        "yearMin": years_all[0],
        "yearMax": years_all[-1],
        "deviceCount": len(devices_list),
        "devices": devices_list,
        "night": {"union": max(night_cnt, sum(1 for p in built_photos if p["band"] == "night"))},
        "food": {"total": max(food_cnt, sum(1 for p in built_photos if p["hall"] == "food"))},
    }

    travel_data = {
        "holder": holder or "旅行者",
        "stats": stats,
        "photos": built_photos,
        "videos": built_videos,
        "cities": cities,
        "compare": compare_obj,
        "avatars": avatars,
        "bands": BANDS_DEF,
        "galleryIds": [g["id"] for g in gallery_items],
        "gallery": gallery_items,
        "stamps": stamps,
        "route": route,
        "footprint": footprint,
        "posterData": poster_b64,
        "geo": geo_pts,
        "halls": HALL_META,
        "directorScript": director_script,
    }

    data_js_path = os.path.join(museum_dir, "data.js")
    travel_data["hidden"]=[k for k,v in exhibit_ov.items() if v is False]
    from collection_store import init
    if os.path.exists(os.path.join(work_dir,"collection_final.csv")):
        init(work_dir,museum_dir,travel_data)
    else:
        from collection_store import write_data
        write_data(data_js_path,travel_data)


    elapsed = round(time.time() - t0, 2)
    return {
        "ok": True,
        "museum_dir": os.path.abspath(museum_dir),
        "index_html": os.path.abspath(os.path.join(museum_dir, "index.html")),
        "museum_total_heroes": len(built_photos),
        "video_count": len(built_videos),
        "city_count": len(cities),
        "country_count": footprint["countryCount"],
        "stamps_count": len(stamps),
        "newly_added": 0,
        "newly_removed": 0,
        "elapsed_sec": elapsed,
    }


def main():
    ap = argparse.ArgumentParser(description="travel-jimao-skill · 从零构建离线 3D 旅行数字博物馆")
    ap.add_argument("--work-dir", required=True, help="策展工作目录（含 collection_final.csv）")
    ap.add_argument("--museum-dir", required=True, help="输出 3D 博物馆目录")
    ap.add_argument("--source-dir", required=True, help="原始照片视频目录（严格只读）")
    ap.add_argument("--decisions", default=None, help="可选 desk_decisions.json 路径")
    ap.add_argument("--holder", default="旅行者", help="护照持有人昵称")
    ap.add_argument("--place-map", default=None, help="可选地名补充 JSON")
    ap.add_argument("--director-script", default=None, help="可选微电影字幕剧本 JSON")
    ap.add_argument("--max-photos", type=int, default=140, help="入馆展示照片上限（默认 140）")
    ap.add_argument("--skip-videos", action="store_true", help="跳过视频切片加速构建")
    args = ap.parse_args()

    res = build_museum(
        work_dir=args.work_dir,
        museum_dir=args.museum_dir,
        source_dir=args.source_dir,
        dec_path=args.decisions,
        holder=args.holder,
        place_map_path=args.place_map,
        director_script_path=args.director_script,
        max_exhibit_photos=args.max_photos,
        skip_videos=args.skip_videos,
    )
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

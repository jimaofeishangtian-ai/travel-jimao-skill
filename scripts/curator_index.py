# -*- coding: utf-8 -*-
"""
travel-museum 策展流水线 Stage 1：馆藏只读测绘、同景选优（Hero Shot）与四维展品定级
- 100% 只读访问原素材目录，零移动、零改名、零删除、零重编码。
- 按五大旅行数字博物馆展厅归档 + 馆外隔离池自动拦截杂图。
- 对同瞬间连拍与跨日重存副本自动聚类选优（挑 1 张主展品 Hero，其余折叠为同景备选 Alternates）。
- 计算 0-100 策展入馆分与 S/A/B/X/ALT 定级，仅将 B 级边界展品拼成暗金展板拼样（Proofboard）交由复勘台定夺。
"""
import os, stat, sys, re, csv, json, math, time, hashlib, argparse, subprocess, datetime, random
from collections import Counter, defaultdict
import numpy as np
from PIL import Image, ImageOps, ImageDraw, ImageFont

try:
    import pillow_heif
    pillow_heif.register_heif_opener()
except Exception:
    pass

try:
    import cv2
except Exception:
    cv2 = None

IMG_EXTS = {".jpg", ".jpeg", ".png", ".heic", ".heif", ".webp"}
VID_EXTS = {".mp4", ".mov", ".m4v", ".avi", ".mkv"}

# ---------- 全能六大旅行数字博物馆展厅（全球 & 中国游客通用 MECE 体系）+ 非旅拍跳过池 ----------
HALL_META = {
    "scenery": {
        "cn": "旅途风景",
        "en": "Scenery & Landmarks",
        "desc": "自然山水、海岛云海、城市地标、古镇建筑与夜色灯火",
        "exhibitable": True,
        "accent": "#58c9b9",
    },
    "food": {
        "cn": "地道美食",
        "en": "Local Food",
        "desc": "火锅烧烤、地道正餐、街头小吃、咖啡甜品与旅途酒饮",
        "exhibitable": True,
        "accent": "#f29166",
    },
    "portrait": {
        "cn": "旅途人像",
        "en": "Travel Portraits",
        "desc": "旅拍留影、个人自拍、伴侣合影、闺蜜团建与亲子全家福",
        "exhibitable": True,
        "accent": "#c996f2",
    },
    "culture": {
        "cn": "文博展演",
        "en": "Culture & Shows",
        "desc": "博物馆文物、美术馆画作、雕塑佛像、演出剧场与节庆烟花灯会",
        "exhibitable": True,
        "accent": "#e5be6a",
    },
    "wildlife": {
        "cn": "生灵萌物",
        "en": "Wildlife & Pets",
        "desc": "野生动物、动物园、海洋馆水下鱼群与旅途偶遇的小猫小狗",
        "exhibitable": True,
        "accent": "#7fd17b",
    },
    "stay_keepsake": {
        "cn": "旅居印记",
        "en": "Stays & Keepsakes",
        "desc": "精品民宿酒店、海景泳池、露营帐篷、车票登机牌与文创伴手礼",
        "exhibitable": True,
        "accent": "#6cb6f5",
    },
    "daily_misc": {
        "cn": "日常非旅拍",
        "en": "Skipped · Daily",
        "desc": "普通居家办公、仪器仪表或停放私家车等非旅途画面",
        "exhibitable": False,
        "accent": "#8da0bd",
    },
    "screen_doc": {
        "cn": "截图或文档",
        "en": "Skipped · Docs",
        "desc": "手机截屏、PPT 翻拍、消费小票、平面图与图文海报",
        "exhibitable": False,
        "accent": "#8da0bd",
    },
    "sensitive_id": {
        "cn": "隐私证件照",
        "en": "Skipped · Privacy",
        "desc": "身份证、护照、银行卡与收付款码等隐私敏感画面",
        "exhibitable": False,
        "accent": "#e58989",
    },
    "low_quality": {
        "cn": "偏暗或较糊",
        "en": "Skipped · Blurry",
        "desc": "重度虚焦、纯黑误触或极度欠曝无法辨认的画面",
        "exhibitable": False,
        "accent": "#8da0bd",
    },
}

# 细粒度视觉语义锚点 -> 映射到全能六大展厅 / 跳过池
SCENE_ANCHORS = {
    # 1. 旅途风景 (scenery): 合并自然山水 + 城市地标 + 古镇建筑 + 夜景灯火 + 公园乐园（零并集冲突）
    "scenery_nature": [
        "a photograph of majestic mountains, snow-capped peaks, valleys, canyons or terraced rice fields",
        "a photograph of a tranquil lake, turquoise ocean beach, coastal island, waterfall or river scenery",
        "a photograph of a tree-lined forest path, lush park avenue, blooming flower fields, sunset clouds or empty trail",
        "a photograph of a rocky karst cave with colorful lights inside or dramatic geological rock formations",
    ],
    "scenery_city_ancient": [
        "a photograph of a city skyline, skyscrapers, urban streets, prominent bridge or illuminated city waterfront at night",
        "a photograph of a traditional Chinese ancient town street, pagoda, archway gate, wooden houses or temple courtyard",
        "a photograph of a theme park entrance, roller coaster, carousel, Ferris wheel, train station or scenic highway",
    ],
    # 2. 地道美食 (food)
    "food_cuisine": [
        "a close-up photograph of restaurant dishes, steaming hot pot, grilled barbecue skewers or seafood platter on a dining table",
        "a photograph of noodles, dumplings, local street food snacks or market food stalls",
        "a photograph of desserts, cake, fruit salad, coffee, milk tea or beer glasses on a table",
    ],
    # 3. 旅途人像 (portrait)
    "portrait_solo": [
        "a close-up selfie photograph of a smiling person's face looking directly at the camera",
        "a full-body travel portrait photograph of a person posing prominently for the camera",
        "a photograph of a man or woman standing or sitting as the main human subject outdoors",
    ],
    "portrait_group": [
        "a photograph of a couple, two friends or a group of people smiling and posing together",
        "a photograph of a young child, baby or family posing together",
        "a photograph of a person wearing formal wedding attire or festive clothes posing",
    ],
    # 4. 文博展演 (culture): 聚焦室内文博展品、雕塑、舞台演出、民俗节庆灯会与烟花
    "culture_museum_art": [
        "a photograph of indoor museum exhibit artifacts in glass cases, art gallery paintings or calligraphy",
        "a close-up photograph of a carved stone dragon sculpture, giant Buddha statue or miniature architectural model exhibit",
    ],
    "culture_show_festival": [
        "a photograph of a live stage performance, concert, theater show, traditional folk dance or bullfighting arena",
        "a photograph of grand glowing traditional Chinese lantern festival installations or fireworks bursting at night",
    ],
    # 5. 生灵萌物 (wildlife): 严格要求画面有可见真实动物主体
    "wildlife_animal": [
        "a close-up photograph of a live wild animal such as a tiger, bear, giant panda, red panda, deer or elephant",
        "a close-up underwater photograph of colorful tropical fish swimming over coral reef, jellyfish or penguins",
        "a close-up photograph of a cute live cat or dog animal",
    ],
    # 6. 旅居印记 (stay_keepsake): 严格聚焦酒店床铺/度假泳池/私汤/露营帐篷/票根文创/机舱舷窗
    "stay_hotel_camp": [
        "a photograph of a hotel bedroom with white bed sheets, pillows and boutique homestay room interior",
        "a photograph of a resort swimming pool with sun loungers, deck chairs or hot spring spa bath pool",
        "a photograph of outdoor camping tents pitched on grass beside a lake",
    ],
    "keepsake_ticket_souvenir": [
        "a photograph of a flight boarding pass, train ticket, museum entrance ticket or travel passport stamp",
        "a photograph of travel souvenirs, postcards, fridge magnets or local handicraft gifts stall",
        "a photograph looking out of an airplane cabin window showing the airplane wing or airplane at airport gate",
    ],
    # 7. 非旅拍跳过池
    "misc_daily": [
        "a photograph of an ordinary office desk, computer workstation, workshop room or household equipment",
        "a close-up photograph of a digital thermometer, electronic meter gauge, parked private car exterior or car dashboard",
    ],
    "shield_doc": [
        "a mobile phone screenshot of a chat conversation, game interface, app screen or social media feed",
        "a screenshot of a stock chart, financial app, presentation PPT slide or infographic flowchart with text",
        "a photograph of a paper shopping receipt, printed bill, floor plan map diagram or text document",
        "a digital poster graphic, studio product render on white background, cartoon meme or advertisement image",
    ],
    "shield_privacy": [
        "a close-up photograph of an official ID card, passport information page or bank credit card",
        "a close-up photograph of a QR code for payment or scanning",
    ],
    "shield_blur": [
        "a severely blurry out-of-focus dark accidental photograph of the ground or pocket",
        "a completely dark unrecognizable black or motion-blurred accidental shot",
    ],
}

ANCHOR_TO_HALL = {
    "scenery_nature": "scenery",
    "scenery_city_ancient": "scenery",
    "food_cuisine": "food",
    "portrait_solo": "portrait",
    "portrait_group": "portrait",
    "culture_museum_art": "culture",
    "culture_show_festival": "culture",
    "wildlife_animal": "wildlife",
    "stay_hotel_camp": "stay_keepsake",
    "keepsake_ticket_souvenir": "stay_keepsake",
    "misc_daily": "daily_misc",
    "shield_doc": "screen_doc",
    "shield_privacy": "sensitive_id",
    "shield_blur": "low_quality",
}

OCR_PRIVACY_KW = ["公民身份号码", "居民身份证", "中华人民共和国护照", "银行卡", "卡号", "收款码", "付款码", "微信支付"]
OCR_TICKET_KW = ["登机牌", "boarding pass", "检票口", "二等座", "一等座", "商务座", "硬卧", "中国铁路", "门票", "景区联票", "航班号", "gate"]
OCR_DOC_KW = ["发送消息", "通讯录", "发现", "朋友圈", "成交额", "涨跌幅", "收益率", "购物车", "立即购买", "订单编号", "合计", "小计", "发票", "total", "hoa don", "tổng cộng", "平面图", "身份的优势", "流程图"]


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def to_float(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, tuple) and len(v) == 2 and v[1]:
        return float(v[0]) / float(v[1])
    try:
        return float(v)
    except Exception:
        return None


def fmt_fnum(v):
    f = to_float(v)
    if not f or f <= 0 or f > 64:
        return ""
    return f"f/{int(round(f))}" if abs(f - round(f)) < 0.05 else f"f/{f:.1f}"


def fmt_shutter(v):
    f = to_float(v)
    if not f or f <= 0:
        return ""
    if f >= 1:
        return f"{f:.1f}s" if f % 1 else f"{int(f)}s"
    if f >= 0.3:
        return f"{f:.2f}s".rstrip("0").rstrip(".") + "s"
    return f"1/{max(1, int(round(1.0 / f)))}s"


def fmt_iso(v):
    if v is None:
        return ""
    if isinstance(v, (list, tuple)):
        v = v[0] if v else None
    try:
        n = int(float(v))
        return f"ISO {n}" if 10 <= n <= 200000 else ""
    except Exception:
        return ""


def fmt_focal(fl35, fl):
    f35 = to_float(fl35)
    if f35 and 5 <= f35 <= 1200:
        return f"{int(round(f35))}mm"
    f = to_float(fl)
    if f and 1 <= f <= 1200:
        return f"{f:.1f}mm" if f < 10 else f"{int(round(f))}mm"
    return ""


def dms_to_deg(dms, ref):
    try:
        d = to_float(dms[0]); m = to_float(dms[1]); s = to_float(dms[2])
        if d is None or m is None or s is None:
            return None
        val = d + m / 60.0 + s / 3600.0
        if str(ref).upper() in ("S", "W"):
            val = -val
        return round(val, 5)
    except Exception:
        return None


def parse_date_from_name(name):
    m = re.search(r"(20[12]\d)[-_]?(\d\d)[-_]?(\d\d)", name)
    if m and 1 <= int(m.group(2)) <= 12 and 1 <= int(m.group(3)) <= 31:
        return f"{m.group(1)}-{m.group(2)}-{m.group(3)}", "filename"
    m = re.search(r"(1[4-8]\d{11})", name)
    if m:
        try:
            dt = datetime.datetime.fromtimestamp(int(m.group(1)) / 1000.0)
            if 2012 <= dt.year <= 2030:
                return dt.strftime("%Y-%m-%d"), "filename_ts"
        except Exception:
            pass
    return "", ""


def extract_image_meta(path):
    meta = {"w": 0, "h": 0, "dur": 0.0, "date": "", "date_src": "", "device": "", "fnum": "", "shutter": "", "iso": "", "focal": "", "lat": None, "lng": None}
    try:
        with Image.open(path) as im:
            im_t = ImageOps.exif_transpose(im)
            meta["w"], meta["h"] = im_t.size
            ex = im.getexif()
            if ex:
                mk = str(ex.get(271, "") or "").strip()
                md = str(ex.get(272, "") or "").strip()
                meta["device"] = (md if mk.lower() in md.lower() else f"{mk} {md}").strip()
                ifd = ex.get_ifd(0x8769) or {}
                dto = str(ifd.get(36867) or ex.get(36867) or ifd.get(36868) or "")
                m = re.match(r"(20\d{2}):(\d{2}):(\d{2})", dto)
                if m:
                    meta["date"] = f"{m.group(1)}-{m.group(2)}-{m.group(3)}"
                    meta["date_src"] = "exif"
                meta["fnum"] = fmt_fnum(ifd.get(33437))
                meta["shutter"] = fmt_shutter(ifd.get(33434))
                meta["iso"] = fmt_iso(ifd.get(34855))
                meta["focal"] = fmt_focal(ifd.get(41989), ifd.get(37386))
                gps = ex.get_ifd(0x8825) or {}
                if gps.get(2) and gps.get(4):
                    meta["lat"] = dms_to_deg(gps.get(2), gps.get(1, "N"))
                    meta["lng"] = dms_to_deg(gps.get(4), gps.get(3, "E"))
    except Exception:
        pass
    if not meta["date"]:
        d, src = parse_date_from_name(os.path.basename(path))
        if d:
            meta["date"], meta["date_src"] = d, src
        else:
            dt = datetime.datetime.fromtimestamp(os.path.getmtime(path))
            meta["date"], meta["date_src"] = "", "unknown"
    return meta


def probe_video_meta(path):
    meta = {"w": 0, "h": 0, "dur": 0.0, "date": "", "date_src": "", "device": "", "fnum": "", "shutter": "", "iso": "", "focal": "", "lat": None, "lng": None}
    try:
        out = subprocess.check_output(
            ["ffprobe", "-v", "error", "-select_streams", "v:0",
             "-show_entries", "stream=width,height:format=duration:format_tags=creation_time",
             "-of", "json", path],
            timeout=15
        )
        info = json.loads(out.decode("utf-8", errors="ignore"))
        st = (info.get("streams") or [{}])[0]
        fmt = info.get("format") or {}
        meta["w"] = int(st.get("width") or 0)
        meta["h"] = int(st.get("height") or 0)
        meta["dur"] = round(float(fmt.get("duration") or 0.0), 2)
        ct = str((fmt.get("tags") or {}).get("creation_time") or "")
        m = re.match(r"(20\d{2}-\d{2}-\d{2})", ct)
        if m:
            meta["date"], meta["date_src"] = m.group(1), "ffprobe"
    except Exception:
        pass
    if not meta["date"]:
        d, src = parse_date_from_name(os.path.basename(path))
        if d:
            meta["date"], meta["date_src"] = d, src
        else:
            dt = datetime.datetime.fromtimestamp(os.path.getmtime(path))
            meta["date"], meta["date_src"] = "", "unknown"
    return meta


def extract_video_frame(path, out_jpg, dur=0.0):
    t_sec = min(1.0, max(0.1, dur * 0.35)) if dur > 0 else 0.5
    try:
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-ss", f"{t_sec:.2f}", "-i", path, "-frames:v", "1", "-vf", "scale='min(640,iw)':-2", out_jpg],
            timeout=25, check=False
        )
        if os.path.exists(out_jpg) and os.path.getsize(out_jpg) > 500:
            return out_jpg
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-i", path, "-frames:v", "1", "-vf", "scale='min(640,iw)':-2", out_jpg],
            timeout=25, check=False
        )
        if os.path.exists(out_jpg) and os.path.getsize(out_jpg) > 500:
            return out_jpg
    except Exception:
        pass
    return ""


def compute_dhash(im_rgb):
    g = im_rgb.convert("L").resize((9, 8), Image.Resampling.BILINEAR)
    arr = np.asarray(g, dtype=np.int16)
    diff = arr[:, 1:] > arr[:, :-1]
    val = 0
    for b in diff.flatten():
        val = (val << 1) | int(b)
    return val


def hamming64(a, b):
    return (a ^ b).bit_count()


def compute_visual_metrics(im_rgb):
    im_s = im_rgb.copy()
    im_s.thumbnail((512, 512), Image.Resampling.BILINEAR)
    arr = np.asarray(im_s, dtype=np.uint8)
    gray = (0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]).astype(np.float32)
    luma = float(gray.mean())
    std = float(gray.std())
    if cv2 is not None:
        lap = cv2.Laplacian(gray.astype(np.uint8), cv2.CV_64F)
        sharp = float(lap.var())
    else:
        gx = np.diff(gray, axis=1); gy = np.diff(gray, axis=0)
        sharp = float(sum((g ** 2).mean() for g in (gx, gy) if g.size))
    return round(sharp, 1), round(luma, 1), round(std, 1)


def compute_curation_score(it):
    """计算 0-100 策展入馆推荐分（语义清晰度 + 成像素质 + 光影/时空档案完整度 + 展厅表现加权）"""
    if not HALL_META.get(it["hall"], {}).get("exhibitable", False):
        return max(5, min(35, int(round(it["conf"] * 30))))

    sem_pts = it["conf"] * 36.0
    sharp_pts = min(1.0, math.log1p(max(0.0, it["sharpness"])) / math.log1p(360.0)) * 22.0
    exp_pts = 8.0 if (35.0 <= it["luma"] <= 215.0 and it["std"] >= 32.0) else (5.0 if it["std"] >= 20.0 else 2.0)

    arch_pts = 0.0
    if it["date_src"] in ("exif", "ffprobe"):
        arch_pts += 6.0
    elif it["date"]:
        arch_pts += 2.5
    if it["focal"] or it["fnum"] or it["shutter"] or it["iso"]:
        arch_pts += 7.0
    if it["lat"] is not None and it["lng"] is not None:
        arch_pts += 4.0
    if max(it["w"], it["h"]) >= 1600:
        arch_pts += 3.0

    story_pts = 7.0 if it["hall"] in ("scenery", "food", "portrait", "culture", "wildlife") else 5.0
    if it["hall"] == "portrait" and it["face_count"] >= 1:
        story_pts += 5.0
    if it["kind"] == "video" and it.get("dur", 0) >= 3.0:
        story_pts += 4.0
    if it["cluster_size"] >= 2 and it["is_hero"]:
        story_pts += 2.0  # 同瞬间择优脱颖而出的主展品

    return int(max(10, min(99, round(sem_pts + sharp_pts + exp_pts + arch_pts + story_pts))))


def assign_tier(it):
    """四级策展通道：S(主展精选) / A(常规入馆) / B(待定复勘) / X(馆外隔离) / ALT(同景折叠)"""
    if not it["is_hero"]:
        return "ALT"
    if it["needs_desk"]:
        return "B"
    if not HALL_META.get(it["hall"], {}).get("exhibitable", False):
        return "X"
    if it["curation_score"] >= 88 and it["sharpness"] >= 80.0:
        return "S"
    return "A"


def get_font(size):
    for fp in [r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\simhei.ttf", "/System/Library/Fonts/PingFang.ttc", "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", r"C:\Windows\Fonts\arial.ttf"]:
        if os.path.exists(fp):
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                pass
    return ImageFont.load_default()


def hex_to_rgb(hx):
    hx = hx.lstrip("#")
    return tuple(int(hx[i:i + 2], 16) for i in (0, 2, 4))


def build_proofboards(items, preview_map, out_dir, prefix, banner_title, per_board=30, cols=5):
    """生成暗夜鎏金风格「策展展板拼样（Proofboard）」供视觉复勘与展厅定标"""
    if not items:
        return []
    font_s = get_font(12)
    font_b = get_font(14)
    TW, TH = 278, 234
    IMG_H = 166
    paths = []
    for bi in range(math.ceil(len(items) / per_board)):
        chunk = items[bi * per_board:(bi + 1) * per_board]
        r_cnt = math.ceil(len(chunk) / cols)
        board = Image.new("RGB", (cols * TW + 20, r_cnt * TH + 48), (11, 15, 23))
        draw = ImageDraw.Draw(board)
        draw.rectangle([0, 0, board.width, 38], fill=(17, 23, 35))
        draw.line([(0, 38), (board.width, 38)], fill=(180, 146, 74), width=1)
        draw.text((14, 10), f"{banner_title} · 第 {bi+1} 板（{bi*per_board+1}–{bi*per_board+len(chunk)} / {len(items)}）", fill=(232, 206, 146), font=font_b)
        for ci, it in enumerate(chunk):
            gx = 10 + (ci % cols) * TW
            gy = 44 + (ci // cols) * TH
            p_img = preview_map.get(it["uid"])
            if p_img and os.path.exists(p_img):
                im = Image.open(p_img).convert("RGB")
                im.thumbnail((TW - 10, IMG_H - 6), Image.Resampling.LANCZOS)
                board.paste(im, (gx + (TW - im.width) // 2, gy + 3 + (IMG_H - 6 - im.height) // 2))
            bd = (212, 175, 55) if it.get("needs_desk") else (52, 62, 82)
            draw.rectangle([gx + 2, gy + 1, gx + TW - 3, gy + TH - 3], outline=bd, width=2 if it.get("needs_desk") else 1)
            col = hex_to_rgb(HALL_META.get(it["hall"], {}).get("accent", "#d4af37"))
            vtag = "[视频]" if it["kind"] == "video" else ""
            l1 = f"#{it['uid']}{vtag} {it['name'][:18]}"
            l2 = f"{HALL_META[it['hall']]['cn']}({it['conf']:.2f}) / 次:{HALL_META[it['runner_up']]['cn'][:4]}({it['runner_up_p']:.2f})"
            l3 = f"分:{it['curation_score']} F:{it['face_count']} S:{it['sharpness']:.0f} {it['signal_tags']}"
            draw.text((gx + 6, gy + IMG_H + 2), l1, fill=(242, 240, 234), font=font_b)
            draw.text((gx + 6, gy + IMG_H + 22), l2[:32], fill=col, font=font_s)
            draw.text((gx + 6, gy + IMG_H + 40), l3[:36], fill=(154, 166, 186), font=font_s)
        out_p = os.path.join(out_dir, f"{prefix}_{bi+1:02d}.jpg")
        board.save(out_p, quality=86)
        paths.append(out_p)
    return paths


def main():
    ap = argparse.ArgumentParser(description="travel-jimao-skill 馆藏初勘与策展定级引擎")
    ap.add_argument("--input", "--source", dest="input", required=True, help="只读原始素材目录")
    ap.add_argument("--out", "--work-dir", dest="out", required=True, help="策展工作输出目录")
    ap.add_argument("--models-dir", default="", help="可选：本地视觉模型目录（缺省自动走轻量快速模式）")
    ap.add_argument("--skip-videos", action="store_true")
    ap.add_argument("--reuse-previews", default="", help="可选：复用已有 512px 预览目录提速")
    ap.add_argument("--board-size", type=int, default=25, help="每张复勘展板格数（默认 25；国产轻量视觉模型建议设 12 提升辨识度）")
    args = ap.parse_args()

    from pathlib import Path
    from vision_setup import NAME, LEGACY
    if not args.models_dir and not os.environ.get("TRAVEL_LIGHT_ONLY"):
        roots=[Path(os.environ['TRAVEL_MUSEUM_MODELS'])] if os.environ.get('TRAVEL_MUSEUM_MODELS') else []
        root=Path(__file__).resolve().parents[1]
        roots.extend([root/'models',Path.home()/'.cache'/'travel-museum'/'models'])
        args.models_dir=next((str(p) for p in roots if any((p/n).is_file() for n in (NAME,LEGACY))),'')
    t0 = time.time()
    os.makedirs(args.out, exist_ok=True)
    prev_dir = args.reuse_previews if (args.reuse_previews and os.path.isdir(args.reuse_previews)) else os.path.join(args.out, ".previews")
    thumb_dir = os.path.join(args.out, "thumbs")
    board_dir = os.path.join(args.out, "proofboards")
    os.makedirs(prev_dir, exist_ok=True)
    os.makedirs(thumb_dir, exist_ok=True)
    os.makedirs(board_dir, exist_ok=True)

    # ---------- 1. 只读盘点原目录（严格忽略文件夹名，零移动零修改） ----------
    files = []
    rejected = []
    source = Path(args.input).resolve()
    for root, dirs, fns in os.walk(args.input):
        dirs[:] = sorted(d for d in dirs if not os.path.islink(os.path.join(root,d))
                         and not (os.lstat(os.path.join(root,d)).st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT if os.name == "nt" else False))
        for fn in sorted(fns):
            ext = os.path.splitext(fn)[1].lower()
            if ext in IMG_EXTS or (not args.skip_videos and ext in VID_EXTS):
                full = os.path.join(root, fn)
                rel = os.path.relpath(full, args.input)
                if os.path.islink(full) or not Path(full).resolve().is_relative_to(source):
                    rejected.append(rel)
                    continue
                files.append((full, rel, fn, ext, "video" if ext in VID_EXTS else "image"))
    files.sort(key=lambda x: x[1])
    print(f"[1/5] 只读盘点素材 {len(files)} 件 ({time.time()-t0:.1f}s)", flush=True)

    items = []
    sha_map = defaultdict(list)
    for idx, (full, rel, fn, ext, kind) in enumerate(files, 1):
        try:
            st = os.stat(full)
            sha = sha256_file(full)
            meta = probe_video_meta(full) if kind == "video" else extract_image_meta(full)
        except (OSError, ValueError, OverflowError, Image.DecompressionBombError):
            rejected.append(rel)
            continue
        it = {
            "idx": idx,
            "uid": f"{idx:04d}",
            "rel": rel,
            "source_dir": os.path.dirname(rel),
            "name": fn,
            "path": full,
            "ext": ext,
            "kind": kind,
            "size": st.st_size,
            "sha256": sha,
            "exact_dup_of": "",
            **meta,
            "dhash": 0,
            "cluster_id": "",
            "cluster_size": 1,
            "is_hero": True,
            "hero_uid": f"{idx:04d}",
            "sharpness": 0.0,
            "luma": 0.0,
            "std": 0.0,
            "face_count": 0,
            "max_face_ratio": 0.0,
            "ocr_hits": [],
            "hall": "",
            "anchor": "",
            "conf": 0.0,
            "runner_up": "",
            "runner_up_p": 0.0,
            "curation_score": 0,
            "tier": "",
            "needs_desk": False,
            "signal_tags": "",
            "curator_note": "",
            "thumb_rel": "",
        }
        items.append(it)
        sha_map[sha].append(it)

    exact_dups = 0
    for sha, grp in sha_map.items():
        if len(grp) > 1:
            grp.sort(key=lambda x: (0 if x["date_src"] == "exif" else 1, x["idx"]))
            lead = grp[0]
            for alt in grp[1:]:
                alt["exact_dup_of"] = lead["uid"]
                exact_dups += 1

    print(f"[2/5] 指纹与 EXIF/视频元信息测绘完成（字节重复={exact_dups}）({time.time()-t0:.1f}s)", flush=True)

    # ---------- 2. 统一生成推理预览 + 策展台轻缩略图 + 同景选优（Hero Shot） ----------
    preview_map = {}
    active_items = [x for x in items if not x["exact_dup_of"]]
    for it in active_items:
        p_jpg = os.path.join(prev_dir, f"{it['uid']}.jpg")
        if not (os.path.exists(p_jpg) and os.path.getsize(p_jpg) > 500):
            if it["kind"] == "video":
                extract_video_frame(it["path"], p_jpg, it.get("dur", 0.0))
            else:
                try:
                    with Image.open(it["path"]) as im:
                        im = ImageOps.exif_transpose(im).convert("RGB")
                        im.thumbnail((512, 512), Image.Resampling.LANCZOS)
                        im.save(p_jpg, format="JPEG", quality=84)
                except Exception:
                    pass
        if os.path.exists(p_jpg) and os.path.getsize(p_jpg) > 200:
            preview_map[it["uid"]] = p_jpg
            t_jpg = os.path.join(thumb_dir, f"{it['uid']}.jpg")
            with Image.open(p_jpg) as pim:
                pim_rgb = pim.convert("RGB")
                it["dhash"] = compute_dhash(pim_rgb)
                it["sharpness"], it["luma"], it["std"] = compute_visual_metrics(pim_rgb)
                if not (os.path.exists(t_jpg) and os.path.getsize(t_jpg) > 300):
                    th = pim_rgb.copy()
                    th.thumbnail((320, 320), Image.Resampling.LANCZOS)
                    th.save(t_jpg, format="JPEG", quality=78, optimize=True)
            it["thumb_rel"] = f"thumbs/{it['uid']}.jpg"

    # 跨日重存副本(dHash<=4) + 同日连拍(dHash<=8) 自动聚簇并择优选主展品（Hero Shot）
    img_hashed = [it for it in active_items if it["kind"] == "image" and it["dhash"]]
    cid_seq = 0
    folded_alts = 0
    cross_date_copies = 0
    used = set()
    for i, a in enumerate(img_hashed):
        if a["uid"] in used:
            continue
        cluster = [a]
        used.add(a["uid"])
        for b in img_hashed[i + 1:]:
            if b["uid"] in used:
                continue
            dist = hamming64(a["dhash"], b["dhash"])
            if dist <= 4 or (a["date"] == b["date"] and dist <= 8):
                cluster.append(b)
                used.add(b["uid"])
                if a["date"] != b["date"] and dist <= 4:
                    cross_date_copies += 1
        if len(cluster) >= 2:
            cid_seq += 1
            cid = f"M{cid_seq:03d}"
            cluster.sort(
                key=lambda x: (
                    1 if x["date_src"] == "exif" else 0,
                    1 if (x["focal"] or x["fnum"]) else 0,
                    min(x["sharpness"], 600.0),
                    x["w"] * x["h"],
                ),
                reverse=True,
            )
            hero = cluster[0]
            for rank, c_it in enumerate(cluster):
                c_it["cluster_id"] = cid
                c_it["cluster_size"] = len(cluster)
                c_it["is_hero"] = (rank == 0)
                c_it["hero_uid"] = hero["uid"]
                if rank > 0:
                    folded_alts += 1

    print(f"[3/5] 缩略图与同景选优完成（{cid_seq} 组连拍/副本，折叠 {folded_alts} 件备选，含跨日重存 {cross_date_copies} 件）({time.time()-t0:.1f}s)", flush=True)

    # ---------- 3. 本地视觉引擎：优先 OpenCLIP ViT-B-16 + YuNet + RapidOCR；无本地大模型权重时自动无缝降级轻量模式 ----------
    use_clip = False
    model = prep = tok = T = None
    anchor_keys = list(SCENE_ANCHORS.keys())
    prompt_list = [p for k in anchor_keys for p in SCENE_ANCHORS[k]]
    prompt_slices = []
    off = 0
    for k in anchor_keys:
        ln = len(SCENE_ANCHORS[k])
        prompt_slices.append((off, off + ln))
        off += ln

    clip_bin = ""
    if args.models_dir and not os.environ.get("TRAVEL_LIGHT_ONLY"):
        clip_bin = next((str(Path(args.models_dir)/name) for name in (NAME, LEGACY)
                         if (Path(args.models_dir)/name).is_file()), "")
    if clip_bin and os.path.exists(clip_bin):
        try:
            import torch, open_clip
            torch.set_num_threads(min(12, max(1, (os.cpu_count() or 8) - 2)))
            model, _, prep = open_clip.create_model_and_transforms("ViT-B-16", pretrained=clip_bin)
            tok = open_clip.get_tokenizer("ViT-B-16")
            model.eval()
            with torch.no_grad():
                T = model.encode_text(tok(prompt_list))
                T = T / T.norm(dim=-1, keepdim=True)
            use_clip = True
            print(f"[3.5/5] 已启用本地 OpenCLIP ViT-B-16 视觉引擎 ({time.time()-t0:.1f}s)", flush=True)
        except Exception as e:
            print(f"[3.5/5] OpenCLIP 加载失败，自动切换轻量快速模式: {e}", flush=True)
    else:
        print(f"[3.5/5] 未检测到本地 OpenCLIP 权重，自动以轻量快速模式运行（EXIF + 去重 + 画质 + 目录线索 + 馆内选片）", flush=True)

    face_det = None
    yunet_p = os.path.join(args.models_dir, "face_detection_yunet_2023mar.onnx") if args.models_dir else ""
    if cv2 is not None and yunet_p and os.path.exists(yunet_p) and hasattr(cv2, "FaceDetectorYN"):
        try:
            buf = np.fromfile(yunet_p, dtype=np.uint8)
            face_det = cv2.FaceDetectorYN.create("onnx", buf, np.empty(0, dtype=np.uint8), (320, 320), 0.82, 0.3, 50)
        except Exception as e:
            print("YuNet warn:", e)

    ocr_engine = None
    def run_ocr(img_path):
        nonlocal ocr_engine
        if ocr_engine is False:
            return ""
        if ocr_engine is None:
            try:
                from rapidocr_onnxruntime import RapidOCR
                ocr_engine = RapidOCR()
            except Exception:
                ocr_engine = False
                return ""
        try:
            res, _ = ocr_engine(img_path)
            return " ".join(str(r[1]) for r in res if len(r) >= 2) if res else ""
        except Exception:
            return ""

    valid_items = [it for it in active_items if it["uid"] in preview_map]
    # Keep unreadable originals out of the catalogue, including copies of failed files.
    rejected.extend(it["rel"] for it in items if (it["exact_dup_of"] or it["uid"]) not in preview_map)
    items = [it for it in items if (it["exact_dup_of"] or it["uid"]) in preview_map]
    exact_dups = sum(bool(it["exact_dup_of"]) for it in items)
    Path(args.out, "skipped.json").write_text(json.dumps(rejected, ensure_ascii=False, indent=2), encoding="utf8")
    if rejected:
        print(f"跳过 {len(rejected)} 个无法读取或不支持的文件，详见 work/skipped.json", flush=True)
    if not any(it["kind"] == "image" for it in valid_items):
        raise SystemExit("未找到可读取的照片。请检查相册目录、HEIC 解码器及文件完整性。仅视频无法建馆。")
    sims_all = None
    if use_clip:
        try:
            import torch
            embs = []
            for i in range(0, len(valid_items), 4):
                chunk = valid_items[i:i + 4]
                pil_batch = []
                for it in chunk:
                    with Image.open(preview_map[it["uid"]]) as im:
                        pil_batch.append(prep(im.convert("RGB")))
                with torch.no_grad():
                    x = torch.stack(pil_batch)
                    e = model.encode_image(x)
                    e = e / e.norm(dim=-1, keepdim=True)
                    embs.append(e.numpy())
            E_all = np.vstack(embs) if embs else np.zeros((0, 512), dtype=np.float32)
            sims_all = E_all @ T.numpy().T

        except (RuntimeError, MemoryError, ValueError, OSError) as err:
            use_clip = False
            print("视觉推理失败，回退轻量模式",type(err).__name__,flush=True)

    hall_keys = list(HALL_META.keys())
    hall_to_anchors = defaultdict(list)
    for ai, ak in enumerate(anchor_keys):
        hall_to_anchors[ANCHOR_TO_HALL[ak]].append(ai)

    KW_HINTS = [
        ("food",          ["美食", "吃", "火锅", "烧烤", "拉面", "餐厅", "咖啡", "甜品", "小吃", "food", "ramen", "dinner", "cafe"]),
        ("portrait",      ["人像", "人物", "合影", "自拍", "写真", "朋友", "家人", "portrait", "selfie", "people"]),
        ("culture",       ["博物馆", "美术馆", "古迹", "寺庙", "故宫", "展", "演出", "灯会", "烟花", "文物", "culture", "museum", "temple"]),
        ("wildlife",      ["动物", "猫", "狗", "鹿", "熊猫", "鱼", "鸟", "海鸥", "zoo", "animal", "cat", "dog", "deer", "wildlife"]),
        ("stay_keepsake", ["酒店", "民宿", "客栈", "泳池", "露营", "帐篷", "机票", "登机", "门票", "纪念品", "hotel", "resort", "camp", "ticket"]),
        ("screen_doc",    ["截图", "screenshot", "screen_", "小票", "账单", "文档"]),
    ]

    TEMP = 52.0
    for idx, it in enumerate(valid_items):
        p_jpg = preview_map[it["uid"]]
        if use_clip and sims_all is not None:
            s_vec = sims_all[idx]
            anchor_scores = np.zeros(len(anchor_keys), dtype=np.float32)
            for ai, (s0, s1) in enumerate(prompt_slices):
                sub = np.sort(s_vec[s0:s1])[::-1]
                anchor_scores[ai] = float(sub[:2].mean()) if len(sub) >= 2 else float(sub[0])

            hall_logits = np.array([max(anchor_scores[ai] for ai in hall_to_anchors[hk]) for hk in hall_keys], dtype=np.float32)
            hall_logits[hall_keys.index("low_quality")] -= 0.038
            hall_logits[hall_keys.index("sensitive_id")] -= 0.020
            hall_logits[hall_keys.index("screen_doc")] -= 0.008
            hall_logits[hall_keys.index("wildlife")] -= 0.014
            hall_logits[hall_keys.index("stay_keepsake")] -= 0.012
            hall_logits[hall_keys.index("culture")] -= 0.010

            exps = np.exp((hall_logits - hall_logits.max()) * TEMP)
            probs = exps / exps.sum()
            p_map = {hk: float(probs[j]) for j, hk in enumerate(hall_keys)}
            order = np.argsort(-probs)
            top1_h = hall_keys[order[0]]
            top1_p = float(probs[order[0]])
            top2_h = hall_keys[order[1]]
            top2_p = float(probs[order[1]])
            best_anchor = anchor_keys[max(hall_to_anchors[top1_h], key=lambda ai: anchor_scores[ai])]
        else:
            # 轻量快速模式：基于路径/文件名语义 + 画质指标 + 可选人脸检测做初分，开放给策展台或 Agent 视觉复核
            rel_low = (it.get("rel") or it.get("rel_path") or it.get("name") or "").lower()
            top1_h, top1_p, top2_h, top2_p = "scenery", 0.68, "culture", 0.20
            for hk, kws in KW_HINTS:
                if any(kw in rel_low for kw in kws):
                    top1_h, top1_p, top2_h, top2_p = hk, 0.84, "scenery", 0.12
                    break
            if it["luma"] < 14 and it["sharpness"] < 12:
                top1_h, top1_p = "low_quality", 0.85
            p_map = {hk: (top1_p if hk == top1_h else (top2_p if hk == top2_h else 0.02)) for hk in hall_keys}
            best_anchor = "light_heuristic"

        fc, max_fr = 0, 0.0
        if face_det is not None:
            arr = cv2.imdecode(np.fromfile(p_jpg, dtype=np.uint8), cv2.IMREAD_COLOR)
            if arr is not None:
                sh, sw = arr.shape[:2]
                face_det.setInputSize((sw, sh))
                _, faces = face_det.detect(arr)
                if faces is not None and len(faces) > 0:
                    fc = len(faces)
                    max_fr = max((float(f[2]) * float(f[3])) / float(sw * sh) for f in faces)
        it["face_count"] = fc
        it["max_face_ratio"] = round(max_fr, 4)

        sigs = []

        # 人像强信号校准
        if fc >= 1 and (max_fr >= 0.014 or (max_fr >= 0.0045 and p_map["portrait"] >= 0.14)):
            if top1_h != "portrait":
                if top1_h == "food" and p_map["food"] > 0.72 and max_fr < 0.035:
                    sigs.append("餐桌背景人像")
                else:
                    top2_h, top2_p = top1_h, top1_p
                    top1_h = "portrait"
                    top1_p = max(p_map["portrait"], min(0.94, 0.62 + max_fr * 6.0))
                    best_anchor = "portrait_group" if fc >= 2 else "portrait_solo"
                    sigs.append("人脸锁定")

        # 无脸弱人像仅进复勘池，不强杀背影旅拍
        if fc == 0 and top1_h == "portrait" and top1_p < 0.72 and top2_h in ("scenery", "culture", "wildlife"):
            sigs.append("无脸待复勘")

        # 按需触发文字 OCR 核验截图/小票/票据/隐私证件
        if top1_h in ("screen_doc", "sensitive_id", "stay_keepsake") or p_map["screen_doc"] > 0.15:
            txt_ocr = run_ocr(p_jpg).lower()
            if txt_ocr:
                priv_h = [k for k in OCR_PRIVACY_KW if k.lower() in txt_ocr]
                tkt_h = [k for k in OCR_TICKET_KW if k.lower() in txt_ocr]
                doc_h = [k for k in OCR_DOC_KW if k.lower() in txt_ocr]
                if priv_h:
                    top1_h, top1_p = "sensitive_id", max(top1_p, 0.92)
                    it["ocr_hits"] = priv_h
                    sigs.append("证件文字命中")
                elif tkt_h:
                    top1_h, top1_p = "stay_keepsake", max(top1_p, 0.88)
                    it["ocr_hits"] = tkt_h
                    sigs.append("票证印记命中")
                elif doc_h:
                    top1_h, top1_p = "screen_doc", max(top1_p, 0.90)
                    it["ocr_hits"] = doc_h
                    sigs.append("文档截图命中")

        # 客观画质底线（仅极暗极糊归偏暗较糊，保护夜景灯会）
        if it["sharpness"] < 14.0 and it["std"] < 18.0 and it["luma"] < 28.0:
            top1_h, top1_p = "low_quality", 0.88
            sigs.append("极暗虚焦")
        elif top1_h == "low_quality" and it["sharpness"] >= 30.0:
            top1_h, top1_p = top2_h, top2_p
            sigs.append("夜景护航")

        margin = top1_p - top2_p
        needs_desk = (
            top1_p < 0.64
            or margin < 0.20
            or top1_h in ("sensitive_id", "screen_doc", "low_quality")
            or "夜景护航" in sigs
            or "无脸待复勘" in sigs
            or (fc >= 1 and top1_h != "portrait" and max_fr >= 0.008)
        )

        it["hall"] = top1_h
        it["anchor"] = best_anchor
        it["conf"] = round(top1_p, 3)
        it["runner_up"] = top2_h
        it["runner_up_p"] = round(top2_p, 3)
        it["needs_desk"] = bool(needs_desk or not use_clip)
        it["signal_tags"] = " / ".join(sigs)
        it["curation_score"] = compute_curation_score(it)
        it["curator_note"] = (
            f"初定「{HALL_META[top1_h]['cn']}」({top1_p*100:.0f}%)"
            + (f" · 备选「{HALL_META[top2_h]['cn']}」({top2_p*100:.0f}%)" if margin < 0.35 else "")
            + (f" · 检出人脸 {fc} 处" if fc else "")
        )

    # 同景备选帧严格对齐主展品（Hero）的复勘状态，避免孤儿待勘帧
    by_uid = {it["uid"]: it for it in items}
    for it in items:
        if it["exact_dup_of"]:
            lead = by_uid[it["exact_dup_of"]]
            it["hall"] = lead["hall"]
            it["is_hero"] = False
            it["hero_uid"] = lead["uid"]
            it["cluster_id"] = lead["cluster_id"] or f"DUP-{lead['uid']}"
            it["needs_desk"] = lead["needs_desk"]
            it["thumb_rel"] = lead["thumb_rel"]
            it["curation_score"] = max(10, lead["curation_score"] - 5)
            it["curator_note"] = f"与主展品 #{lead['uid']} 字节完全一致，已折叠"
        elif not it["is_hero"] and it["hero_uid"] in by_uid:
            hero = by_uid[it["hero_uid"]]
            it["needs_desk"] = hero["needs_desk"]
        it["tier"] = assign_tier(it)

    print(f"[4/5] 策展视觉推理与四维评分完成 ({time.time()-t0:.1f}s)", flush=True)

    # ---------- 4. 导出馆藏索引表 collection_index.csv + 展板拼样 ----------
    csv_path = os.path.join(args.out, "collection_index.csv")
    fields = [
        "uid", "rel_path", "hall", "hall_cn", "tier", "curation_score",
        "is_hero", "cluster_id", "cluster_size", "hero_uid", "media_type",
        "confidence", "runner_up", "runner_up_p", "needs_desk",
        "date", "device", "focal", "fnum", "shutter", "iso", "lat", "lng",
        "sharpness", "face_count", "max_face_ratio", "thumb_rel", "signal_tags", "curator_note", "source_dir", "sha256"
    ]
    with open(csv_path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(fields)
        for it in items:
            w.writerow([
                it["uid"], it["rel"], it["hall"], HALL_META[it["hall"]]["cn"], it["tier"], it["curation_score"],
                int(it["is_hero"]), it["cluster_id"], it["cluster_size"], it["hero_uid"], it["kind"],
                it["conf"], it["runner_up"], it["runner_up_p"], int(it["needs_desk"]),
                it["date"], it["device"], it["focal"], it["fnum"], it["shutter"], it["iso"],
                it["lat"] or "", it["lng"] or "", it["sharpness"], it["face_count"], it["max_face_ratio"],
                it["thumb_rel"], it["signal_tags"], it["curator_note"], it["source_dir"], it["sha256"]
            ])

    b_size = max(6, min(30, int(args.board_size)))
    b_cols = 4 if b_size <= 16 else 5
    desk_queue = [x for x in valid_items if x["needs_desk"] and x["is_hero"]]
    desk_boards = build_proofboards(desk_queue, preview_map, board_dir, "desk", "策展人复勘展板（B 级待定展品）", per_board=b_size, cols=b_cols)

    # 展厅定标检验拼样：从各展厅已直通高分展品中随机抽检，校验主展厅纯度
    rng = random.Random(20261225)
    calib_samples = []
    for hk in hall_keys:
        pool = [x for x in valid_items if x["hall"] == hk and not x["needs_desk"] and x["conf"] >= 0.72 and x["is_hero"]]
        if pool:
            calib_samples.extend(rng.sample(pool, min(5, len(pool))))
    calib_boards = build_proofboards(calib_samples, preview_map, board_dir, "calibration", "展厅定标检验拼样", per_board=b_size, cols=b_cols)

    state = {
        "input": args.input,
        "engine": "openclip" if use_clip else "light",
        "scanned": len(items) + len(rejected),
        "skipped": len(rejected),
        "total_assets": len(items),
        "photo_count": sum(1 for x in items if x["kind"] == "image"),
        "video_count": sum(1 for x in items if x["kind"] == "video"),
        "exact_duplicates": exact_dups,
        "moment_clusters": cid_seq,
        "folded_alternates": folded_alts + exact_dups,
        "cross_date_copies": cross_date_copies,
        "tier_counts": dict(Counter(x["tier"] for x in items)),
        "hall_counts_all": dict(Counter(x["hall"] for x in items)),
        "hall_counts_hero": dict(Counter(x["hall"] for x in items if x["is_hero"])),
        "desk_queue_count": len(desk_queue),
        "desk_proofboards": desk_boards,
        "calibration_count": len(calib_samples),
        "calibration_proofboards": calib_boards,
        "elapsed_sec": round(time.time() - t0, 2),
    }
    state_path = os.path.join(args.out, "curator_state.json")
    with open(state_path, "w", encoding="utf-8") as f:
        json.dump(state, f, ensure_ascii=False, indent=2)

    print(f"[5/5] 策展初勘完成！总计 {len(items)} 件 | 主展品 {sum(1 for x in items if x['is_hero'])} 件 | 复勘展板 {len(desk_boards)} 张 ({len(desk_queue)} 件) | 用时 {state['elapsed_sec']}s", flush=True)
    print(json.dumps({k: v for k, v in state.items() if not k.endswith("proofboards")}, ensure_ascii=False, indent=2))
    if use_clip and not any(it["is_hero"] and it["kind"]=="image"
                            and HALL_META[it["hall"]]["exhibitable"] for it in items):
        raise SystemExit("模型未筛到可展出的照片，可能全是截图、证件或误判。请先检查 work/collection_index.csv。确认可展示后，用 --new --vision light 重试。")


if __name__ == "__main__":
    main()

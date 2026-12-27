"""Local handoff between the indexer and the host assistant's vision tool."""
import csv
import hashlib
import json
import os
import secrets
import subprocess
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from curator_index import HALL_META, sha256_file
from video_highlights import probe_video

CATEGORIES = {k for k, item in HALL_META.items() if item['exhibitable']}


def write_json(path, data):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf8')
    os.replace(tmp, path)


def rows_at(work):
    with (work/'collection_index.csv').open(encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))


def source_path(src, row):
    path = (src/row['rel_path']).resolve()
    if not path.is_relative_to(src) or not path.is_file():
        raise ValueError('原文件已变动，请用 --new 重新扫描')
    return path


def sample(path, ratio, duration):
    cmd = ['ffmpeg', '-nostdin', '-v', 'error', '-ss', str(round(duration*ratio, 3)),
           '-i', str(path), '-frames:v', '1', '-vf', 'scale=384:256:force_original_aspect_ratio=decrease',
           '-f', 'image2pipe', '-vcodec', 'mjpeg', '-']
    raw = subprocess.check_output(cmd, timeout=25, stderr=subprocess.DEVNULL)
    with Image.open(BytesIO(raw)) as img:
        return img.convert('RGB')


def paste(canvas, picture, x, y):
    picture.thumbnail((378, 248))
    canvas.paste(picture, (x+(384-picture.width)//2, y+(252-picture.height)//2))


def make_boards(src, work, skip_videos):
    dest = work/'review'
    dest.mkdir(exist_ok=True)
    entries = [r for r in rows_at(work) if r['is_hero']=='1']
    pages = []
    try:
        font = ImageFont.truetype("arial.ttf",22)
    except OSError:
        try:
            font = ImageFont.load_default(size=22)
        except TypeError:
            font = ImageFont.load_default()
    for video, per_page in [(False,12),(True,4)]:
        pool = [r for r in entries if (r['media_type']=='video') == video]
        for offset in range(0,len(pool),per_page):
            chunk = pool[offset:offset+per_page]
            name = 'page-%04d' % (len(pages)+1)
            canvas = Image.new('RGB',(1152, 288*(len(chunk) if video else (len(chunk)+2)//3)), '#172331')
            draw = ImageDraw.Draw(canvas)
            ids = {}
            for i, row in enumerate(chunk):
                uid = row['uid']
                x,y = (0,i*288) if video else ((i%3)*384,(i//3)*288)
                with Image.open(work/'.previews'/(uid+'.jpg')) as img:
                    pictures = [img.convert('RGB')]
                if video:
                    try:
                        path = source_path(src,row)
                        duration = probe_video(path)[2]
                        pictures = [sample(path,t,duration) for t in (.15,.5,.85)]
                    except (OSError, subprocess.SubprocessError, ValueError, IndexError):
                        pass
                for n, pic in enumerate(pictures):
                    paste(canvas,pic,x+384*n,y)
                count = len(pictures)
                label = ('Video ' if video else 'Photo ') + uid
                if video:
                    label += '   (15% / 50% / 85%)' if count==3 else '   (single preview)'
                draw.text((x+12,y+253),label, fill='white',font=font)
                ids[uid] = count
            canvas.save(dest/(name+'.jpg'),quality=90)
            batch = secrets.token_hex(10)
            answer = name+'.json'
            write_json(dest/answer, dict(batch=batch,items={uid:None for uid in ids}))
            pages.append(dict(board=name+'.jpg', answer=answer, batch=batch, frames=ids))
    manifest = dict(pages=pages, skip_videos=skip_videos, count=len(entries),
                    index=hashlib.sha256((work/'collection_index.csv').read_bytes()).hexdigest())
    write_json(dest/'manifest.json', manifest)
    print(json.dumps(dict(status='awaiting_review', manifest=str(dest/'manifest.json'),
                          pages=len(pages), candidates=len(entries), out=str(work.parent)),ensure_ascii=False),flush=True)


def unique(pairs):
    obj = dict(pairs)
    if len(obj)!=len(pairs):
        raise ValueError('审片 JSON 含重复字段或编号')
    return obj


def apply_review(src, work, allow_partial):
    dest = work/'review'
    manifest = json.loads((dest/'manifest.json').read_text(encoding='utf8'))
    if manifest['index'] != hashlib.sha256((work/'collection_index.csv').read_bytes()).hexdigest():
        raise ValueError('索引已变动，请新建展馆')
    results = {}
    missing = []
    for idx,page in enumerate(manifest['pages'],1):
        data = json.loads((dest/('page-%04d.json'%idx)).read_text(encoding='utf-8-sig'),object_pairs_hook=unique)
        if (not isinstance(data,dict) or data.get('batch')!=page['batch'] or
                not isinstance(data.get('items'),dict) or set(data['items'])!=set(page['frames'])):
            raise ValueError(f'第 {idx} 页批次或编号不符，请保留全部编号')
        for uid,value in data['items'].items():
            if value is None:
                missing.append(uid)
                continue
            if not isinstance(value,str) or value not in CATEGORIES | {'skip','unsure'} | {k+'+' for k in CATEGORIES}:
                raise ValueError(f'编号 {uid} 的分类无效')
            results[uid]=value
    if missing and not allow_partial:
        raise ValueError(f'还有 {len(missing)} 项未审阅，包括 {missing[:5]}。补齐后再继续。')
    rows=rows_at(work)
    if set(results) | set(missing) != {r['uid'] for r in rows if r['is_hero']=='1'}:
        raise ValueError('候选编号与本馆不匹配')
    for row in rows:
        if sha256_file(source_path(src,row)) != row['sha256']:
            raise ValueError('原件有变动，未应用旧结果。请用 --new 重新扫描。')
        uid=row['uid']
        label=results.get(uid)
        if not label or label=='unsure':
            continue
        hall=label.rstrip('+') if label!='skip' else 'daily_misc'
        row.update(hall=hall, hall_cn=HALL_META[hall]['cn'], tier='X' if label=='skip' else 'A',
                   needs_desk='0',curator_note='宿主看图复核',confidence='',runner_up='',runner_up_p='')
        if label.endswith('+'):
            row['curation_score']=str(min(100,int(row['curation_score'])+25))
    by_id = {r['uid']: r for r in rows}
    for row in rows:
        if row['is_hero']=='0':
            hero = by_id.get(row['hero_uid'])
            if hero and hero['uid'] in results and results[hero['uid']]!='unsure':
                row.update(hall=hero['hall'], hall_cn=hero['hall_cn'],
                           curator_note='沿用同组代表图分类，未单独审阅', needs_desk='1')
    if not any(r['media_type']=='image' and r['is_hero']=='1' and r['hall'] in CATEGORIES for r in rows):
        raise ValueError('没有可展出的照片。请检查复核结果后再试。')
    tmp=work/'collection_final.tmp'
    with tmp.open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)
    os.replace(tmp,work/'collection_final.csv')
    counts=dict(mode='host' if results else 'light',reviewed=len(results),unseen=len(missing),
                uncertain=sum(x=='unsure' for x in results.values()),
                excluded=sum(x=='skip' for x in results.values()))
    write_json(dest/'summary.json',counts)
    print(json.dumps(counts),flush=True)
    return manifest['skip_videos']

if __name__ == '__main__':
    import sys
    src, work = map(Path, sys.argv[1:3])
    try:
        if sys.argv[3] == 'prepare':
            make_boards(src, work, '--skip-videos' in sys.argv)
        elif sys.argv[3] == 'finish':
            apply_review(src, work, '--allow-partial' in sys.argv)
        else:
            raise ValueError('unknown phase')
    except (OSError, ValueError, TypeError, KeyError) as exc:
        sys.exit(str(exc))

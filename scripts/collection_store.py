"""One private master catalogue. Only exhibited items feed the visitor views."""
import csv, json, os, secrets, hashlib, tempfile
from pathlib import Path
from collections import Counter
from PIL import Image, ImageOps
from functools import lru_cache
from io import BytesIO
from build_museum import HALL_META, encode_b64_jpeg, save_web_jpeg, clean_label, geo

@lru_cache(maxsize=4)
def preview_jpeg(path, modified):
    # Keep only a few recent previews in memory. Never send camera metadata.
    with Image.open(path) as original:
        image=ImageOps.exif_transpose(original).convert("RGB")
        image.thumbnail((2048,2048),Image.Resampling.LANCZOS)
        image.info.clear()
        buf=BytesIO()
        image.save(buf,format="JPEG",quality=93,subsampling=0)
        return buf.getvalue()

def read_data(path):
    return json.JSONDecoder().raw_decode(Path(path).read_text(encoding="utf-8").split("window.TRAVEL_DATA =",1)[1].strip())[0]

def write_data(path,d):
    path=Path(path)
    tmp=path.with_suffix('.'+secrets.token_hex(6)+'.tmp')
    tmp.write_text("window.TRAVEL_DATA = "+json.dumps(d,ensure_ascii=False,separators=(',',':'))+";\n",encoding='utf8')
    os.replace(tmp,path)

def photos(d):
    return {str(p['id']):p for p in [*[p for c in d["cities"] for p in c['photos']],*d['photos']]}

def init(work, museum, d, mapping=None, treasure=None):
    work=Path(work)
    items=photos(d)
    rows=list(csv.DictReader((work/'collection_final.csv').open(encoding='utf-8-sig')))
    ids={v:k for k,v in (mapping or {}).items() if k in items}
    labels={str(p['id']):p for p in d['gallery']}
    for i,p in items.items():
        p.setdefault('hall','scenery')
        if i in labels: p.update(label=labels[i]['label'])
    if mapping:
        ids.update({i.replace("c",""):i for i in items if i.startswith("c")})
    d['photos']=list(items.values())
    d['stats']['duplicates']=sum(r['is_hero']=='0' for r in rows)
    d['stats']['scanned']=len(rows)
    d['stats']['total']=sum(r['media_type']=='image' for r in rows)
    d['stats']['selected']=len(items)
    d['holder']=d.get('holder') or '旅行者'
    d['treasure']=treasure
    d['revision']=secrets.token_hex(10)
    d['mapping']=ids
    d['studioVersion']=4
    d['museumId']=secrets.token_hex(8)
    write_data(work/'original.js', d)
    d.pop('mapping')
    write_data(Path(museum)/'data.js',d)

class Collection:
    def __init__(self,work,museum,source):
        self.work,self.museum,self.source=map(lambda p:Path(p).resolve(),[work,museum,source])
        self.path=self.museum/'data.js'
        self.original=read_data(self.work/'original.js')
        self.base=photos(self.original)
        mapping=self.original.get('mapping',{})
        self.rows={}
        self.photo_rows={}
        self.vbase={v['id']:v for v in self.original['videos']}
        self.private=self.work/('library-'+hashlib.sha256(str(self.museum).encode()).hexdigest()[:14])
        self.private.mkdir(exist_ok=True)
        self.extra={p.stem:json.loads(p.read_text(encoding="utf8")) for p in self.private.glob('*.json')}
        video_ids={v.get('uid'):i for i,v in self.vbase.items()}
        names={v.get('source'):i for i,v in self.vbase.items()}
        for r in csv.DictReader((self.work/'collection_final.csv').open(encoding='utf-8-sig')):
            uid=r['uid']
            key=mapping.get(uid,'new'+uid) if mapping else uid
            if r['media_type']=='image':
                self.photo_rows[key]=r
            if r['hall'] not in HALL_META or r.get('cluster_id','').startswith('DUP-'): continue
            if r['media_type']=='video':
                key=video_ids.get(uid) or names.get(Path(r['rel_path']).name,'vid'+uid)
            self.rows[key]=r
        self.token=secrets.token_urlsafe(24)

    def media(self,path,i,video,place=''):
        info=dict(id=i,hall='scenery',date='日期待确认',place=place,band='sea',curationScore=94,year=None)
        if video:
            from video_highlights import extract_highlight
            rel='assets/videos/'+i
            (self.museum/'assets/videos').mkdir(parents=True,exist_ok=True)
            info.update(src=rel+'.mp4',poster=rel+'.jpg',label='旅行视频',wall=True,filter='video')
            meta=extract_highlight(str(path),str(self.museum/info['src']),str(self.museum/info['poster']))
            if not meta: raise ValueError('视频无法读取或短于 1 秒')
            info.update(meta)
        else:
            rel='assets/photos/'+i+'.jpg'
            w,h=save_web_jpeg(str(path),str(self.museum/rel),max_side=2048,quality=93)
            info.update(photo=rel,label='旅行照片',thumb=encode_b64_jpeg(str(self.museum/rel),max_side=360,quality=76),w=w,h=h)
        tmp=self.private/(i+'.tmp')
        tmp.write_text(json.dumps(info),encoding='utf8')
        os.replace(tmp,self.private/(i+'.json'))
        self.extra[i]=info
        return info

    def upload(self,stream,length,suffix):
        video=suffix in ('mp4','mov','m4v','webm','mkv')
        if not video and suffix not in ('jpg','jpeg','heic','heif','png','webp'): raise ValueError('请选择照片或视频')
        if not 0<length<=512*1024**2: raise ValueError('每个文件须小于 512 MB')
        i=('v' if video else 'p')+secrets.token_hex(9)
        with tempfile.TemporaryDirectory(dir=self.private) as td:
            f=Path(td)/('in.'+suffix)
            with f.open('wb') as sink:
                while length:
                    buf=stream.read(min(length,1024*1024))
                    if not buf: raise ValueError("传输中断")
                    length-=len(buf)
                    sink.write(buf)
            self.media(f,i,video)
        return dict(ok=True,item=next(v for v in self.list()['items'] if v['id']==i))

    def list(self):
        d=read_data(self.path)
        active=photos(d)
        active.update({v['id']:v for v in d['videos']})
        hidden=set(d.get("hidden",[]))
        review=d.get('review',{})
        out=[]
        for i in dict.fromkeys([*active,*self.base,*self.vbase,*self.rows,*self.extra]):
            p=active.get(i) or self.base.get(i) or self.vbase.get(i) or self.extra.get(i,{})
            r=self.rows.get(i,{})
            uid=Path(r.get('thumb_rel') or r.get('uid') or '').stem
            hall=review.get(i,p.get('hall') or r.get('hall'))
            thumb='/previews/'+uid+'.jpg' if uid else p.get('thumb') or p.get('poster')
            name=p.get('label') or clean_label(r.get('rel_path',''),'旅途',hall)
            place=p.get('place','')
            if not place and r.get('lat') and r.get('lng'):
                city=geo.nearest_city(float(r['lat']),float(r['lng']),max_km=40)
                if city: place=city['name']
            out.append(dict(id=i,video=bool(p.get('poster') or r.get('media_type')=='video'),
                            src=p.get('src') if p.get('poster') else None,cluster=r.get('cluster_id',''),city=d.get('placements',{}).get(i,next((c['id'] for c in d['cities'] if i in c.get('videos',[]) or any(ph['id']==i for ph in c['photos'])),'')),
                            must=i in d.get('must',[]),label=name,hall=hall,thumb=thumb,place=place,
                            date=p.get('date') or r.get('date') or '日期待确认',
                            duplicates=max(0,int(r.get('cluster_size') or 1)-1),
                            status='on' if i in active else 'off' if i in hidden else 'pool',
                            check=r.get('needs_desk')=='1' and i not in review))
        return dict(token=self.token,cities={**{c['id']:c['name'] for c in self.original['cities']},**{row[0]:row[1] for row in geo.CITIES}},revision=d['revision'],items=out,treasure=d.get('treasure'))

    def portraits(self):
        """The full classified image library, independent of the exhibition shortlist."""
        d=read_data(self.path)
        active=photos(d)
        items=[]
        for i in dict.fromkeys([*self.photo_rows,*self.extra,*active]):
            r=self.photo_rows.get(i,{})
            pic=active.get(i) or self.extra.get(i) or self.base.get(i,{})
            if not r and not pic.get('photo'):continue
            file=Path(r.get('rel_path','')).name
            hall=d.get('review',{}).get(i) or r.get('hall') or pic.get('hall','other')
            place=pic.get('place','')
            if not place and r.get('lat') and r.get('lng'):
                city=geo.nearest_city(float(r['lat']),float(r['lng']),max_km=40)
                if city: place=city['name']
            uid=Path(r.get('thumb_rel') or r.get('uid') or '').stem
            thumb='/previews/'+uid+'.jpg' if uid else pic['photo']
            items.append(dict(id=i,hall=hall,thumb=thumb,place=place,filename=file,
                              date=pic.get('date') or r.get('date') or '日期待确认',
                              label=pic.get('label') or clean_label(file,place or '旅行',hall)))
        items.sort(key=lambda x:x['date'],reverse=True)
        return dict(token=self.token,revision=d['revision'],items=items)

    def preview(self,i):
        row=self.photo_rows.get(i)
        if row:
            root=self.source
            path=(root/row['rel_path']).resolve()
        else:
            pic=self.extra.get(i) or self.base.get(i)
            if not pic or not pic.get('photo'): raise ValueError('没有这张照片')
            root=self.museum
            path=(root/pic['photo']).resolve()
        if not path.is_relative_to(root) or not path.is_file():raise ValueError('找不到原图')
        return preview_jpeg(path,path.stat().st_mtime_ns)

    def portrait_picture(self,d,i):
        pic=photos(d).get(i) or self.extra.get(i) or self.base.get(i)
        if i not in self.photo_rows:
            if pic and pic.get('photo') and (self.museum/pic['photo']).is_file():return pic
            raise ValueError('请选择本地相册里的照片')
        try:
            raw=self.preview(i)
        except (OSError,ValueError):
            if pic and pic.get('photo') and (self.museum/pic['photo']).is_file():return pic
            raise ValueError('找不到可读取的原图，请从电脑添加这张照片')
        rel='assets/portraits/'+hashlib.sha256(raw).hexdigest()[:24]+'.jpg'
        target=self.museum/rel
        if not target.is_file():
            target.parent.mkdir(exist_ok=True,parents=True)
            tmp=target.with_suffix('.'+secrets.token_hex(6)+'.tmp')
            tmp.write_bytes(raw)
            os.replace(tmp,target)
        return dict(id=i,photo=rel,label=(pic or {}).get('label','旅行留影'),date=self.photo_rows[i].get('date',''))

    def add(self,i):
        r=self.rows[i]
        src=(self.source/r['rel_path']).resolve()
        if not src.is_relative_to(self.source) or not src.is_file(): raise ValueError('找不到这张照片的原图，请检查照片目录')
        rel=f"assets/photos/{i}.jpg"
        f=self.museum/rel
        w,h=save_web_jpeg(str(src),str(f),max_side=1600,quality=85)
        ci=geo.match_place_from_text(r['rel_path'])
        if r.get('lat') and r.get('lng'):
            ci=geo.nearest_city(float(r['lat']),float(r['lng'])) or ci
        if not ci and r.get('date'):
            matching=[c for c in self.original['cities'] if any(p.get('date')==r['date'] for p in c['photos'])]
            if len(matching)==1: ci=matching[0]
        date=r.get("date") or "日期待确认"
        place=ci['name'] if ci else "旅途记忆"
        p=dict(id=i,photo=rel,thumb=encode_b64_jpeg(str(f),max_side=360,quality=76),
               w=w,h=h,place=place,hall=r['hall'],band='sea',date=date,device=r.get('device'),
               year=int(date[:4]) if date[:4].isdigit() else None,
               label=clean_label(r['rel_path'],place,r['hall']),curationScore=90)
        return p,ci

    def set_portrait(self,d,picture):
        src=picture['photo']
        thumb=encode_b64_jpeg(str(self.museum/src),max_side=720,quality=88)
        avatar=dict(id=picture['id'],src=src,data=thumb,label=picture.get('label',''),date=picture.get('date',''))
        d['avatars']=[avatar]
        d['passportPhotoId']=picture['id']

    def save(self,payload):
        current=read_data(self.path)
        if current['revision']!=payload['revision']: raise ValueError("展馆已更新，请刷新后重新选择")
        # 护照单独提交，仅更新当前展馆的留影，避免重建整个相册。
        if payload.get('action')=='passport':
            pic=self.portrait_picture(current,payload.get('photoId'))
            self.set_portrait(current,pic)
            current['revision']=secrets.token_hex(10)
            write_data(self.path,current)
            return dict(ok=True,revision=current['revision'],portrait=current['avatars'][0])
        changes=payload['changes']
        entries={v['id']:v for v in self.list()['items']}
        for i,edit in changes.items():
            if i not in entries or edit['hall'] not in HALL_META or edit['status'] not in ('on','off','pool'):
                raise ValueError("无效选片，请刷新")
            entries[i].update(status=edit['status'],hall=edit['hall'])
        locations={c['id']:c for c in self.original['cities']}
        for cid,name,en,country,lat,lng,_ in geo.CITIES:
            locations.setdefault(cid,dict(id=cid,name=name,en=en,country=country,lat=lat,lng=lng,intl=country!='CN'))
        places=dict(current.get('placements',{}))
        for i,ch in changes.items():
            if 'city' in ch:
                if ch['city'] not in locations: raise ValueError("请选择列表内的城市")
                places[i]=ch['city']
            if 'must' in ch: entries[i]['must']=bool(ch['must'])
        chosen=[k for k,v in entries.items() if v['status']=='on' and not v['video']]
        videos=[k for k,v in entries.items() if v['status']=='on' and v['video']]
        if not chosen: raise ValueError('请至少保留一张展出的照片')
        if sum(v.get("must",False) for v in entries.values() if v["status"]=="on")>8:
            raise ValueError("必入镜头最多 8 件，更多请在存视频中选「每件都出现」")
        t=payload.get('treasure')
        if t:
            if t['id'] not in chosen: raise ValueError('镇馆之宝需要在展')
            t={k:str(t.get(k,'')).strip()[:n] for k,n in [('id',32),('title',22),('note',64),('stamp',6)]}
            if not t['title']: t['title']=entries[t['id']]['label']
        d=read_data(self.work/'original.js')
        d.pop('mapping',None)
        d.update(revision=secrets.token_hex(10),treasure=t,
                 hidden=[i for i,v in entries.items() if v['status']=='off'],
                 review={**current.get('review',{}),**{i:v['hall'] for i,v in changes.items()}})
        d.update(placements=places,must=[i for i in chosen+videos if entries[i]['must']])
        ps=photos(d)
        ps.update({i:dict(self.extra[i]) for i in chosen if i in self.extra})
        d['videos']=[]
        for i in videos:
            v=self.vbase.get(i) or self.extra.get(i)
            if not v:
                path=(self.source/self.rows[i]['rel_path']).resolve()
                if not path.is_relative_to(self.source) or not path.is_file(): raise ValueError('请检查视频源目录')
                v=self.media(path,i,True,entries[i]['place'])
                v['date']=entries[i]['date']
            d['videos'].append(dict(v,hall=entries[i]['hall']))
        for i in chosen:
            if i not in ps:
                p,ci=self.add(i)
                ps[i]=p
                if ci:
                    city=next((c for c in d['cities'] if c['id']==ci['id'] or c['name']==ci['name']),None)
                    if not city:
                        city=dict(ci,years=str(p['year'] or '待确认'),yearsShort=str(p['year'] or '  ')[2:],photos=[],videos=[],note='')
                        d['cities'].append(city)
                    city['photos'].append(p)
            p=ps[i]
            p['filter']=p['hall']=entries[i]['hall']
            if i in changes and i in self.rows and i not in self.base:
                p['label']=clean_label(self.rows[i]['rel_path'],p['place'],p['hall'])
        d['photos']=[ps[i] for i in chosen]
        for i in chosen:
            p=ps[i]
            if i in self.rows and i in d['review']:
                old=self.base.get(i,{}).get('hall',self.rows[i]['hall'])
                if old!=p['hall'] and p['label']==clean_label(self.rows[i]['rel_path'],p['place'],old):
                    p['label']=clean_label(self.rows[i]['rel_path'],p['place'],p['hall'])
        for item in d['photos']+d['videos']:
            i=item['id']
            target=places.get(i)
            if not target and i in self.extra:
                target=next((c['id'] for c in d['cities'] if c['name']==item['place']),None)
            if not target: continue
            city=next((c for c in d['cities'] if c['id']==target),None)
            if not city:
                city=dict(locations[target],photos=[],videos=[],years='旅行记忆',yearsShort='',note='')
                d['cities'].append(city)
            item['place']=city['name']
            if i in videos:
                item['cityId']=target
                if i not in city['videos']: city['videos'].append(i)
            elif not any(q['id']==i for q in city['photos']): city['photos'].append(item)
        for city in d['cities']:
            cid=city['id']
            city['videos']=[i for i in city.get('videos',[]) if i in videos and places.get(i,cid)==cid]
            city['photos']=[q for q in city['photos'] if places.get(q['id'],cid)==cid]
            city['photos']=[ps[p['id']] for p in city['photos'] if p['id'] in chosen]
            city['photoCount']=len(city['photos'])
        d['cities']=[c for c in d['cities'] if c['photos'] or c.get('videos')]
        d['route']=[c['id'] for c in d['cities'] if c['id']!='journey']
        d['stamps']=[s for s in d['stamps'] if any(s.get('id')==c['id'] or s['cn']==c['name'].split('·')[-1][:4] for c in d['cities'])]
        for c in d['cities']:
            if len(d['stamps'])>=8:break
            if c['id']!='journey' and not any(s.get('id')==c['id'] for s in d['stamps']):
                d['stamps'].append(dict(id=c['id'],name=c['name'],cn=c['name'][:4],en=c['en'],year='',yr='',shape='ticket',icon='skyline',ink='#cf8268'))
        known=[c for c in d['cities'] if c['id']!='journey']
        if not known:
            d['cities']=[]
            d['footprint'].update(cityCount=0,countryCount=0,latSpan=0,north=None,south=None)
        if known:
            bylat=sorted(known,key=lambda c:c['lat'])
            f=d['footprint']
            f.update(cityCount=len(known),countryCount=len(set(c['country'] for c in known)),latSpan=round(bylat[-1]['lat']-bylat[0]['lat']))
            for k,c in [('north',bylat[-1]),('south',bylat[0])]:
                f[k]={v:c[v] for v in ('lat','lng','name')}
        previous=photos(current)
        recent=[i for i in changes if i in chosen and i not in previous]
        recent+= [i for i in current.get('added',[]) if i in chosen and i not in recent]
        d['added']=recent
        gallery={p['id']:p for p in d['gallery']}
        priority=recent+list(gallery)+([t['id']] if t else [])+[k for k in chosen if k not in self.base]
        order=list(dict.fromkeys(i for i in priority if i in chosen))
        if not order: order=chosen[:42]
        if len(order)>48:
            pinned=([t['id']] if t else [])+recent+[k for k in chosen if k not in self.base]
            keep=set(list(dict.fromkeys(pinned+order))[:48])
            order=[k for k in order if k in keep]
        d['galleryIds']=order
        d['gallery']=[dict(ps[i],gl=gallery.get(i,{}).get('gl') or encode_b64_jpeg(str(self.museum/ps[i]['photo']),max_side=960,quality=83)) for i in order]
        d['stats']['duplicates']=max(0,d['stats'].get('duplicates',0)-sum(r.get('is_hero')=='0' and k in chosen for k,r in self.rows.items()))
        d['stats'].setdefault('scanned',len(entries))
        d['stats']['scanned']+=sum(not k.startswith('vid') for k in self.extra)
        d['stats']['selected']=len(chosen)
        d['stats']['total']=sum(r['media_type']=='image' for r in csv.DictReader((self.work/'collection_final.csv').open(encoding='utf-8-sig')))
        d['stats']['total']+=sum(i.startswith('p') for i in self.extra)
        for dev in d['stats']['devices']:
            reps=[p for p in d['photos'] if p.get('device')==dev['name']][:3]
            dev.update(reps=reps,repIds=[p['id'] for p in reps],repSrc=[p['thumb'] for p in reps])
        d.setdefault("directorScript",{})["cities"]={cid:{**v,"beats":[k for k in v.get("beats",[]) if k in chosen or k in videos]} for cid,v in d.get("directorScript",{}).get("cities",{}).items() if cid in d['route']}
        d['avatars']=[a for a in d['avatars'] if a.get('id') in chosen]
        first=d['photos'][0]
        if not d['avatars']:
            d['avatars']=[dict(id=first['id'],src=first['photo'],data=encode_b64_jpeg(str(self.museum/first['photo']),max_side=420,quality=82))]
        portrait=current.get('passportPhotoId') or payload.get('portrait')
        if current.get('passportPhotoId') and current.get('avatars') and current['avatars'][0].get('id')==portrait:
            d['avatars']=[current['avatars'][0]]
            d['passportPhotoId']=portrait
        elif portrait in chosen:
            self.set_portrait(d,ps[portrait])
        else:
            d.pop('passportPhotoId',None)
        d['posterData']=encode_b64_jpeg(str(self.museum/first['photo']),max_side=1080,quality=84)
        d['compare']=dict(before=first,after=d['photos'][-1])
        write_data(self.path,d)
        return dict(ok=True,count=len(chosen),revision=d['revision'])


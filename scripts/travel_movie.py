"""Offline scored share cut. One pinned plan per job. Direct 360p, 30 fps."""
from pathlib import Path
import os,sys,time,hashlib,subprocess as sp,shutil,json,threading,secrets,io,base64,re,math,traceback
from functools import lru_cache
import numpy as np
from PIL import Image,ImageDraw,ImageFont,ImageOps

def dump(path,obj):
    tmp=path.with_suffix('.'+secrets.token_hex(6)+'.tmp')
    tmp.write_text(json.dumps(obj,ensure_ascii=False),encoding='utf8')
    for n in range(10):
        try:
            os.replace(tmp,path)
            return
        except PermissionError: time.sleep(.04)
    os.replace(tmp,path)

def load(path):
    return json.loads(path.read_text(encoding='utf8'))

def check(path,count,w,h,music=False):
    if not path.is_file(): return False
    try:
        args=['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height,codec_name,nb_frames,duration','-of','json',path]
        st=json.loads(sp.check_output(args,timeout=18))['streams'][0]
        if (st['width'],st['height'],st['codec_name'],int(st['nb_frames']))!=(w,h,'h264',count) or abs(float(st['duration'])-count/30)>.04:return False
        if music:
            data=json.loads(sp.check_output(['ffprobe','-v','error','-select_streams','a:0','-show_entries','stream=codec_name,duration','-of','json',path],timeout=18))['streams'][0]
            if data['codec_name']!='aac' or abs(float(data['duration'])-count/30)>.05:return False
        return sp.call(['ffmpeg','-v','error','-xerror','-i',path,'-f','null','-'],timeout=max(30,count//30))==0
    except Exception:return False

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

class Movies:
    def __init__(self,store):
        self.store=store
        root=next((p for p in store.work.parents if (p/'.video_project.json').exists()),store.work.parent)
        self.jobs=root/'out'/'render-jobs'
        self.refs={}
        self.worker=None
        self.phone=None
        self.cache=root/'_cache'/'tmp'
        self.cache.mkdir(exist_ok=True,parents=True)

    def start(self,payload):
        from collection_store import read_data
        d=read_data(self.store.path)
        if d['revision']!=payload['revision']: raise ValueError("请刷新后重试，选片已更新")
        if not all(shutil.which(x) for x in ('ffprobe','ffmpeg')):raise ValueError("请让 Agent 补装 FFmpeg 及 ffprobe")
        if 'libx264' not in sp.check_output(['ffmpeg','-hide_banner','-encoders'],timeout=10).decode(errors='replace'):raise ValueError('当前视频工具缺少 H.264 编码器')
        root=self.store.museum
        def path(name):
            f=(root/name).resolve()
            if not f.is_relative_to(root) or not f.is_file():raise ValueError('展馆素材缺失，请恢复后再试')
            return str(f)
        items={i['id']:i for i in d['photos']+d['videos']}
        ids=list(dict.fromkeys(payload['ids']))
        if not ids or set(ids)-items.keys() or set(d.get('must',[]))-set(ids):raise ValueError("选片已变，请刷新展馆")
        tall=bool(payload['tall'])
        w,h=(360,640) if tall else (640,360)
        names=bool(payload['names'])
        all_items=payload['all']
        if all_items and set(ids)!=items.keys():raise ValueError("全选模式缺少素材")
        dur=payload['dur']
        if dur not in [30,38,90,180]: raise ValueError("时长无效")
        shots=[]
        for i in ids:
            a=items[i]
            f=path(a.get('photo') or a['src'])
            video=bool(a.get('poster'))
            shots.append(dict(id=i,path=f,hash=digest(Path(f)),video=video,hall=a.get('hall',''),place=a.get('place','') if names else '',frames=round(30*a['duration']) if video else 75))
        head=110 if payload['intro'] else 0
        score=payload.get('score','orbit')
        if score not in ('mute','orbit','coast'):raise ValueError('没有这首配乐')
        music=path('music/'+score+(f'-{dur}' if dur in (30,38) and not all_items else '')+'.mp3') if score!='mute' else None
        short=dur<=38 and not all_items
        tail=113 if short else 165
        wall=68 if short else 100
        orbit=(85 if dur==30 else 100) if short else 114
        fixed=head+tail+orbit+wall
        still,clip_max={30:(21,35),38:(21,44),90:(30,68),180:(46,90)}[dur]
        weights=[a['frames'] if all_items else min(clip_max,a['frames']) if a['video'] else still for a in shots]
        budget=sum(weights) if all_items else min(30*dur-fixed,round(sum(weights)*1.16))
        if not all_items and budget<12*len(ids):raise ValueError('必入镜头较多，请选更长的版本或「每件都出现」')
        total=fixed+budget
        cursor=head+orbit
        prev=0
        for n,a in enumerate(shots):
            if n==len(shots)//2:
                wallStart=cursor
                cursor+=wall
            a['start']=cursor
            pos=round(budget*sum(weights[:n+1])/sum(weights))
            cursor+=a['frames'] if all_items else pos-prev
            prev=pos
            a['end']=cursor
        assert cursor==total-tail
        cities={c['id']:c for c in d['cities']}
        route=[cities[i] for i in d['route'] if i in cities] if names else []
        points=[[c['lat'],c['lng']] for c in route]
        if shutil.disk_usage(self.jobs.parent.parent).free < 80_000_000+total*48000:raise ValueError('磁盘空间不足，请先腾出空间')
        portrait=d['avatars'][0] if d.get('avatars') and payload['avatar'] else {}
        avatar_file=portrait.get('src','')
        if not avatar_file.startswith('assets/'): avatar_file=items.get(portrait.get('id'),{}).get('photo')
        avatar=path(avatar_file or next(i['photo'] for i in d['photos'] if i['id'] in ids))
        texture=path('app/earth_themes.js')
        plan=dict(version=digest(Path(__file__)),src=str(root),w=w,h=h,fps=30,head=head,tail=tail,wall=wall,wallStart=wallStart,frames=total,audio=score,music=music,musicHash=digest(Path(music)) if music else None,orbit=orbit,points=points,pointNames=[c['name'] for c in route],shots=shots,texture=texture,earthHash=digest(Path(texture)),avatar=avatar,avatarHash=digest(Path(avatar)),names=names)
        key='share-'+hashlib.sha256(json.dumps(plan,sort_keys=True).encode()).hexdigest()[:24]
        folder=self.jobs/key
        if self.worker and self.worker.poll() is None:
            if key in self.refs and key==self.current:return dict(ok=True,id=key)
            raise ValueError('另一段视频正在生成，请稍后重试')
        folder.mkdir(exist_ok=True,parents=True)
        self.refs[key]=folder
        self.current=key
        if (folder/'status.json').exists():
            state=load(folder/'status.json')
            if state['stage'] not in ('done','error') and time.time()-state.get('time',0)<120:return dict(ok=True,id=key)
        dump(folder/'plan.json',plan)
        dump(folder/'status.json',dict(stage='start',frame=0,time=time.time()))
        with (folder/'worker.log').open('ab') as log:
            env=dict(os.environ,TEMP=str(self.cache),TMP=str(self.cache),TMPDIR=str(self.cache))
            self.worker=sp.Popen([sys.executable,'-B',__file__,str(folder)],env=env,stdout=log,stderr=log,creationflags=getattr(sp,'CREATE_NO_WINDOW',0))
        return dict(ok=True,id=key)
    def status(self,key):
        f=self.refs[key]
        state=load(f/'status.json')
        if state['stage'] not in ('done','error') and self.worker and key==self.current and self.worker.poll() is not None:
            return dict(stage='error',error='工作进程已退出，重新生成可接续分段')
        if state['stage'] not in ('done','error') and time.time()-state.get('time',0)>135:
            return dict(stage='error',error='任务无进度，请重新生成以继续有效分段')
        return state

    def send_phone(self,key):
        import socket,ipaddress,qrcode
        from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
        movie=self.refs[key]/'journey.mp4'
        if not movie.is_file() or self.status(key)['stage']!='done':raise ValueError("视频尚未就绪")
        ips=[ip for ip in socket.gethostbyname_ex(socket.gethostname())[2] if any(ipaddress.ip_address(ip) in ipaddress.ip_network(n) for n in ('192.168.0.0/16','10.0.0.0/8','172.16.0.0/12'))]
        if not ips:raise ValueError("未找到局域网，请连接同一 Wi-Fi 或下载文件传输")
        if self.phone:self.phone.shutdown();self.phone.server_close()
        token='/'+secrets.token_urlsafe(24)+'/travel.mp4'
        class Download(BaseHTTPRequestHandler):
            def log_message(self,*args):pass
            def do_GET(self):
                if self.path!=token or time.time()>expires:return self.send_error(404)
                self.send_response(200)
                self.send_header("Content-Type","video/mp4")
                self.send_header('Content-Disposition','attachment; filename="travel.mp4"')
                self.send_header('Content-Length',str(movie.stat().st_size))
                self.end_headers()
                with movie.open("rb") as f:shutil.copyfileobj(f,self.wfile)
        srv=ThreadingHTTPServer((ips[0],0),Download)
        self.phone=srv
        expires=time.time()+300
        url='http://'+ips[0]+':'+str(srv.server_port)+token
        data=io.BytesIO();qrcode.make(url).save(data,format='PNG')
        threading.Thread(target=srv.serve_forever,daemon=True).start()
        def end():
            if self.phone is srv:srv.shutdown();srv.server_close();self.phone=None
        t=threading.Timer(300,end);t.daemon=True;t.start()
        return dict(ok=True,qr='data:image/png;base64,'+base64.b64encode(data.getvalue()).decode())

@lru_cache(16)
def font(size):
    for f in ['msyh.ttc','PingFang.ttc','/System/Library/Fonts/PingFang.ttc','/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc','DejaVuSans.ttf']:
        try:return ImageFont.truetype(f,size)
        except OSError: pass
    return ImageFont.load_default(size=size)
@lru_cache(22)
def photo(f):
    with Image.open(f) as raw:
        im=raw.convert('RGB')
        im.thumbnail((640,640))
        return im

@lru_cache(1)
def clip(f):
    vf="fps=30,scale=360:360:force_original_aspect_ratio=decrease,pad=360:360:(ow-iw)/2:(oh-ih)/2:color=0x0c181a"
    raw=sp.check_output(['ffmpeg','-v','error','-i',f,'-t','4','-vf',vf,'-f','rawvideo','-pix_fmt','rgb24','-'],timeout=40)
    unit=360*360*3
    return [Image.frombytes('RGB',(360,360),raw[i:i+unit]) for i in range(0,len(raw),unit)]

class Painter:
    def __init__(self,d):
        self.d=d
        self.pics=sorted([s for s in d['shots'] if not s['video']],key=lambda x:x['hall'])[:18]
        self.names=list(dict.fromkeys(s['place'] for s in d['shots'] if s['place']))
        data=re.search(r'"night":"data:image/jpeg;base64,([^"]+)',Path(d['texture']).read_text(encoding='utf8'))[1]
        self.earth=np.asarray(Image.open(io.BytesIO(base64.b64decode(data))).convert('RGB'))
        self.tiles=[ImageOps.fit(photo(x['path']),(71,56)) for x in self.pics]
        self.wall=[ImageOps.fit(photo(x['path']),(146,108)) for x in self.pics]
        self.halls=list(dict.fromkeys(x['hall'] for x in self.pics))
        self.w,self.h=d['w'],d['h']
        y,x=np.mgrid[-112:112,-112:112]/112
        z=np.sqrt(np.maximum(0,1-x*x-y*y))
        self.lng=np.arctan2(x,z)/(2*np.pi)
        self.lat=(np.arcsin(y)/np.pi+.5)*(len(self.earth)-1)
        self.mask=Image.fromarray(((x*x+y*y)<=1).astype('uint8')*255)
        self.rim=np.clip((1-z)**4*142,0,255)[:,:,None]*np.array([.42,.74,1])
    def frame(self,f):
        d,w,h=self.d,self.w,self.h
        tall=h>w
        bg='#0c181a';paper='#f9ecce';gold='#efae7e'
        im=Image.new('RGB',(w,h),bg)
        pen=ImageDraw.Draw(im)
        def label(x,y,t,n=16,c=paper):pen.text((x,y),t,font=font(n),fill=c,anchor='mm')
        def place(pic,x,y,bw,bh):
            pic=ImageOps.contain(pic,(int(bw),int(bh)),Image.Resampling.BILINEAR)
            im.paste(pic,(int(x-pic.width/2),int(y-pic.height/2)))
        if f<d['head']:
            u=f/d['head']
            cols=3 if tall else 6
            for i,tile in enumerate(self.tiles):
                t=min(1,max(0,(u-i*.017)*1.7));t=t*t*(3-2*t)
                x=w/2+math.cos(i*3+u*2)*w*.48*(1-t)+((i%cols)-(min(cols,len(self.tiles))-1)/2)*80*t
                y=h/2+math.sin(i*4+u*2)*h*.41*(1-t)+(i//cols-(math.ceil(len(self.tiles)/cols)-1)/2)*64*t
                im.paste(tile,(round(x)-35,round(y)-28))
            label(w/2,h*.1,'旅  行  档  案     /     01',14,gold)
            cn=dict(scenery='风景',portrait='人物',food='美食',culture='人文',wildlife='生灵',stay_keepsake='留念')
            caption='  /  '.join(cn.get(k,'旅途') for k in self.halls)
            label(w/2,h*.88,'正在整理回忆' if u<.50 else caption,17)
            pen.rectangle((w*.25,h*.94,w*(.25+.5*u),h*.94+2),fill=gold)
        elif d['wallStart']<=f<d['wallStart']+d['wall']:
            u=(f-d['wallStart'])/d['wall']
            rows=4 if tall else 2
            for row in range(rows):
                for col in range(-2,7):
                    x=w/2+(col-2+(-1)**row*(.5-u)*1.8)*154
                    y=h/2+(row-(rows-1)/2)*116
                    if x<-80 or x>w+80:continue
                    tile=self.wall[(row*5+col)%len(self.wall)]
                    im.paste(tile,(int(x-73),int(y-54)))
            label(w/2,31,'03   /   私 人 影 展',14,gold)
            label(w/2,h-30,'把走过的路，挂成一面墙。',15)
        elif f>=d['frames']-d['tail']:
            u=(f-d['frames']+d['tail'])/d['tail']
            pen.rounded_rectangle((19,18,w-20,h-19),12,fill='#152f40',outline=gold)
            label(w/2,53,'旅   行   护   照    /    PASSPORT',17,gold)
            x,y=(180,190) if tall else (160,182)
            place(photo(d['avatar']),x,y,213,192)
            marks=self.names[:6] or ['旅行','纪念','珍藏','抵达']
            for i,name in enumerate(marks):
                t=(u-.07-i*.116)*12
                if t<=0:continue
                x=(83 if tall else 340)+(i%3)*96;y=(380 if tall else 136)+(i//3)*92
                r=38+int(16*max(0,1-t));c=[gold,'#70c6b5','#eee4bc'][i%3]
                for k in (0,4):pen.ellipse((x-r+k,y-r+k,x+r-k,y+r-k),outline=c,width=1)
                label(x,y-6,name.split('·')[-1][:4],14,c);label(x,y+13,'•  %02d  •'%(i+1),10,c)
            label(w/2,h-49,'下一站，见。',15)
        else:
            ticks=f-d['head']
            if ticks<d['orbit'] or f<d['wallStart']:
                xc,yc=(180,140) if tall else (144,166)
                u=min(ticks/d['orbit'],1)
                first=d['points'][0][1] if d['points'] else 100
                center=first-62*(1-u)**1.6+.075*max(0,ticks-d['orbit'])
                xx=((self.lng+.5+center/360)%1*self.earth.shape[1]).astype(int)
                rgb=self.earth[self.lat.astype(int),xx]
                globe=Image.fromarray(np.minimum(255,rgb*1.5+self.rim+np.array([1,11,24])).astype('uint8'))
                im.paste(globe,(xc-112,yc-112),self.mask)
                pen.ellipse((xc-113,yc-113,xc+113,yc+113),outline='#8ec7dc',width=2)
                progress=(min(ticks,d['orbit'])-15)/(d['orbit']-30)
                previous=None
                for j,(lat,lon) in enumerate(d['points']):
                    age=progress-j/max(1,len(d['points'])-1)
                    phi,lam=math.radians(lat),math.radians(lon-center)
                    if age<0:break
                    if math.cos(lam)<0:
                        previous=None
                        continue
                    x=xc+112*math.cos(phi)*math.sin(lam);y=yc-112*math.sin(phi)
                    if previous:
                        pen.line([previous,(x,y)],fill=gold,width=1)
                    previous=(x,y)
                    r=2+9*math.exp(-age*15)
                    pen.ellipse((x-r,y-r,x+r,y+r),outline=gold,width=1)
                    pen.ellipse((x-1.6,y-1.6,x+1.6,y+1.6),fill='#fff6e1')
                label(xc,yc+131,'02    /    ON THE ROAD',12,gold)
                cx,cy,bw,bh=(180,433,324,270) if tall else (449,167,340,260)
            else:
                cx,cy,bw,bh=(w/2,h*.47,w-32,h-86)
            if ticks<d['orbit']:
                label(cx,cy,'我走过的地方',23)
                subtitle='T R A V E L    J O U R N A L'
                if d['points'] and progress>=0:
                    count=len(d['points'])
                    j=int(min(1,progress)*(count-1))
                    k=count-1 if j==count-1 else count//2 if j>=count//2 else 0
                    subtitle=d['pointNames'][k]+'   ·   '+str(j+1)+' / '+str(count)
                label(cx,cy+36,subtitle,15 if d['points'] and progress>=0 else 11,gold)
            else:
                scene=next(s for s in d['shots'] if s['start']<=f<s['end'])
                t=(f-scene['start'])/(scene['end']-scene['start'])
                if scene['video']:
                    frames=clip(scene['path']);pic=frames[min(len(frames)-1,f-scene['start'])]
                else:pic=photo(scene['path'])
                place(pic,cx,cy,bw*(.95+.05*t),bh*(.95+.05*t))
                label(cx,cy+bh/2+20,scene['place'] or '旅   行   留   影',15)
        for cut in (d['head'],d['wallStart'],d['wallStart']+d['wall'],d['frames']-d['tail']):
            if cut and abs(f-cut)<5:
                im=Image.blend(im,Image.new('RGB',(w,h),bg),.72*(1-abs(f-cut)/5))
        ImageDraw.Draw(im).rectangle((0,h-3,w*f/d['frames'],h),fill=gold)
        return im

def render(folder):
    d=load(folder/'plan.json')
    w,h=d['w'],d['h']
    assert sorted((w,h))==[360,640] and d['fps']==30
    n=d['frames'];parts=[]
    fp=digest(folder/'plan.json')
    def state(stage,f,**kw):
        dump(folder/'status.json',dict(stage=stage,frame=f,total=n,time=time.time(),pid=os.getpid(),fingerprint=fp,**kw))
    def stage(name,start,end):
        dst=folder/(name+'.mp4')
        meta=folder/(name+'.json')
        music=name=='journey' and bool(d.get('music'))
        info=dict(start=start,end=end,plan=fp)
        if dst.exists() and meta.exists() and load(meta)==info and check(dst,end-start,w,h,music):return dst
        temp=folder/(name+'.part.mp4')
        for attempt in range(3):
            state('joining' if name=='journey' else 'encoding',start,attempt=attempt)
            try:
                if name=='journey':
                    (folder/'concat.txt').write_text(''.join("file '"+f.name+"'\n" for f in parts))
                    cmd=['ffmpeg','-y','-v','error','-f','concat','-i',folder/'concat.txt']
                    if music:
                        if digest(Path(d['music']))!=d['musicHash']:raise ValueError('配乐文件发生变化，请重新选择配乐')
                        score=folder/'score.m4a'
                        length=n/30
                        if not (score.exists() and (folder/'score.json').exists() and load(folder/'score.json').get('hash')==digest(score)):
                            state('music',n)
                            out=folder/'score.part.m4a'
                            sp.run(['ffmpeg','-y','-v','error','-stream_loop','-1','-i',d['music'],'-t',str(length),'-af',f'afade=t=out:st={max(0,length-1.25)}:d=1.25','-c:a','aac','-b:a','192k','-ar','48000',out],check=True,timeout=max(60,length/3))
                            os.replace(out,score)
                            dump(folder/'score.json',dict(hash=digest(score),frames=n,plan=fp))
                        state('joining',n)
                        cmd+=['-i',score,'-map','0:v:0','-map','1:a:0']
                    sp.run(cmd+['-c','copy','-movflags','+faststart',temp],check=True,timeout=60)
                else:
                    cmd=['ffmpeg','-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{w}x{h}','-r','30','-i','-','-an','-c:v','libx264','-pix_fmt','yuv420p','-threads',str(2 if not attempt else 1),'-preset','veryfast','-crf','18',temp]
                    with sp.Popen(cmd,stdin=sp.PIPE) as proc:
                        state('encoding',start,encoder=proc.pid)
                        last=[time.monotonic()]
                        def monitor(proc=proc,last=last):
                            while proc.poll() is None:
                                if time.monotonic()-last[0]>75:
                                    proc.kill();return
                                time.sleep(1)
                        threading.Thread(target=monitor,daemon=True).start()
                        try:
                            for i in range(start,end):
                                proc.stdin.write(paint.frame(i).tobytes())
                                last[0]=time.monotonic()
                                if i%10==0:state('encoding',i,encoder=proc.pid)
                            proc.stdin.close()
                            if proc.wait(timeout=30):raise ValueError('分段编码失败')
                        finally:
                            if proc.poll() is None:proc.kill()
                state('checking',end)
                if not check(temp,end-start,w,h,music):raise ValueError('帧数或视频解码检查失败')
                os.replace(temp,dst);dump(meta,info);return dst
            except Exception:
                traceback.print_exc()
                print('segment',name,'attempt',attempt,'free bytes',shutil.disk_usage(folder).free,flush=True)
                if attempt==2:raise
                time.sleep(1)
    try:
        state('checking',0)
        paint=Painter(d)
        for i in range(0,n,150):
            parts.append(stage('part-%05d'%i,i,min(i+150,n)))
        stage('journey',0,n)
        state('done',n)
    except Exception as err:
        traceback.print_exc()
        state('error',load(folder/'status.json').get('frame',0),error='生成未完成，可从上一个有效片段重试。'+str(err)[:96])
if __name__=='__main__':
    render(Path(sys.argv[1]))

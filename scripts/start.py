"""Create or reopen a local museum. No browser is started by this program."""
import vision_setup as vision
import shutil, argparse, json, os, subprocess, sys, time, venv
from pathlib import Path

SCRIPTS=Path(__file__).resolve().parent

def available(python, modules):
    return python.is_file() and subprocess.run(
        [str(python), "-B", "-c", "import " + ",".join(modules)],
        stderr=subprocess.DEVNULL).returncode == 0


def install(python, *packages):
    return subprocess.run([str(python), "-m", "pip", "install", "--disable-pip-version-check",
                           "--retries", "2", *packages]).returncode == 0


def video_ready():
    return all(shutil.which(name) for name in ("ffmpeg", "ffprobe"))


def use_tools(directory):
    if not all(shutil.which(name, path=str(directory)) for name in ("ffmpeg", "ffprobe")):
        return False
    os.environ["PATH"] = str(directory) + os.pathsep + os.environ.get("PATH", "")
    return True


def fetch_tools(python, tools):
    # static-ffmpeg 3.0 extracts a platform subfolder next to the given directory.
    code = """
import static_ffmpeg, sys
from pathlib import Path
from static_ffmpeg.run import get_platform_key
target = Path(sys.argv[1]) / get_platform_key()
static_ffmpeg.add_paths(download_dir=str(target))
print(target)
"""
    try:
        output = subprocess.check_output([str(python), "-B", "-c", code, str(tools)],
                                         encoding="utf-8", timeout=240)
        return use_tools(Path(output.strip().splitlines()[-1]))
    except (subprocess.SubprocessError, OSError, IndexError):
        return False


def main():
    ap=argparse.ArgumentParser(description="建馆并启动本地服务，已建馆则沿用上次的选片。")
    ap.add_argument("--source",type=Path,required=True)
    ap.add_argument("--out",type=Path)
    ap.add_argument("--holder",default="旅行者")
    ap.add_argument("--models-dir",type=Path)
    ap.add_argument("--install-deps",action="store_true",help="缺少依赖时，在输出目录的独立 Python 环境安装")
    ap.add_argument("--skip-videos",action="store_true")
    ap.add_argument("--port",type=int,default=8765)
    ap.add_argument("--new",action="store_true",help="保留原馆，新建独立版本")
    ap.add_argument("--vision",choices=["auto","host","light","local"],default="auto")
    ap.add_argument("--build-only",action="store_true",help="只建馆，不启动服务")
    ap.add_argument("--finish-review",action="store_true",help="读取宿主视觉分类，生成展馆")
    ap.add_argument("--allow-partial",action="store_true",help="未审阅项保留轻量初筛")
    args=ap.parse_args()
    if args.finish_review and args.new:
        ap.error("复核时请用 --out 指向已准备的目录，不能使用 --new")
    if args.allow_partial and not args.finish_review:
        ap.error("--allow-partial 只能在 --finish-review 配合使用")
    if sys.version_info < (3, 10):
        raise SystemExit("请使用 Python 3.10 或更高版本，推荐 64 位 Python 3.12。")
    src=args.source.resolve()
    if not src.name:
        raise SystemExit("请选择具体相册文件夹，不要使用磁盘根目录。")
    out=(args.out or src.with_name(src.name+'_旅行博物馆')).resolve()
    if args.new:
        out=out.with_name(out.name+'_'+time.strftime('%Y%m%d_%H%M%S')+'_'+str(time.time_ns()%1000000))
    if not src.is_dir() or src in (out,*out.parents) or out in src.parents:
        raise SystemExit("照片文件夹须存在，并与输出目录分开")
    if not 1024<=args.port<=65515: raise SystemExit("请使用 1024 到 65515 之间的端口")
    work=out/'work'
    museum=out/'museum'
    env=out/'.venv'
    python=env/('Scripts/python.exe' if os.name=='nt' else 'bin/python')
    owner=work/'source.json'
    review=work/'review'/'manifest.json'
    existing=(museum/'data.js').is_file()
    if args.finish_review:
        if existing or not review.is_file() or not owner.is_file():
            raise SystemExit("找不到待复核的索引，或已建馆。请核对 --out，不覆盖已建展馆。")
        args.skip_videos=json.loads(review.read_text(encoding='utf8'))['skip_videos']
    if owner.exists():
        if Path(json.loads(owner.read_text(encoding="utf8"))["source"]) != src:
            raise SystemExit("输出目录属于另一座展馆，请另选目录或使用 --new。")
    elif out.exists() and (not out.is_dir() or any(out.iterdir())):
        raise SystemExit("请选择空的输出目录，或使用 --new 新建。")
    if review.is_file() and not existing and not args.finish_review:
        print(json.dumps(dict(status="awaiting_review",manifest=str(review),out=str(out)),ensure_ascii=False))
        return
    tmp=out/'_cache'/'tmp'
    tmp.mkdir(parents=True,exist_ok=True)
    work.mkdir(exist_ok=True)
    if not owner.exists():
        owner.write_text(json.dumps(dict(source=str(src)),ensure_ascii=False),encoding='utf8')
    if not any((p/'.video_project.json').exists() for p in out.parents):
        os.environ.update(TEMP=str(tmp),TMP=str(tmp),TMPDIR=str(tmp))
    os.environ['PYTHONUTF8']='1'
    tools = out / ".tools"
    if tools.is_dir() and not video_ready():
        for child in [tools, *tools.iterdir()]:
            if child.is_dir() and use_tools(child):
                break
    need_video = not args.skip_videos and not video_ready()
    cache = Path.home()/".cache"/"travel-museum"/"models"
    if not args.models_dir:
        custom=os.environ.get("TRAVEL_MUSEUM_MODELS")
        roots=([Path(custom)] if custom else []) + [SCRIPTS.parent/"models"]
        args.models_dir=next((p for p in roots if any((p/n).is_file() for n in (vision.NAME,vision.LEGACY))),None)
    mode = "light" if existing or args.finish_review else args.vision
    if mode=="auto" and (args.models_dir or not args.install_deps and (cache/vision.LEGACY).is_file()):
        mode="local"
    mode=vision.choose(mode,out,cache)
    if mode=="local" and args.install_deps:
        os.environ.setdefault("PIP_CACHE_DIR",str(cache.parent/"pip"))
    need_heic = any(Path(name).suffix.lower() in ('.heic','.heif') for _, _, names in os.walk(src) for name in names)
    core = ['numpy','PIL','qrcode']
    wanted = core + (['pillow_heif'] if need_heic else [])
    system = Path(sys.executable)
    if not python.exists() and not ((need_video or mode=="local") and args.install_deps) and available(system, wanted):
        python = system
    elif not python.exists() and not args.install_deps:
        python = system
    if not available(python, core):
        if not args.install_deps:
            raise SystemExit("缺少 Pillow、numpy 或 qrcode。请添加 --install-deps 后重试。")
        if not python.exists():
            venv.create(env, with_pip=True)
        if not install(python, "-r", str(SCRIPTS.parent/"requirements.txt")) or not available(python, core):
            raise SystemExit("基础依赖安装失败，请检查网络、Python 版本及 pip 后重试。")
    if need_heic and not available(python, ["pillow_heif"]):
        if args.install_deps:
            install(python, "pillow-heif>=0.16.0")
        if not available(python, ["pillow_heif"]):
            print("HEIC 解码器不可用，无法读取的文件将记入 work/skipped.json。", flush=True)
    if need_video and args.install_deps:
        if available(python, ["static_ffmpeg"]) or install(python, "static-ffmpeg==3.0"):
            fetch_tools(python, tools)
    if not args.skip_videos and not video_ready():
        print("FFmpeg 或 FFprobe 不可用，将只处理照片。补装后用 --new 重新扫描视频。", flush=True)
        args.skip_videos=True
    print(json.dumps(dict(ffmpeg=bool(shutil.which('ffmpeg')),ffprobe=bool(shutil.which('ffprobe')),python=str(python))),flush=True)
    if existing:
        if not (work/'original.js').is_file():
            raise SystemExit("展馆缺少原始索引，请使用 --new 新建。")
    else:
        if (work/'collection_index.csv').exists() and not args.finish_review:
            raise SystemExit('该目录已有扫描记录，请使用 --new 保留记录并新建。')
        if mode=="local":
            args.models_dir=vision.setup(python,args.models_dir,cache,install,args.install_deps)
            if not args.models_dir:
                mode="light"
        if mode!="local":
            os.environ["TRAVEL_LIGHT_ONLY"]="1"
        else:
            os.environ.pop("TRAVEL_LIGHT_ONLY",None)
        if args.models_dir and mode=="local":
            os.environ["TRAVEL_MUSEUM_MODELS"]=str(args.models_dir.resolve())
        if args.finish_review:
            cmd=[python,'-B',SCRIPTS/'host_review.py',src,work,'finish']
            if args.allow_partial: cmd.append('--allow-partial')
            if subprocess.call(cmd):
                raise SystemExit("视觉复核未通过，请修正 JSON 后重试。")
            cmd=[python,'-B',SCRIPTS/'build_museum.py','--source-dir',src,
                 '--work-dir',work,'--museum-dir',museum,'--holder',args.holder]
        elif mode=="host":
            cmd=[python,'-B',SCRIPTS/'curator_index.py','--source',src,'--work-dir',work]
            if args.skip_videos: cmd.append('--skip-videos')
            if subprocess.call(cmd):
                raise SystemExit("未能生成初筛索引。")
            cmd=[python,'-B',SCRIPTS/'host_review.py',src,work,'prepare']
        else:
            cmd=[python,'-B',SCRIPTS/'run_all.py','--source',src,'--out',out,'--holder',args.holder]
            if mode=="local": cmd+=['--models-dir',args.models_dir.resolve()]
        if args.skip_videos: cmd.append('--skip-videos')
        if subprocess.call(cmd):
            raise SystemExit("建馆未完成。请检查上方提示。")
        if mode=="host":
            return
    state=work/'curator_state.json'
    engine=json.loads(state.read_text(encoding="utf8")).get("engine","unknown") if state.exists() else "unknown"
    summary=work/'review'/'summary.json'
    result=json.loads(summary.read_text(encoding="utf8")) if summary.exists() else dict(mode=engine)
    print(json.dumps(dict(status="ready",vision=result,out=str(out)),ensure_ascii=False),flush=True)
    subprocess.run([str(python),'-B','-c',"import sys;sys.path.insert(0,sys.argv[1]);from build_museum import copy_template;copy_template(sys.argv[2])",str(SCRIPTS),str(museum)],check=True)
    if args.build_only: return
    server=[str(python),'-B',str(SCRIPTS/'curator_studio.py'),'--source-dir',str(src),'--museum-dir',str(museum),'--work-dir',str(work),'--port',str(args.port)]
    raise SystemExit(subprocess.call(server))
if __name__=='__main__': main()



"""Create or reopen a local museum. No browser is started by this program."""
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
    args=ap.parse_args()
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
    if owner.exists():
        if Path(json.loads(owner.read_text(encoding="utf8"))["source"]) != src:
            raise SystemExit("输出目录属于另一座展馆，请另选目录或使用 --new。")
    elif out.exists() and (not out.is_dir() or any(out.iterdir())):
        raise SystemExit("请选择空的输出目录，或使用 --new 新建。")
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
    need_heic = any(Path(name).suffix.lower() in ('.heic','.heif') for _, _, names in os.walk(src) for name in names)
    core = ['numpy','PIL','qrcode']
    wanted = core + (['pillow_heif'] if need_heic else [])
    system = Path(sys.executable)
    if not python.exists() and not (need_video and args.install_deps) and available(system, wanted):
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
    if (museum/'data.js').is_file():
        if not owner.exists() or Path(json.loads(owner.read_text(encoding='utf8'))['source'])!=src or not (work/'original.js').is_file():
            raise SystemExit('当前目录属于另一座展馆，请使用 --new 新建。')
    else:
        if (work/'collection_index.csv').exists(): raise SystemExit('该目录已有扫描记录，请使用 --new 保留记录并新建。')
        cmd=[python,'-B',SCRIPTS/'run_all.py','--source',src,'--out',out,'--holder',args.holder]
        if args.models_dir: cmd+=['--models-dir',args.models_dir.resolve()]
        if args.skip_videos: cmd+=['--skip-videos']
        if subprocess.call(cmd):
            raise SystemExit("建馆未完成。请检查上方提示，保留已有索引时用 --new 重试。")
    subprocess.run([str(python),'-B','-c',"import sys;sys.path.insert(0,sys.argv[1]);from build_museum import copy_template;copy_template(sys.argv[2])",str(SCRIPTS),str(museum)],check=True)
    server=[str(python),'-B',str(SCRIPTS/'curator_studio.py'),'--source-dir',str(src),'--museum-dir',str(museum),'--work-dir',str(work),'--port',str(args.port)]
    raise SystemExit(subprocess.call(server))
if __name__=='__main__': main()



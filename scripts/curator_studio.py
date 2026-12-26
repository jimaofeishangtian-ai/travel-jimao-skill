#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Local visitor and editor server, restricted to the generated site and previews."""
import argparse
import json
import mimetypes
import os
import socket
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)
from collection_store import Collection
import re

SYNC_LOCK = threading.Lock()
PREVIEW_SLOTS = threading.BoundedSemaphore(2)


def make_handler(work_dir, museum_dir, source_dir, holder="旅行者"):
    work_abs = os.path.abspath(work_dir)
    museum_abs = os.path.abspath(museum_dir)
    source_abs = os.path.abspath(source_dir)

    store=Collection(work_abs,museum_abs,source_abs)
    from travel_movie import Movies
    sys.path.append(os.path.join(work_abs,'dependencies'))
    movies=Movies(store)
    class StudioHandler(BaseHTTPRequestHandler):
        def handle(self):
            try:super().handle()
            except (ConnectionAbortedError,ConnectionResetError,BrokenPipeError):pass

        def log_message(self, fmt, *args):
            pass

        def _send_json(self, code, obj):
            raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _serve_file(self, root_dir, rel_path):
            rel_clean = urllib.parse.unquote(rel_path).lstrip("/\\")
            full = os.path.realpath(os.path.join(root_dir, rel_clean))
            if not (full == root_dir or full.startswith(root_dir + os.sep)):
                self.send_error(403, "Forbidden")
                return
            if os.path.isdir(full):
                for cand in ("index.html", "旅行馆藏策展台.html"):
                    cp = os.path.join(full, cand)
                    if os.path.exists(cp):
                        full = cp
                        break
            if not os.path.isfile(full):
                self.send_error(404, "Not Found")
                return

            ext = os.path.splitext(full)[1].lower()
            ctype, _ = mimetypes.guess_type(full)
            if ext == ".js":
                ctype = "application/javascript; charset=utf-8"
            elif ext == ".css":
                ctype = "text/css; charset=utf-8"
            elif ext == ".html":
                ctype = "text/html; charset=utf-8"
            elif ext == ".json":
                ctype = "application/json; charset=utf-8"
            elif not ctype:
                ctype = "application/octet-stream"

            fsize = os.path.getsize(full)
            rng = self.headers.get("Range")
            if rng and rng.startswith("bytes="):
                try:
                    part = rng.replace("bytes=", "").split(",")[0]
                    s_str, e_str = part.split("-")
                    start = int(s_str) if s_str else 0
                    end = min(int(e_str) if e_str else fsize - 1, fsize - 1)
                    if 0 <= start <= end < fsize:
                        length = end - start + 1
                        self.send_response(206)
                        self.send_header("Content-Type", ctype)
                        self.send_header("Accept-Ranges", "bytes")
                        self.send_header("Content-Range", f"bytes {start}-{end}/{fsize}")
                        self.send_header("Content-Length", str(length))
                        self.end_headers()
                        with open(full, "rb") as f:
                            f.seek(start)
                            rem = length
                            while rem > 0:
                                chunk = f.read(min(65536, rem))
                                if not chunk:
                                    break
                                self.wfile.write(chunk)
                                rem -= len(chunk)
                        return
                except Exception:
                    pass

            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(fsize))
            if ext in (".html", ".js", ".json", ".css"):
                self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
            else:
                self.send_header("Cache-Control", "public, max-age=3600")
            self.end_headers()
            with open(full, "rb") as f:
                while True:
                    chunk = f.read(65536)
                    if not chunk:
                        break
                    self.wfile.write(chunk)

        def local(self):
            return self.headers.get('Host') in ('127.0.0.1:'+str(self.server.server_port),'localhost:'+str(self.server.server_port))

        def do_GET(self):
            if not self.local(): return self.send_error(403)
            path = urllib.parse.urlsplit(self.path).path
            if path in ("","/","/curator","/curator/","/museum"):
                self.send_response(302)
                self.send_header("Location","/museum/" + ("?edit=1" if "curator" in path else ""))
                self.end_headers()
            elif path=='/api/photo-preview':
                if self.headers.get("X-Collection")!=store.token:return self.send_error(403)
                key=urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get('id',[''])[0]
                try:
                    with PREVIEW_SLOTS:
                        raw=store.preview(key)
                except (ValueError,OSError):
                    return self.send_error(404)
                self.send_response(200)
                self.send_header("Content-Type","image/jpeg")
                self.send_header("Content-Length",str(len(raw)))
                self.send_header("Cache-Control","private, no-store")
                self.end_headers()
                self.wfile.write(raw)
            elif path=='/api/portraits':
                self._send_json(200,store.portraits())
            elif path=='/api/collection':
                self._send_json(200,store.list())
            elif re.fullmatch(r"/previews/[0-9]+[.]jpg",path):
                self._serve_file(os.path.join(work_abs,'thumbs'),path.split('/')[-1])
            elif path.startswith('/api/movie/'):
                key=path.split('/')[-1]
                if key not in movies.refs:return self.send_error(404)
                if 'file=1' in self.path and movies.status(key)['stage']=='done':
                    return self._serve_file(str(movies.refs[key]),'journey.mp4')
                self._send_json(200,movies.status(key))
            elif path.startswith('/museum/'):
                self._serve_file(museum_abs,path[8:] or 'index.html')
            else: self.send_error(404)

        def do_POST(self):
            if not self.local() or self.path not in ('/api/collection','/api/import','/api/movie','/api/phone') or self.headers.get('Origin')!='http://'+self.headers['Host'] or self.headers.get('X-Collection')!=store.token:
                return self.send_error(403)
            try:
                length=int(self.headers.get("Content-Length","0"))
                if self.path=='/api/import':
                    with SYNC_LOCK: result=store.upload(self.rfile,length,self.headers.get('X-Type'))
                    return self._send_json(200,result)
                if not 0<length<=2000000: raise ValueError("数据过大")
                payload=json.loads(self.rfile.read(length))
                with SYNC_LOCK:
                    if self.path=='/api/movie':result=movies.start(payload)
                    elif self.path=='/api/phone':result=movies.send_phone(payload['id'])
                    else: result=store.save(payload)
                self._send_json(200,result)
            except Exception as e:
                self._send_json(400,dict(ok=False,error=str(e)))

    return StudioHandler

def find_free_port(preferred):
    for p in range(preferred, preferred + 20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", p))
                return p
            except OSError:
                continue
    return preferred


def main():
    ap = argparse.ArgumentParser(description="travel-jimao-skill 本地实时策展工作台")
    ap.add_argument("--work-dir", required=True)
    ap.add_argument("--museum-dir", required=True)
    ap.add_argument("--source-dir", required=True)
    ap.add_argument("--holder", default="旅行者")
    ap.add_argument("--port", type=int, default=8765)
    args = ap.parse_args()

    port = find_free_port(args.port)
    srv = ThreadingHTTPServer(("127.0.0.1", port), make_handler(args.work_dir, args.museum_dir, args.source_dir, args.holder))
    print(json.dumps({
        "status": "running",
        "port": port,

        "museum_url": f"http://127.0.0.1:{port}/museum/",
    }, ensure_ascii=False), flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()


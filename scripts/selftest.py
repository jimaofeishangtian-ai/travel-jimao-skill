"""Offline check using only generated samples in a temporary folder."""
from pathlib import Path
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from collection_store import Collection, read_data
from build_museum import cover_cities, geo


def fingerprints(source):
    return {p.relative_to(source): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in source.rglob("*") if p.is_file()}


def test(root):
    ranked = [dict(uid=str(i), rel_path=name, _score=90-i)
              for i, name in enumerate(["杭州 1.jpg", "杭州 2.jpg", "北京 1.jpg"])]
    assert cover_cities(ranked, ranked[:2], set(), {}, 2) == [ranked[0], ranked[2]]
    assert cover_cities(ranked, ranked[:2], {"0","1"}, {}, 2) == ranked[:2]
    assert geo.nearest_city(0, 0) is None
    assert geo.nearest_city(39.904, 116.407)["id"] == "beijing"
    source = root / "测试 相册"
    source.mkdir()
    out = root / "展馆"
    img = Image.new("RGB", (640, 360), "#47a")
    ImageDraw.Draw(img).rectangle((30, 50, 260, 200), fill="#fd7")
    file = source / "杭州 美食 20240418.jpg"
    img.save(file)
    shutil.copyfile(file, source / "杭州 美食 副本.jpg")
    img.transpose(Image.Transpose.FLIP_LEFT_RIGHT).save(source / "广州 风景.png")
    (source / "损坏.jpg").write_bytes(b"not a photo")
    (source / "忽略.mov").write_bytes(b"skip")
    before = fingerprints(source)
    command = [sys.executable, "-B", str(HERE / "run_all.py"), "--source", str(source),
               "--out", str(out), "--skip-videos", "--models-dir", str(root / "no-models")]
    subprocess.run(command, check=True, env=dict(os.environ, PYTHONUTF8="1"))
    work = out / "work"
    museum = out / "museum"
    state = json.loads((work / "curator_state.json").read_text(encoding="utf8"))
    assert (state["scanned"], state["skipped"], state["exact_duplicates"]) == (4, 1, 1)
    assert json.loads((work / "skipped.json").read_text(encoding="utf8")) == ["损坏.jpg"]
    c = Collection(work, museum, source)
    data = read_data(c.path)
    assert len(data["photos"]) == 2 and len(data["cities"]) == 2 and not data["videos"]
    assert any(p["date"] == "2024-04-18" for p in data["photos"])
    assert len(c.portraits()["items"]) == 3
    first = c.list()["items"][0]
    assert c.preview(first["id"]).startswith(b"\xff\xd8")
    saved = c.save(dict(revision=data["revision"], action="passport", photoId=first["id"]))
    for status, expected in [("off", 1), ("on", 2)]:
        changes = {first["id"]: dict(hall=first["hall"], status=status)}
        saved = c.save(dict(revision=saved["revision"], changes=changes))
        assert saved["count"] == expected
        assert read_data(c.path)["passportPhotoId"] == first["id"]
    # Simulate the host contract without any network, real album or remote AI.
    from unittest.mock import patch
    import vision_setup
    with patch.object(vision_setup, "ram_gib", return_value=(8, 4)):
        assert vision_setup.choose("auto", out, root) == "light"
    with patch.object(vision_setup, "ram_gib", return_value=(16, 7)), \
         patch.object(vision_setup.shutil, "disk_usage") as space:
        space.return_value.free = 8 * 2**30
        assert vision_setup.choose("auto", out, root) == "local"
    with patch.object(vision_setup, "fetch", side_effect=OSError("network offline")):
        assert vision_setup.setup(sys.executable, None, root, None, True) is None
    host = root / "视觉复核"
    cmd = [sys.executable, "-B", str(HERE / "start.py"), "--source", str(source),
           "--out", str(host), "--vision", "host", "--skip-videos", "--build-only"]
    def invoke(*args, success=True):
        proc = subprocess.run(cmd + list(args), capture_output=True, env=dict(os.environ, PYTHONUTF8="1"))
        assert (proc.returncode == 0) == success, (proc.stdout[-400:],proc.stderr[-400:])
    invoke()
    board = host/"work"/"review"/"page-0001.jpg"
    reply = board.with_suffix(".json")
    with Image.open(board) as image:
        assert not image.getexif()
    a = json.loads(reply.read_text(encoding="utf8"))
    ids = list(a["items"])
    assert len(ids) == 2 and not (host/"museum"/"data.js").exists()
    invoke("--finish-review",success=False)
    def submit():
        reply.write_text(json.dumps(a),encoding="utf8")
    a["items"] = {ids[0]:"invalid", ids[1]:"skip"}
    submit()
    invoke("--finish-review",success=False)
    a["items"][ids[0]]="culture+"
    submit()
    batch = a["batch"]
    a["batch"]="old"
    submit()
    invoke("--finish-review",success=False)
    a["batch"]=batch
    submit()
    invoke("--finish-review")
    built = read_data(host/"museum"/"data.js")
    assert len(built["photos"])==1 and built["photos"][0]["hall"]=="culture"
    invoke("--finish-review",success=False)
    invoke()
    assert built==read_data(host/"museum"/"data.js")
    print("PASS | 配置分流、下载失败回退、编号与批次检查、视觉回写、保留原馆")
    assert before == fingerprints(source)
    print("PASS | 图片、去重、坏图跳过、城市、日期、预览、护照、移出与恢复、源文件校验")


if __name__ == "__main__":
    if not __debug__:
        sys.exit("Please run without -O.")
    with tempfile.TemporaryDirectory() as tmp:
        test(Path(tmp))

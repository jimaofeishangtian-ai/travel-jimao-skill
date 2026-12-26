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
    assert before == fingerprints(source)
    print("PASS | 图片、去重、坏图跳过、城市、日期、预览、护照、移出与恢复、源文件校验")


if __name__ == "__main__":
    if not __debug__:
        sys.exit("Please run without -O.")
    with tempfile.TemporaryDirectory() as tmp:
        test(Path(tmp))

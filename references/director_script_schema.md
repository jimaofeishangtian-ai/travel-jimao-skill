# 可选 JSON 增强规范（`place_map.json` & `director_script.json`）

`build_museum.py` 默认已内置离线城市坐标库与自动字幕生成；如果 AI Agent（豆包工作 / Claude / Codex / Kimi / 千问 / DeepSeek / MiniMax）想进一步提升无 GPS 照片的定城精度或润色微电影回忆字幕，可在 `<work_dir>/` 下写入以下两个可选 JSON 文件，然后重跑 `scripts/build_museum.py`。

---

## 1. `<work_dir>/place_map.json`（可选地名补充）

按 `uid`（如 `"0012"`）、相对路径或子文件夹名映射地点：

```json
{
  "2024_日本京都": "京都",
  "0018": {
    "id": "kyoto",
    "name": "日本·京都",
    "en": "KYOTO · JP",
    "country": "JP",
    "lat": 35.012,
    "lng": 135.768
  }
}
```

- 值为字符串时，自动通过 `scripts/geo_gazetteer.py` 查表补全经纬度与国家码；
- 值为对象时，直接使用提供的精确坐标与中英文名。

---

## 2. `<work_dir>/director_script.json`（可选导演微电影剧本）

```json
{
  "opening": {
    "kicker": "行旅档案 · 3 国 5 城",
    "line": "把散落在相册里的山海、灯火与欢笑，按时间重新连成一条线。"
  },
  "cities": {
    "kyoto": {
      "hero": true,
      "line": "在古寺红叶与薄雾之间，时间慢了下来。",
      "beats": ["0018", "0021", "0025"]
    }
  },
  "acts": {
    "gallery":  { "kicker": "第二幕 · 3D 影像画廊", "line": "换一个维度，与走过的风景、烟火和生灵重逢。" },
    "spectrum": { "kicker": "第三幕 · 旅行之最 · 人生高光榜", "line": "跨越山海与昼夜，每一项数字背后都是滚烫的实拍记忆。" },
    "film":     { "kicker": "第四幕 · 器材与画质档案", "line": "镜头不断迭代，陪你看世界的眼睛始终炽热。" },
    "passport": { "kicker": "终章 · 个人旅行护照", "line": "一枚枚签证章落纸成印 · 山海有期，下一站见。" }
  }
}
```

### 写作约束
- 字幕简短克制（每句 16–32 字），不要写死「十年」「十二年」等固定时间定语；
- 只写照片真实出现的场景、城市与年份，严禁编造未拍过的地标。

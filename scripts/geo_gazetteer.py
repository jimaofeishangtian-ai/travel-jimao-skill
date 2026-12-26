#!/usr/bin/env python3
"""
travel-jimao-skill · 离线全球 + 中国热门旅行城市坐标词典
零外网 API 依赖：支持 (1) 经纬度就近定城，(2) 文件夹名/文件名中英文模糊定城。
"""
import math
import re
from typing import Dict, List, Optional, Tuple

COUNTRY_CN: Dict[str, str] = {
    "CN": "中国", "JP": "日本", "KR": "韩国", "TH": "泰国", "VN": "越南",
    "SG": "新加坡", "MY": "马来西亚", "ID": "印度尼西亚", "PH": "菲律宾",
    "KH": "柬埔寨", "LA": "老挝", "MM": "缅甸", "NP": "尼泊尔", "LK": "斯里兰卡",
    "MV": "马尔代夫", "AE": "阿联酋", "TR": "土耳其", "EG": "埃及", "MA": "摩洛哥",
    "ZA": "南非", "KE": "肯尼亚", "FR": "法国", "IT": "意大利", "CH": "瑞士",
    "DE": "德国", "GB": "英国", "ES": "西班牙", "PT": "葡萄牙", "NL": "荷兰",
    "BE": "比利时", "AT": "奥地利", "CZ": "捷克", "HU": "匈牙利", "GR": "希腊",
    "IS": "冰岛", "NO": "挪威", "SE": "瑞典", "FI": "芬兰", "DK": "丹麦",
    "RU": "俄罗斯", "GE": "格鲁吉亚", "US": "美国", "CA": "加拿大", "MX": "墨西哥",
    "BR": "巴西", "PE": "秘鲁", "AR": "阿根廷", "CL": "智利", "AU": "澳大利亚",
    "NZ": "新西兰", "IN": "印度", "KZ": "哈萨克斯坦",
}

# (id, cn_name, en_name, country_iso2, lat, lng, aliases)
CITIES: List[Tuple[str, str, str, str, float, float, List[str]]] = [
    # ── 中国主要城市与热门旅行目的地 ──
    ("beijing", "北京", "BEIJING", "CN", 39.904, 116.407, ["北京", "故宫", "长城", "颐和园", "beijing"]),
    ("shanghai", "上海", "SHANGHAI", "CN", 31.230, 121.474, ["上海", "外滩", "陆家嘴", "迪士尼", "shanghai"]),
    ("guangzhou", "广州", "GUANGZHOU", "CN", 23.129, 113.264, ["广州", "小蛮腰", "珠江", "guangzhou"]),
    ("shenzhen", "深圳", "SHENZHEN", "CN", 22.543, 114.058, ["深圳", "大梅沙", "shenzhen"]),
    ("hongkong", "香港", "HONG KONG", "CN", 22.319, 114.169, ["香港", "维多利亚港", "太平山", "hongkong", "hong kong"]),
    ("macau", "澳门", "MACAU", "CN", 22.199, 113.544, ["澳门", "大三巴", "macau", "macao"]),
    ("taipei", "台北", "TAIPEI", "CN", 25.033, 121.565, ["台北", "台湾", "九份", "垦丁", "花莲", "taipei", "taiwan"]),
    ("hangzhou", "杭州", "HANGZHOU", "CN", 30.274, 120.155, ["杭州", "西湖", "灵隐", "千岛湖", "hangzhou"]),
    ("suzhou", "苏州", "SUZHOU", "CN", 31.299, 120.585, ["苏州", "周庄", "同里", "拙政园", "suzhou"]),
    ("nanjing", "南京", "NANJING", "CN", 32.060, 118.797, ["南京", "夫子庙", "紫金山", "nanjing"]),
    ("chengdu", "成都", "CHENGDU", "CN", 30.573, 104.067, ["成都", "宽窄巷子", "锦里", "都江堰", "青城山", "chengdu"]),
    ("chongqing", "重庆", "CHONGQING", "CN", 29.563, 106.552, ["重庆", "洪崖洞", "解放碑", "武隆", "chongqing"]),
    ("xian", "西安", "XI'AN", "CN", 34.342, 108.940, ["西安", "兵马俑", "大唐不夜城", "华山", "xian"]),
    ("wuhan", "武汉", "WUHAN", "CN", 30.593, 114.305, ["武汉", "黄鹤楼", "东湖", "wuhan"]),
    ("changsha", "长沙", "CHANGSHA", "CN", 28.228, 112.939, ["长沙", "橘子洲", "岳麓山", "changsha"]),
    ("zhangjiajie", "张家界", "ZHANGJIAJIE", "CN", 29.117, 110.479, ["张家界", "天门山", "凤凰古城", "zhangjiajie"]),
    ("xiamen", "厦门", "XIAMEN", "CN", 24.480, 118.089, ["厦门", "鼓浪屿", "泉州", "福建", "xiamen"]),
    ("fuzhou", "福州", "FUZHOU", "CN", 26.074, 119.296, ["福州", "平潭", "霞浦", "武夷山", "fuzhou"]),
    ("sanya", "三亚", "SANYA", "CN", 18.253, 109.512, ["三亚", "海口", "万宁", "陵水", "海南", "蜈支洲", "sanya", "hainan"]),
    ("guilin", "桂林", "GUILIN", "CN", 25.274, 110.299, ["桂林", "阳朔", "漓江", "龙脊", "北海", "涠洲岛", "广西", "guilin", "yangshuo"]),
    ("kunming", "昆明", "KUNMING", "CN", 25.041, 102.712, ["昆明", "滇池", "轿子雪山", "石林", "云南", "kunming"]),
    ("dali", "大理", "DALI", "CN", 25.606, 100.268, ["大理", "洱海", "苍山", "沙溪", "dali"]),
    ("lijiang", "丽江", "LIJIANG", "CN", 26.855, 100.228, ["丽江", "玉龙雪山", "束河", "泸沽湖", "虎跳峡", "lijiang"]),
    ("shangrila", "香格里拉", "SHANGRI-LA", "CN", 27.829, 99.706, ["香格里拉", "梅里雪山", "雨崩", "普达措", "shangrila"]),
    ("banna", "西双版纳", "XISHUANGBANNA", "CN", 22.008, 100.797, ["西双版纳", "版纳", "告庄", "景洪", "banna"]),
    ("yuanyang", "元阳", "YUANYANG", "CN", 23.160, 102.836, ["元阳", "梯田", "建水", "弥勒", "蒙自", "红河", "yuanyang"]),
    ("fuxianhu", "抚仙湖", "FUXIAN LAKE", "CN", 24.510, 102.890, ["抚仙湖", "澄江", "玉溪", "fuxian"]),
    ("tengchong", "腾冲", "TENGCHONG", "CN", 25.021, 98.491, ["腾冲", "芒市", "瑞丽", "和顺", "tengchong"]),
    ("guiyang", "贵阳", "GUIYANG", "CN", 26.647, 106.630, ["贵阳", "黄果树", "荔波", "小七孔", "贵州", "guiyang"]),
    ("qiandongnan", "西江苗寨", "XJIANG MIAO", "CN", 26.495, 108.164, ["苗寨", "西江", "肇兴侗寨", "镇远", "梵净山", "miaozhai"]),
    ("jiuzhaigou", "九寨沟", "JIUZHAIGOU", "CN", 33.260, 103.918, ["九寨沟", "黄龙", "阿坝", "若尔盖", "jiuzhaigou"]),
    ("chuanxi", "稻城亚丁", "DAOCHENG YADING", "CN", 28.458, 100.340, ["川西", "稻城", "亚丁", "新都桥", "色达", "四姑娘山", "理塘", "甘孜", "贡嘎", "chuanxi", "yading"]),
    ("lhasa", "拉萨", "LHASA", "CN", 29.652, 91.172, ["拉萨", "西藏", "布达拉宫", "纳木错", "羊卓雍错", "林芝", "日喀则", "珠峰", "阿里", "lhasa", "tibet"]),
    ("urumqi", "乌鲁木齐", "URUMQI", "CN", 43.826, 87.617, ["乌鲁木齐", "天池", "吐鲁番", "新疆", "urumqi", "xinjiang"]),
    ("yili", "伊犁", "ILI", "CN", 43.917, 81.324, ["伊犁", "赛里木湖", "那拉提", "喀拉峻", "夏塔", "独库", "昭苏", "yili", "ili"]),
    ("kanas", "喀纳斯", "KANAS", "CN", 48.716, 87.015, ["喀纳斯", "禾木", "阿勒泰", "布尔津", "可可托海", "kanas", "altay"]),
    ("kashgar", "喀什", "KASHGAR", "CN", 39.468, 75.990, ["喀什", "南疆", "帕米尔", "塔什库尔干", "盘龙古道", "kashgar"]),
    ("xining", "西宁", "XINING", "CN", 36.617, 101.778, ["西宁", "青海", "青海湖", "茶卡", "察尔汗", "茫崖", "翡翠湖", "qinghai", "xining"]),
    ("dunhuang", "敦煌", "DUNHUANG", "CN", 40.142, 94.662, ["敦煌", "莫高窟", "鸣沙山", "月牙泉", "张掖", "嘉峪关", "甘南", "兰州", "甘肃", "dunhuang", "gansu"]),
    ("hulunbuir", "呼伦贝尔", "HULUNBUIR", "CN", 49.212, 119.766, ["呼伦贝尔", "海拉尔", "满洲里", "额尔古纳", "阿尔山", "内蒙古", "内蒙", "乌兰布统", "hulunbuir"]),
    ("harbin", "哈尔滨", "HARBIN", "CN", 45.803, 126.535, ["哈尔滨", "雪乡", "亚布力", "漠河", "黑龙江", "长白山", "延吉", "长春", "沈阳", "东北", "harbin"]),
    ("qingdao", "青岛", "QINGDAO", "CN", 36.067, 120.383, ["青岛", "威海", "烟台", "崂山", "济南", "泰山", "山东", "qingdao"]),
    ("dalian", "大连", "DALIAN", "CN", 38.914, 121.615, ["大连", "星海", "dalian"]),
    ("tianjin", "天津", "TIANJIN", "CN", 39.084, 117.201, ["天津", "阿那亚", "秦皇岛", "北戴河", "tianjin"]),
    ("huangshan", "黄山", "HUANGSHAN", "CN", 30.130, 118.174, ["黄山", "宏村", "西递", "婺源", "景德镇", "安徽", "江西", "庐山", "huangshan"]),
    ("ningbo", "宁波", "NINGBO", "CN", 29.868, 121.544, ["宁波", "舟山", "普陀山", "东极岛", "莫干山", "乌镇", "绍兴", "嘉兴", "温州", "浙江"]),
    ("zhuhai", "珠海", "ZHUHAI", "CN", 22.271, 113.577, ["珠海", "长隆", "汕头", "潮州", "顺德", "佛山", "惠州", "湛江", "广东"]),
    ("luoyang", "洛阳", "LUOYANG", "CN", 34.619, 112.454, ["洛阳", "龙门", "开封", "郑州", "少林", "河南", "大同", "平遥", "太原", "五台山", "山西"]),

    # ── 东亚 & 东南亚 ──
    ("tokyo", "日本·东京", "TOKYO · JP", "JP", 35.676, 139.650, ["东京", "富士山", "镰仓", "箱根", "河口湖", "横滨", "日本", "tokyo", "fuji", "japan"]),
    ("kyoto", "日本·京都", "KYOTO · JP", "JP", 35.012, 135.768, ["京都", "奈良", "宇治", "岚山", "kyoto", "nara"]),
    ("osaka", "日本·大阪", "OSAKA · JP", "JP", 34.694, 135.502, ["大阪", "神户", "环球影城", "osaka", "kobe"]),
    ("hokkaido", "日本·北海道", "HOKKAIDO · JP", "JP", 43.062, 141.354, ["北海道", "札幌", "小樽", "函馆", "富良野", "洞爷湖", "hokkaido", "sapporo"]),
    ("okinawa", "日本·冲绳", "OKINAWA · JP", "JP", 26.212, 127.681, ["冲绳", "那霸", "石垣", "okinawa"]),
    ("fukuoka", "日本·福冈", "FUKUOKA · JP", "JP", 33.590, 130.402, ["福冈", "九州", "熊本", "长崎", "fukuoka"]),
    ("seoul", "韩国·首尔", "SEOUL · KR", "KR", 37.567, 126.978, ["首尔", "明洞", "景福宫", "韩国", "seoul", "korea"]),
    ("jeju", "韩国·济州岛", "JEJU · KR", "KR", 33.499, 126.531, ["济州", "济州岛", "釜山", "jeju", "busan"]),
    ("bangkok", "泰国·曼谷", "BANGKOK · TH", "TH", 13.756, 100.502, ["曼谷", "大皇宫", "芭提雅", "泰国", "bangkok", "thailand"]),
    ("chiangmai", "泰国·清迈", "CHIANG MAI · TH", "TH", 18.788, 98.985, ["清迈", "清莱", "拜县", "chiangmai", "chiang mai"]),
    ("phuket", "泰国·普吉岛", "PHUKET · TH", "TH", 7.880, 98.392, ["普吉", "皮皮岛", "斯米兰", "甲米", "苏梅", "phuket", "krabi", "samui"]),
    ("lipe", "泰国·丽贝岛", "KOH LIPE · TH", "TH", 6.486, 99.312, ["丽贝岛", "丽贝", "koh lipe", "lipe"]),
    ("singapore", "新加坡", "SINGAPORE · SG", "SG", 1.352, 103.820, ["新加坡", "圣淘沙", "滨海湾", "鱼尾狮", "singapore"]),
    ("kualalumpur", "马来西亚·吉隆坡", "KUALA LUMPUR · MY", "MY", 3.139, 101.687, ["吉隆坡", "双子塔", "马六甲", "槟城", "兰卡威", "马来西亚", "大马", "kuala lumpur", "penang", "malaysia"]),
    ("sabah", "马来西亚·仙本那", "SEMPORNA · MY", "MY", 4.482, 118.611, ["仙本那", "沙巴", "亚庇", "马布岛", "semporna", "sabah"]),
    ("hanoi", "越南·河内", "HANOI · VN", "VN", 21.028, 105.854, ["河内", "下龙湾", "越南", "hanoi", "halong", "vietnam"]),
    ("sapa", "越南·沙巴", "SA PA · VN", "VN", 22.336, 103.844, ["沙巴", "萨帕", "sapa", "sa pa"]),
    ("danang", "越南·岘港", "DA NANG · VN", "VN", 16.054, 108.202, ["岘港", "会安", "芽庄", "富国岛", "胡志明", "美奈", "大叻", "danang", "nha trang", "phu quoc"]),
    ("bali", "印尼·巴厘岛", "BALI · ID", "ID", -8.409, 115.189, ["巴厘岛", "乌布", "佩妮达", "龙目", "科莫多", "印尼", "布罗莫", "bali", "indonesia"]),
    ("boracay", "菲律宾·长滩岛", "BORACAY · PH", "PH", 11.967, 121.925, ["长滩岛", "薄荷岛", "宿务", "巴拉望", "菲律宾", "boracay", "bohol", "cebu"]),
    ("siemreap", "柬埔寨·吴哥窟", "SIEM REAP · KH", "KH", 13.363, 103.856, ["吴哥", "暹粒", "柬埔寨", "金边", "angkor", "siem reap", "cambodia"]),
    ("luangprabang", "老挝·琅勃拉邦", "LUANG PRABANG · LA", "LA", 19.886, 102.135, ["琅勃拉邦", "万荣", "万象", "老挝", "laos"]),
    ("maldives", "马尔代夫", "MALDIVES · MV", "MV", 4.175, 73.509, ["马尔代夫", "马累", "maldives"]),
    ("srilanka", "斯里兰卡", "SRI LANKA · LK", "LK", 6.927, 79.861, ["斯里兰卡", "科伦坡", "加勒", "康提", "sri lanka"]),
    ("nepal", "尼泊尔·加德满都", "KATHMANDU · NP", "NP", 27.717, 85.324, ["尼泊尔", "加德满都", "博卡拉", "ebc", "abc", "nepal", "kathmandu"]),

    # ── 中东 / 非洲 ──
    ("dubai", "阿联酋·迪拜", "DUBAI · AE", "AE", 25.205, 55.271, ["迪拜", "阿布扎比", "阿联酋", "哈利法塔", "dubai", "abu dhabi"]),
    ("istanbul", "土耳其·伊斯坦布尔", "ISTANBUL · TR", "TR", 41.008, 28.978, ["伊斯坦布尔", "土耳其", "卡帕多奇亚", "热气球", "棉花堡", "费特希耶", "安塔利亚", "istanbul", "turkey", "cappadocia"]),
    ("cairo", "埃及·开罗", "CAIRO · EG", "EG", 30.044, 31.236, ["埃及", "开罗", "金字塔", "卢克索", "阿斯旺", "红海", "cairo", "egypt"]),
    ("marrakech", "摩洛哥·马拉喀什", "MARRAKECH · MA", "MA", 31.629, -7.981, ["摩洛哥", "马拉喀什", "卡萨布兰卡", "舍夫沙万", "撒哈拉", "morocco", "marrakech"]),
    ("nairobi", "肯尼亚·马赛马拉", "KENYA · KE", "KE", -1.292, 36.822, ["肯尼亚", "马赛马拉", "东非", "坦桑尼亚", "kenya", "safari"]),
    ("capetown", "南非·开普敦", "CAPE TOWN · ZA", "ZA", -33.925, 18.424, ["开普敦", "好望角", "南非", "cape town"]),

    # ── 欧洲 ──
    ("paris", "法国·巴黎", "PARIS · FR", "FR", 48.857, 2.352, ["巴黎", "法国", "埃菲尔", "卢浮宫", "普罗旺斯", "尼斯", "paris", "france"]),
    ("london", "英国·伦敦", "LONDON · GB", "GB", 51.507, -0.128, ["伦敦", "英国", "爱丁堡", "苏格兰", "牛津", "剑桥", "london", "uk", "scotland"]),
    ("zurich", "瑞士·因特拉肯", "SWITZERLAND · CH", "CH", 46.686, 7.863, ["瑞士", "少女峰", "因特拉肯", "苏黎世", "琉森", "采尔马特", "日内瓦", "switzerland", "zurich", "interlaken", "zermatt"]),
    ("rome", "意大利·罗马", "ROME · IT", "IT", 41.903, 12.496, ["罗马", "意大利", "梵蒂冈", "佛罗伦萨", "托斯卡纳", "那不勒斯", "rome", "italy", "florence"]),
    ("venice", "意大利·威尼斯", "VENICE · IT", "IT", 45.440, 12.316, ["威尼斯", "米兰", "多洛米蒂", "五渔村", "venice", "milan", "dolomites"]),
    ("barcelona", "西班牙·巴塞罗那", "BARCELONA · ES", "ES", 41.387, 2.169, ["巴塞罗那", "西班牙", "马德里", "塞维利亚", "格拉纳达", "barcelona", "madrid", "spain"]),
    ("lisbon", "葡萄牙·里斯本", "LISBON · PT", "PT", 38.722, -9.139, ["里斯本", "波尔图", "葡萄牙", "lisbon", "porto", "portugal"]),
    ("munich", "德国·慕尼黑", "MUNICH · DE", "DE", 48.135, 11.582, ["慕尼黑", "德国", "柏林", "法兰克福", "新天鹅堡", "国王湖", "munich", "berlin", "germany"]),
    ("amsterdam", "荷兰·阿姆斯特丹", "AMSTERDAM · NL", "NL", 52.368, 4.904, ["阿姆斯特丹", "荷兰", "羊角村", "风车", "amsterdam", "netherlands"]),
    ("vienna", "奥地利·维也纳", "VIENNA · AT", "AT", 48.208, 16.374, ["维也纳", "奥地利", "哈尔施塔特", "萨尔茨堡", "vienna", "hallstatt", "austria"]),
    ("prague", "捷克·布拉格", "PRAGUE · CZ", "CZ", 50.076, 14.438, ["布拉格", "捷克", "ck小镇", "prague", "czech"]),
    ("budapest", "匈牙利·布达佩斯", "BUDAPEST · HU", "HU", 47.498, 19.040, ["布达佩斯", "匈牙利", "budapest", "hungary"]),
    ("santorini", "希腊·圣托里尼", "SANTORINI · GR", "GR", 36.393, 25.462, ["圣托里尼", "希腊", "雅典", "爱琴海", "santorini", "athens", "greece"]),
    ("reykjavik", "冰岛·雷克雅未克", "ICELAND · IS", "IS", 64.147, -21.943, ["冰岛", "雷克雅未克", "蓝湖", "黑沙滩", "极光", "iceland", "reykjavik"]),
    ("tromso", "挪威·特罗姆瑟", "NORWAY · NO", "NO", 69.649, 18.955, ["挪威", "奥斯陆", "卑尔根", "峡湾", "特罗姆瑟", "罗弗敦", "norway", "lofoten", "tromso"]),
    ("stockholm", "瑞典·斯德哥尔摩", "STOCKHOLM · SE", "SE", 59.329, 18.069, ["瑞典", "斯德哥尔摩", "stockholm", "sweden"]),
    ("rovaniemi", "芬兰·罗瓦涅米", "FINLAND · FI", "FI", 66.504, 25.729, ["芬兰", "赫尔辛基", "罗瓦涅米", "圣诞老人村", "finland", "helsinki"]),
    ("copenhagen", "丹麦·哥本哈根", "COPENHAGEN · DK", "DK", 55.676, 12.568, ["丹麦", "哥本哈根", "copenhagen", "denmark"]),
    ("moscow", "俄罗斯·莫斯科", "MOSCOW · RU", "RU", 55.756, 37.617, ["莫斯科", "圣彼得堡", "贝加尔湖", "摩尔曼斯克", "俄罗斯", "moscow", "russia"]),
    ("tbilisi", "格鲁吉亚·第比利斯", "TBILISI · GE", "GE", 41.715, 44.827, ["格鲁吉亚", "第比利斯", "卡兹别克", "巴统", "georgia", "tbilisi"]),

    # ── 美洲 & 大洋洲 ──
    ("newyork", "美国·纽约", "NEW YORK · US", "US", 40.713, -74.006, ["纽约", "曼哈顿", "波士顿", "华盛顿", "美国", "new york", "nyc", "usa"]),
    ("sanfrancisco", "美国·旧金山", "SAN FRANCISCO · US", "US", 37.775, -122.419, ["旧金山", "一号公路", "洛杉矶", "拉斯维加斯", "大峡谷", "黄石", "加州", "san francisco", "los angeles", "yellowstone"]),
    ("hawaii", "美国·夏威夷", "HAWAII · US", "US", 21.307, -157.858, ["夏威夷", "檀香山", "欧胡岛", "茂宜岛", "hawaii"]),
    ("vancouver", "加拿大·温哥华", "VANCOUVER · CA", "CA", 49.283, -123.121, ["温哥华", "班夫", "落基山", "多伦多", "黄刀", "加拿大", "vancouver", "banff", "toronto", "canada"]),
    ("cancun", "墨西哥·坎昆", "MEXICO · MX", "MX", 21.162, -86.852, ["墨西哥", "坎昆", "瓜纳华托", "mexico", "cancun"]),
    ("peru", "秘鲁·马丘比丘", "PERU · PE", "PE", -13.163, -72.545, ["秘鲁", "马丘比丘", "库斯科", "利马", "peru", "machu picchu"]),
    ("rio", "巴西·里约", "RIO · BR", "BR", -22.907, -43.173, ["巴西", "里约", "伊瓜苏", "brazil", "rio"]),
    ("sydney", "澳大利亚·悉尼", "SYDNEY · AU", "AU", -33.869, 151.209, ["悉尼", "墨尔本", "大洋路", "黄金海岸", "大堡礁", "凯恩斯", "澳大利亚", "澳洲", "sydney", "melbourne", "australia"]),
    ("queenstown", "新西兰·皇后镇", "QUEENSTOWN · NZ", "NZ", -45.031, 168.663, ["新西兰", "皇后镇", "奥克兰", "南岛", "库克山", "蒂卡波", "new zealand", "queenstown", "auckland"]),
]


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(h)))


def nearest_city(lat: float, lng: float, max_km: float = 40.0) -> Optional[Dict]:
    best = None
    best_d = float("inf")
    for cid, cn, en, iso, clat, clng, _ in CITIES:
        d = haversine_km(lat, lng, clat, clng)
        if d < best_d:
            best_d = d
            best = {
                "id": cid, "name": cn, "en": en, "country": iso,
                "intl": iso != "CN", "lat": clat, "lng": clng, "dist_km": round(d, 1)
            }
    if best and best_d <= max_km:
        return best
    # Keep remote locations unknown instead of borrowing a distant city name.
    return None


def match_place_from_text(text: str) -> Optional[Dict]:
    if not text:
        return None
    low = text.lower()
    # 优先匹配更长的中文/英文别名，避免短词误撞
    best = None
    best_len = 0
    for cid, cn, en, iso, clat, clng, aliases in CITIES:
        for al in aliases:
            a = al.lower()
            if len(a) <= best_len:
                continue
            if re.search(r"[a-z]", a):
                if re.search(rf"(?<![a-z]){re.escape(a)}(?![a-z])", low):
                    best_len = len(a)
                    best = {"id": cid, "name": cn, "en": en, "country": iso, "intl": iso != "CN", "lat": clat, "lng": clng}
            else:
                if a in low:
                    best_len = len(a)
                    best = {"id": cid, "name": cn, "en": en, "country": iso, "intl": iso != "CN", "lat": clat, "lng": clng}
    return best

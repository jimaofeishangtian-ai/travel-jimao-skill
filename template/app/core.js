/* 我的旅行博物馆 · 核心：数据整理、幕切换、灯箱、Ambilight、本地音效 */
"use strict";
(function () {
  const D = window.TRAVEL_DATA, S = D.stats;
  const M = window.MUSEUM = { D, S, state: { act: 0, touring: false, soundOn: false, privacy: false, zen: false }, hooks: {}, ready: false };
  const $ = M.$ = s => document.querySelector(s);
  const $$ = M.$$ = s => [...document.querySelectorAll(s)];
  M.esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  M.ACTS = ["actGlobe", "actGallery", "actSpectrum", "actFilm", "actPassport"];
  /* 全能六大通用旅行展厅辞典（全球游客全覆盖，空厅自动隐藏） */
  M.HALL_ORDER = ["scenery", "food", "portrait", "culture", "wildlife", "stay_keepsake"];
  M.HALLS = {
    scenery:       { key: "scenery",       cn: "旅途风景", short: "旅途风景", icon: "🏞️", accent: "#58c9b9" },
    food:          { key: "food",          cn: "地道美食", short: "地道美食", icon: "🍜", accent: "#f29166" },
    portrait:      { key: "portrait",      cn: "旅途人像", short: "旅途人像", icon: "👤", accent: "#c996f2" },
    culture:       { key: "culture",       cn: "文博展演", short: "文博展演", icon: "🏛️", accent: "#e5be6a" },
    wildlife:      { key: "wildlife",      cn: "生灵萌物", short: "生灵萌物", icon: "🐾", accent: "#7fd17b" },
    stay_keepsake: { key: "stay_keepsake", cn: "旅居印记", short: "旅居印记", icon: "🏨", accent: "#6cb6f5" }
  };
  M.hallKeyOf = it => {
    if (it && it.hall && M.HALLS[it.hall]) return it.hall;
    return ({
      landmark: "scenery", nature: "scenery", transit: "scenery",
      city_heritage: "scenery", nature_vista: "scenery", on_the_road: "scenery",
      food: "food", local_taste: "food",
      portrait: "portrait", travel_people: "portrait",
      culture: "culture", wildlife: "wildlife", stay_keepsake: "stay_keepsake"
    }[it && (it.hall || it.filter)]) || "scenery";
  };
  M.hallMeta = it => M.HALLS[typeof it === "string" ? it : M.hallKeyOf(it)] || M.HALLS.scenery;
  /* 画面类型与展厅短签（中文优先，弱化英文装饰标签） */
  M.typeLabel = it => {
    const hm = M.hallMeta(it);
    const tail = it.type === "video" ? "动态影像" : "";
    return [`${hm.icon} ${hm.cn}`, tail].filter(Boolean).join(" · ");
  };

  /* ---------- 数据整理：照片 / 视频 / 高光墙顺序（按色带严格排序） ---------- */
  M.photos = D.photos.map(p => ({ ...p, type: "photo", src: p.photo }));
  M.videos = D.videos.map(v => ({ ...v, type: "video", year: v.year || "" }));   // 拍摄年份取自原文件名，不取整理日期
  M.videoById = Object.fromEntries(M.videos.map(v => [v.id, v]));
  M.photoById = Object.fromEntries(M.photos.map(p => [p.id, p]));
  M.bandKeys = D.bands.map(b => b.key);
  const bandIdx = k => { const i = M.bandKeys.indexOf(k); return i < 0 ? 99 : i; };
  M.bandIdx = bandIdx;
  M.wallItems = [...M.photos, ...M.videos.filter(v => v.wall)]
    .sort((a, b) => bandIdx(a.band) - bandIdx(b.band) || (a.hue || 0) - (b.hue || 0));
  M.wallItems.forEach((it, i) => { it.wallIndex = i; });
  const hallRank = it => { const i = M.HALL_ORDER.indexOf(M.hallKeyOf(it)); return i < 0 ? 9 : i; };
  M.cities = D.cities.map(c => {
    const merged = [
      ...c.photos.map(p => ({ ...(M.photoById[p.id] || {}), ...p, type: "photo", src: (M.photoById[p.id] || p).photo || p.photo })),
      ...(c.videos || []).map(id => M.videoById[id]).filter(Boolean)
    ];
    // 同城素材严格按五大展厅归组 + 策展入馆分从高到低排列，杜绝不同类型混排
    merged.sort((a, b) => hallRank(a) - hallRank(b) || (b.curationScore || 0) - (a.curationScore || 0));
    return { ...c, items: merged };
  });
  M.cityById = Object.fromEntries(M.cities.map(c => [c.id, c]));

  /* ---------- 天干地支纪年 & 航程实算 ---------- */
  const STEMS = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"];
  const BRANCHES = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];
  M.ganzhi = function (input) {
    const m = String(input || "").match(/(19|20)\d{2}/);
    if (!m) return "";
    const y = parseInt(m[0], 10);
    const idx = ((y - 4) % 60 + 60) % 60;
    return STEMS[idx % 10] + BRANCHES[idx % 12];
  };
  M.ganzhiSeason = function (input) {
    const gz = M.ganzhi(input);
    if (!gz) return "";
    const m = String(input || "").match(/^\d{4}-(\d{2})/);
    if (!m) return gz;
    const mo = parseInt(m[1], 10);
    const season = mo >= 3 && mo <= 5 ? "春" : mo >= 6 && mo <= 8 ? "夏" : mo >= 9 && mo <= 11 ? "秋" : "冬";
    return gz + season;
  };
  M.haversineKm = function (a, b) {
    const R = 6371, rad = x => x * Math.PI / 180;
    const p1 = rad(a.lat), p2 = rad(b.lat), dp = rad(b.lat - a.lat), dl = rad(b.lng - a.lng);
    const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  };
  M.computeTravelRecords = function () {
    const seq = (D.route || []).map(id => M.cityById[id]).filter(Boolean);
    let totalKm = 0;
    for (let i = 0; i < seq.length - 1; i++) totalKm += M.haversineKm(seq[i], seq[i + 1]);
    let maxKm = 0, pair = ["—", "—"];
    for (let i = 0; i < seq.length; i++) {
      for (let j = i + 1; j < seq.length; j++) {
        const d = M.haversineKm(seq[i], seq[j]);
        if (d > maxKm) { maxKm = d; pair = [seq[i].name.split("·")[0], seq[j].name.split("·")[0]]; }
      }
    }
    return { totalKm: Math.round(totalKm), farthestKm: Math.round(maxKm), farthestPair: pair, cityCount: seq.length };
  };

  /* ---------- 提示 / 数字动画 ---------- */
  M.toast = function (t) {
    const e = $("#toast"); e.textContent = t; e.classList.add("show");
    clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove("show"), 1900);
  };
  M.countUp = function (el, to, dur = 1.2, fmt = v => Math.round(v)) {
    if (!el) return; const o = { v: 0 };
    gsap.to(o, { v: to, duration: dur, ease: "power3.out", onUpdate: () => { el.textContent = fmt(o.v); } });
  };

  /* ---------- Ambilight：全局环境光随当前画面主色平滑过渡 ---------- */
  const amb = M.ambilight = {
    cur: { r: 18, g: 34, b: 48 },
    hexToRgb(hex) {
      const h = String(hex || "#122230").replace("#", "");
      const n = parseInt(h.length === 3 ? h.split("").map(c => c + c).join("") : h, 16);
      return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    },
    apply() {
      const c = this.cur;
      document.documentElement.style.setProperty("--amb-rgb", `${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)}`);
    },
    set(hex, dur = 0.9) {
      const c = this.hexToRgb(hex);
      gsap.killTweensOf(this.cur);
      gsap.to(this.cur, { r: c.r, g: c.g, b: c.b, duration: dur, ease: "power2.out", onUpdate: () => this.apply() });
    },
    on() { document.body.classList.add("amb-on"); },
    off() { document.body.classList.remove("amb-on"); }
  };
  amb.apply();

  /* ---------- 幕切换 ---------- */
  M.setAct = function (i, immediate) {
    if (!M.ACTS[i]) return;
    document.body.dataset.act = String(i);
    if (i === M.state.act && !immediate) return;
    const prev = M.state.act; M.state.act = i;
    $$(".nav-btn").forEach((b, n) => b.classList.toggle("active", (+b.dataset.act === i || (i === 2 && b.dataset.act==="4") || (i===3 && b.dataset.act==="1"))));
    $("#actIndicator").textContent = String(i + 1).padStart(2, "0") + " / 05";
    const show = () => {
      M.ACTS.forEach((id, n) => { const el = document.getElementById(id); if (el) el.classList.toggle("active", n === i); });
      const next = document.getElementById(M.ACTS[i]);
      gsap.fromTo(next, { opacity: 0 }, { opacity: 1, duration: .5, ease: "power2.out" });
      if (prev !== i && M.hooks[prev] && M.hooks[prev].leave) M.hooks[prev].leave(i);
      if (M.hooks[i] && M.hooks[i].enter) M.hooks[i].enter(prev);
    };
    if (immediate) { show(); return; }
    gsap.to("#transition", { opacity: 1, duration: .22, onComplete: () => { show(); gsap.to("#transition", { opacity: 0, duration: .5 }); } });
  };
  M.actOf = id => M.ACTS.indexOf(id);

  /* ---------- 灯箱：照片完整显示，视频无声循环；切换时 Ambilight 跟随 ---------- */
  const lb = M.lb = { items: M.wallItems, index: 0, open: false };
  function lbRender() {
    const r = lb.items[lb.index], isV = r.type === "video";
    $("#lbMedia").innerHTML = isV
      ? `<video src="${r.src}" poster="${r.poster || ""}" muted loop autoplay playsinline controls></video>`
      : `<img src="${r.photo || r.src}" alt="${M.esc(r.label)}">`;
    $("#lbTitle").textContent = r.label || "";
    $("#lbType").textContent = M.typeLabel(r);
    $("#lbCount").textContent = String(lb.index + 1).padStart(2, "0") + " / " + String(lb.items.length).padStart(2, "0");
    const gzS = M.ganzhiSeason(r.date || r.year);
    const dateLabel = r.date ? (gzS ? `${r.date}（${gzS}）` : r.date) : (r.year ? `${r.year} 年${gzS ? `（${gzS}）` : ""}` : "");
    const m = isV ? [`${r.w}×${r.h}`, dateLabel, r.place || "", "H.264 · 无音轨", "本地循环"]
      : [dateLabel, r.place || "", r.device || "未记录机型", r.mp ? r.mp + " MP" : "", r.lat ? `${r.lat.toFixed(4)}°N / ${r.lng.toFixed(4)}°E` : "", r.hex];
    $("#lbMeta").innerHTML = m.filter(Boolean).map(x => `<span>${M.esc(x)}</span>`).join("");
    const exEl = $("#lbExif");
    if (exEl) {
      const specs = isV ? [] : [r.focal, r.fnum, r.shutter, r.iso].filter(Boolean);
      if (specs.length) {
        exEl.innerHTML = `<i class="ex-dot"></i><b class="ex-dev">${M.esc(r.device || "实拍原图")}</b>` + specs.map(s => `<span class="ex-val">${M.esc(s)}</span>`).join("");
        exEl.classList.add("show");
      } else {
        exEl.innerHTML = "";
        exEl.classList.remove("show");
      }
    }
    if (r.hex) amb.set(r.hex, .8);
  }
  M.openLightbox = function (index, items) {
    lb.items = items && items.length ? items : M.wallItems;
    lb.index = ((index % lb.items.length) + lb.items.length) % lb.items.length;
    lb.open = true;
    lbRender();
    $("#lightbox").classList.add("open"); amb.on();
    gsap.fromTo("#lbMedia", { opacity: 0, scale: .94 }, { opacity: 1, scale: 1, duration: .5, ease: "power3.out" });
    M.sound("shutter");
  };
  M.closeLightbox = function () {
    if (!lb.open) return;
    lb.open = false;
    $("#lightbox").classList.remove("open");
    $("#lbMedia").innerHTML = "";
    if (M.state.act !== 1) amb.off();
  };
  M.lbStep = function (d) { if (!lb.open) return; lb.index = ((lb.index + d) % lb.items.length + lb.items.length) % lb.items.length; lbRender(); M.sound("click"); };

  /* 交互短音效与电影配乐各自独立。 */
  let audio=null,audioPaused=false;
  function initAudio() {
    if (audio) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = new AC(), master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 4; comp.attack.value = .01; comp.release.value = .2;
    master.gain.value = .19;
    master.connect(comp).connect(ctx.destination);
    audio = { ctx, master, comp, pad: null, timer: null, step: 0 };
  }
  M.sound = function (kind) {
    if (!M.state.soundOn) return;
    initAudio(); if (!audio) return;
    const { ctx, master } = audio; if (ctx.state === "suspended") ctx.resume().catch(() => {});

    const t = ctx.currentTime, g = ctx.createGain(); g.connect(master);
    if (kind === "stamp") {
      const o = ctx.createOscillator(), n = ctx.createBufferSource();
      const buf = ctx.createBuffer(1, ctx.sampleRate * .16, ctx.sampleRate), a = buf.getChannelData(0);
      for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / a.length, 3);
      n.buffer = buf; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(45, t + .14);
      g.gain.setValueAtTime(.85, t); g.gain.exponentialRampToValueAtTime(.001, t + .2);
      o.connect(g); n.connect(g); o.start(t); o.stop(t + .2); n.start(t);
    } else {
      const o = ctx.createOscillator(); o.type = kind === "shutter" ? "square" : "sine";
      const f = kind === "whoosh" ? 180 : kind === "shutter" ? 880 : 420;
      o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(kind === "whoosh" ? 900 : 120, t + .18);
      g.gain.setValueAtTime(kind === "shutter" ? .28 : .24, t); g.gain.exponentialRampToValueAtTime(.001, t + .22);
      o.connect(g); o.start(); o.stop(t + .23);
    }
  };
  M.setSound = on=>{
    M.state.soundOn=!!on;
    $("#soundBtn").textContent=on?"音效 开":"音效 关";
    $("#soundBtn").classList.toggle("on",!!on);
    if(on)M.sound("click");
  };
  M.setAudioPaused = function (p) {
    audioPaused = !!p;
    if (!audio || !audio.ctx || !M.state.soundOn) return;
    if (audioPaused) {
      if (audio.ctx.state === "running") audio.ctx.suspend().catch(() => {});
    } else {
      if (audio.ctx.state === "suspended") audio.ctx.resume().catch(() => {});
    }
  };
  M.toggleSound = ()=>M.setSound(!M.state.soundOn);
  M.audioState = ()=>({soundOn:M.state.soundOn,score:M.score?.selected(),playing:!$("#filmScore")?.paused});
  /* ---------- 隐私模糊 & 纯净欣赏模式 ---------- */
  M.setPrivacy = function (on, silent) {
    M.state.privacy = !!on;
    document.body.classList.toggle("privacy-blur", M.state.privacy);
    const b = $("#privacyBtn");
    if (b) { b.textContent = M.state.privacy ? "隐私已模糊" : "隐私模糊"; b.classList.toggle("on", M.state.privacy); }
    if (!silent) M.toast(M.state.privacy ? "隐私模糊已开启 · 仅留足迹与数据" : "已恢复清晰实拍画面");
  };
  M.togglePrivacy = function () { M.sound("click"); M.setPrivacy(!M.state.privacy); };
  M.setZen = function (on, silent) {
    M.state.zen = !!on;
    document.body.classList.toggle("zen-mode", M.state.zen);
    const b = $("#zenBtn");
    if (b) b.classList.toggle("on", M.state.zen);
    if (!silent) M.toast(M.state.zen ? "纯净欣赏模式 · 按 Z 或右上角退出" : "已退出纯净模式");
  };
  M.toggleZen = function () { M.sound("click"); M.setZen(!M.state.zen); };

  /* ---------- 全局绑定 ---------- */
  M.bindGlobals = function () {
    $$(".nav-btn").forEach(b => b.addEventListener("click", () => { M.sound("click"); M.setAct(+b.dataset.act); }));
    $("#soundBtn").addEventListener("click", M.toggleSound);
    const pb = $("#privacyBtn"); if (pb) pb.addEventListener("click", M.togglePrivacy);
    const zb = $("#zenBtn"); if (zb) zb.addEventListener("click", M.toggleZen);
    const ze = $("#zenExit"); if (ze) ze.addEventListener("click", () => M.setZen(false));
    $("#fullBtn").addEventListener("click", async () => {
      try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen(); else await document.exitFullscreen(); }
      catch (e) { M.toast("当前浏览器未允许全屏"); }
    });
    $("#lbClose").addEventListener("click", M.closeLightbox);
    const lbt = $("#lbTicket"); if (lbt) lbt.addEventListener("click", () => {
      const it = lb.items[lb.index];
      if (it && M.openTicket) M.openTicket(it);
    });
    $("#lightbox").addEventListener("click", e => { if (e.target.id === "lightbox") M.closeLightbox(); });
    $("#lbPrev").addEventListener("click", () => M.lbStep(-1));
    $("#lbNext").addEventListener("click", () => M.lbStep(1));
    document.addEventListener("keydown", e => {
      const isInput = e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
      if (!isInput && (e.key === "m" || e.key === "M") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        M.score?.toggle();
        return;
      }
      const tm = $("#ticketModal");
      if (tm && tm.classList.contains("open")) {
        if (e.key === "Escape" && M.closeTicket) M.closeTicket();
        return;
      }
      if (lb.open) {
        if (e.key === "Escape") M.closeLightbox();
        else if (e.key === "ArrowLeft") M.lbStep(-1);
        else if (e.key === "ArrowRight") M.lbStep(1);
        return;
      }
      if (M.state.touring) return;
      if (isInput) return;
      if ((e.key === "z" || e.key === "Z") && !e.ctrlKey && !e.metaKey && !e.altKey) { M.toggleZen(); return; }
      if (e.key === "Escape") {
        if (M.state.zen) { M.setZen(false); return; }
        if (M.hooks[0] && M.hooks[0].escape) M.hooks[0].escape();
      }
    });
  };

  /* ---------- 启动 ---------- */
  M.boot = function () {
    M.bindGlobals();
    const F = D.footprint || {};
    const cc = F.countryCount ?? 0, ct = F.cityCount ?? M.cities.length, sp = F.latSpan || 0;
    document.title = `我的旅行博物馆 · ${cc}国${ct}城`;
    if(!ct) document.title="我的旅行博物馆";
    const bs = $("#brandSub"); if (bs) bs.textContent = `${cc} 国 ${ct} 城 · 行旅档案`;
    const gk = $("#globeKicker"); if (gk) gk.textContent = `序章 · ${cc} 国 ${ct} 城`;
    const north = F.north || M.cities[0] || { name: "起点", lat: 30, lng: 110 };
    const south = F.south || M.cities[M.cities.length - 1] || north;
    const fmtLat = v => `${Math.abs(v).toFixed(2)}°${v >= 0 ? "N" : "S"}`;
    const fmtCoord = c => `${c.lat >= 0 ? "N" : "S"} ${Math.abs(c.lat).toFixed(3)} / ${c.lng >= 0 ? "E" : "W"} ${Math.abs(c.lng).toFixed(3)}`;
    const gd = $("#globeDesc");
    if (gd) {
      gd.textContent = north.name !== south.name
        ? `北起 ${fmtLat(north.lat)} ${north.name}，南抵 ${fmtLat(south.lat)} ${south.name}，跨越 ${sp} 个纬度。拖拽旋转、滚轮推进，点击城市光柱或下方胶囊，读取每一座城市的实拍记忆。`
        : `记录你的真实行旅足迹与光影档案。拖拽旋转、滚轮推进，点击城市光柱或下方胶囊，读取每一座城市的实拍记忆。`;
    }
    const gc = $("#globeCoord");
    if (gc) gc.innerHTML = `最南抵达<b>${fmtCoord(south)}</b>${M.esc(south.name)} · ${fmtLat(south.lat)}`;
    $("#introCountries").textContent = cc;
    $("#introCities").textContent = ct;
    $("#introSpan").textContent = sp + "°";
    $("#introTotal").textContent = M.photos.length;
    const pdC = $("#pdCountries"), pdT = $("#pdCities"), pdS = $("#pdSpan"), pdSo = $("#pdSouth");
    if (pdC) pdC.textContent = cc;
    if (pdT) pdT.textContent = ct;
    if (pdS) pdS.textContent = sp + "°";
    if (pdSo) pdSo.textContent = fmtLat(south.lat);
    const cvSub = $("#cvSub"); if (cvSub) cvSub.textContent = `${cc} 国 · ${ct} 城 · ${sp}° 纬度`;
    const hn = $("#holderName"); if (hn && D.holder) hn.value = D.holder;
    const vs = $("#visaSub"); if (vs) vs.textContent = `${(D.stamps || []).length} 枚纪念章 · ${cc} 国`;
    const vf = $("#visaFoot"); if (vf) vf.textContent = `签证 / ${(D.stamps || []).length} 枚地标章`;
    $("#footLive").textContent = `${S.total} 张照片记录 · ${M.photos.length} 张精选入馆 · ${M.videos.filter(v => v.wall).length} 段动态影像`;
    const sc = $("#specCount");
    if (sc) sc.textContent = `真实 EXIF 实算 · ${M.photos.length} 帧馆藏精选`;
    try {
      const q = new URLSearchParams(location.search);
      if (q.has("private") || q.get("privacy") === "1") M.setPrivacy(true, true);
    } catch (e) {}
    M.ready = true;
  };
})();

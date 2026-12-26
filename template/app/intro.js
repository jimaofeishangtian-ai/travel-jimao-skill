/* 一镜到底开场秀引擎 V2：中心 3D 旋转照片星团 → 照片连续飞出实时填满左右六大展厅卡片与底部去重区 → 进度飙至 100% → 星光汇聚无缝跃迁进 3D 地球博物馆微电影 */
"use strict";
(function () {
  const M = window.MUSEUM, D = M.D, $ = M.$, $$ = M.$$;
  let playing = false, tl = null, stageEl = null, keyHandler = null, rafId = 0;

  function getActiveHalls() {
    const map = {};
    M.photos.forEach(p => {
      const k = M.hallKeyOf(p);
      if (!map[k]) map[k] = [];
      map[k].push(p);
    });
    const extraPool = {};
    const list = M.HALL_ORDER.filter(k => (map[k] || []).length > 0 || (extraPool[k] || []).length > 0).map(k => {
      const baseItems = (map[k] || []).slice().sort((a, b) => (b.curationScore || 0) - (a.curationScore || 0));
      const extras = (extraPool[k] || []).map((src, idx) => ({ id: `demo_${k}_${idx}`, hall: k, thumb: src, photo: src, label: "" }));
      // 仅用于开场照片球饱满演示：把真实入馆图与全量库/演示补图合池，确保六大展厅 10/10 满格不重复
      const combined = k === "wildlife"
        ? [...extras.slice(0, 4), ...baseItems, ...extras.slice(4)]
        : [...baseItems, ...extras];
      return {
        ...M.HALLS[k],
        realCount: baseItems.length,
        items: combined
      };
    });
    return list;
  }

  function cleanup() {
    playing = false;
    document.body.classList.remove("intro-paused");
    if (!M.state.touring) $("#tourPause").textContent="⏸ 暂停";
    $("#skipIntro").onclick=null;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (tl) { tl.kill(); tl = null; }
    if (keyHandler) { document.removeEventListener("keydown", keyHandler, true); keyHandler = null; }
    document.body.classList.remove("intro-playing");
    if (stageEl) { stageEl.remove(); stageEl = null; }
  }

  function skip(startTourAfter, targetDur) {
    cleanup();
    if (startTourAfter && M.tour) { M.score?.pause(false);M.tour.start(targetDur,3.66); }
  }

  function showReadyCurtain(targetDur) {
    cleanup();
    const el = document.createElement("div");
    el.id = "introReady";
    el.className = "intro-ready";
    const durLabel = targetDur===38?"38 秒旅行精华":targetDur === 30 ? "30 秒精华快闪" : (targetDur === 180 ? "3 分钟纪录片" : "90 秒沉浸微电影");
    el.innerHTML = `
      <div class="ir-card">
        <span class="ir-tag">ONE-SHOT RECORDING MODE · 一镜到底录屏就绪</span>
        <h2>点击开始：照片星球实时归类 → 3D 旅行数字博物馆</h2>
        <p>前 3.66 秒照片星球旋转分拣进六大展厅，紧接着无缝跃迁进入 ${durLabel}，点击瞬间自动解锁配乐</p>
        <button type="button" class="ir-start" id="irStartBtn">▶ 立即开始一镜到底（含配乐）</button>
        <button type="button" class="ir-skip" id="irSkipBtn">直接进入博物馆</button>
      </div>`;
    document.body.appendChild(el);
    stageEl = el;
    el.querySelector("#irStartBtn").addEventListener("click", () => {
      el.remove(); stageEl = null;
      play({ dur: targetDur });
    });
    el.querySelector("#irSkipBtn").addEventListener("click", () => cleanup());
  }

  /* 渲染单个展厅卡片 HTML（带实时填充缩略图槽位 + 实时计数；仅填充该厅真实不重复图片，绝不机械重复凑格） */
  function renderHallCardHTML(h, slotCount) {
    const slots = [];
    const realSlots = Math.min(slotCount, h.items.length);
    for (let s = 0; s < slotCount; s++) {
      if (s < realSlots) {
        const it = h.items[s];
        slots.push(`<div class="io-slot" data-hall="${h.key}" data-slot="${s}"><img src="${it.thumb || it.photo}" alt=""></div>`);
      } else {
        slots.push(`<div class="io-slot is-empty" aria-hidden="true"></div>`);
      }
    }
    return `
      <div class="io-card" data-hall="${h.key}" style="--hc:${h.accent}">
        <div class="io-card-h">
          <span class="io-card-name"><i>${h.icon}</i><b>${M.esc(h.cn)}</b></span>
          <strong class="io-card-num" data-hcount="${h.key}">0</strong>
        </div>
        <div class="io-slots">${slots.join("")}</div>
      </div>`;
  }

  function play(opts) {
    if (playing || !M.ready) return;
    if (M.tour && M.tour.active()) M.tour.stop();
    const o = opts || {};
    const targetDur = [30, 38, 90, 180].includes(+o.dur) ? +o.dur : (M.tour ? M.tour.mode() : 38);

    
    M.score?.begin(targetDur);
    const guide = $("#tourGuide"); if (guide) guide.classList.add("dismissed");

    if (M.initGlobe) M.initGlobe();
    if (M.initGallery) M.initGallery();
    if (M.initWall) M.initWall();
    if (M.initFilm) M.initFilm();
    if (M.initPassport) M.initPassport();
    M.globe.setAutoOpen(false);
    M.globe.close();
    M._globeSeen=true;
    M.setAct(0, true);
    M.globe.setTourBlank();
    M.tour.preload(targetDur);

    playing = true;
    document.body.classList.add("intro-playing");

    const halls = getActiveHalls();
    const hallByKey = Object.fromEntries(halls.map(h => [h.key, h]));
    const mid = Math.ceil(halls.length / 2);
    const leftHalls = halls.slice(0, mid);
    const rightHalls = halls.slice(mid);

    const W = window.innerWidth, H = window.innerHeight;
    const rawTotal = M.S.scanned || M.S.total || M.photos.length;
    const vidTotal = M.videos.length;
    const fileTotal = rawTotal;
    const dupTotal = M.S.duplicates || 0;
    const blurTotal = Math.max(0,(M.S.scanned||fileTotal) - dupTotal - M.photos.length - vidTotal);
    const selectedTotal = M.photos.length + vidTotal;
    const slotCount = 10; // 每张展厅卡内 5×2 = 10 格实时缩略图，视觉饱满清晰

    // 计算各展厅按原始总张数等比例的实时分拣显示数（展示全部原片自动分流过程）
    const photoSum = halls.reduce((a, h) => a + h.items.length, 0) || 1;
    const keepRawBudget = Math.max(selectedTotal, rawTotal - dupTotal - blurTotal);
    const hallTargets = {};
    halls.forEach(h => {
      hallTargets[h.key] = h.items.length;
    });

    const stage = document.createElement("div");
    stage.id = "introStage";
    stage.className = "intro-stage io-stage";
    stage.setAttribute("aria-label", "照片星球实时自动分类开场动画");

    stage.innerHTML = `
      <header class="io-top">
        <div class="io-title">
          <span class="io-kicker">TRAVEL MUSEUM CURATOR · 选片回放</span>
          <h2>行旅相册 · <em>自动归类</em></h2>
        </div>
        <div class="io-stats">
          <div class="io-stat"><span>已扫描</span><b>${rawTotal.toLocaleString("en-US")}</b></div>
          <div class="io-stat"><span>入选视频</span><b>${vidTotal}</b></div>
          <div class="io-stat hi"><span>入选照片</span><b id="ioDoneNum">0</b></div>
          <div class="io-stat hi"><span>整理进度</span><b id="ioPctNum">0%</b></div>
        </div>
        <div class="io-top-right">
          <span class="io-live" id="ioLiveTag"><i></i>选片回放</span>

        </div>
        <div class="io-pbar"><i id="ioPbarFill"></i></div>
      </header>

      <div class="io-arena" id="ioArena">
        <div class="io-col io-left">
          ${leftHalls.map(h => renderHallCardHTML(h, slotCount)).join("")}
        </div>
        <div class="io-center" id="ioCenter">
          <div class="io-sphere-halo"></div>
          <div class="io-sphere-ring"></div>
          <div class="io-sphere-ring r2"></div>
        </div>
        <div class="io-col io-right">
          ${rightHalls.map(h => renderHallCardHTML(h, slotCount)).join("")}
        </div>
      </div>

      <footer class="io-bottom">
        <div class="io-dedup" id="ioDupCard" data-bin="dup">
          <span class="io-dd-ico">♻️</span>
          <div><b>重复副本过滤</b><small>自动折叠连拍与重复原图</small></div>
          <strong id="ioDupNum">0</strong>
        </div>
        <div class="io-dedup" id="ioBlurCard" data-bin="blur">
          <span class="io-dd-ico">🔍</span>
          <div><b>其余未展出</b><small>仅隐藏不入馆 · 绝不删原图</small></div>
          <strong id="ioBlurNum">0</strong>
        </div>
        <div class="io-cta-pill" id="ioCtaPill">
          <span class="io-cta-burst"></span>
          <b id="ioCtaText">精选 ${M.photos.length} 张照片 · 即将开馆</b>
        </div>
      </footer>

      <div class="io-particles" id="ioParticles"></div>

      <div class="in-vortex" id="inVortex" aria-hidden="true">
        <div class="in-vring"></div>
        <div class="in-vring r2"></div>
        <div class="in-vcore"></div>
      </div>
    `;

    document.body.appendChild(stage);
    stageEl = stage;

    $("#skipIntro").onclick=()=>skip(true,targetDur);
    keyHandler=e=>{
      if(M.state.touring)return;
      if(e.key==="Escape"||e.code==="Space"){
        e.preventDefault();e.stopImmediatePropagation();
        if(!e.repeat) e.key==="Escape"?cancel():togglePause();
      }
    };
    document.addEventListener("keydown", keyHandler, true);

    /* ---------- 测量中心照片球坐标 & 周围展厅缩略图槽位坐标 ---------- */
    const centerRect = stage.querySelector("#ioCenter").getBoundingClientRect();
    const cx = centerRect.left + centerRect.width / 2;
    const cy = centerRect.top + centerRect.height / 2;
    const sphereR = Math.max(125, Math.min(205, Math.min(centerRect.width, centerRect.height) * 0.44));

    const slotMap = {};
    halls.forEach(h => { slotMap[h.key] = []; });
    stage.querySelectorAll(".io-slot[data-hall]").forEach(el => {
      const r = el.getBoundingClientRect();
      slotMap[el.dataset.hall].push({
        el,
        x: r.left + r.width / 2,
        y: r.top + r.height / 2,
        w: r.width,
        h: r.height
      });
    });

    const dupRect = stage.querySelector("#ioDupCard").getBoundingClientRect();
    const blurRect = stage.querySelector("#ioBlurCard").getBoundingClientRect();
    const hallCardEls = Object.fromEntries([...stage.querySelectorAll(".io-card")].map(el => [el.dataset.hall, el]));
    const hallCountEls = Object.fromEntries([...stage.querySelectorAll("[data-hcount]")].map(el => [el.dataset.hcount, el]));

    /* ---------- 在正中央构建 3D 斐波那契旋转照片球（108 张真实旅途照片） ---------- */
    const pWrap = stage.querySelector("#ioParticles");
    const srcPhotos = M.photos.filter(p => p && (p.thumb || p.photo || p.src));
    const TOTAL_NODES = 108;
    const tileSize = Math.max(36, Math.min(52, Math.round(sphereR * 0.27)));
    const nodes = [];
    const frag = document.createDocumentFragment();
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    // 为每张真实槽位保证有一张对应真实照片飞入（绝不重复填同图 + 其余照片持续飞入展厅加强流光感 + 16 张飞入底部去重过滤）
    const assignments = [];
    halls.forEach(h => {
      const realSlots = Math.min(slotCount, h.items.length);
      for (let s = 0; s < realSlots; s++) {
        assignments.push({ kind: "slot", hall: h.key, slotIdx: s, photo: h.items[s] });
      }
    });
    while (assignments.length < TOTAL_NODES) {
      const h = halls[assignments.length % halls.length];
      const it = h.items[(assignments.length * 3) % h.items.length];
      assignments.push({ kind: "extra", hall: h.key, photo: it });
    }

    // 确定性打散顺序，让照片球表面五彩斑斓、飞行波次四面八方同时飞出！
    const order = assignments.map((a, i) => ({ a, key: (i * 73 + 19) % 109 }))
      .sort((x, y) => x.key - y.key)
      .map(x => x.a);

    order.forEach((asg, i) => {
      const yNorm = 1 - (i / Math.max(1, TOTAL_NODES - 1)) * 2;
      const rad = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
      const theta = goldenAngle * i;
      const sx = Math.cos(theta) * rad;
      const sy = yNorm;
      const sz = Math.sin(theta) * rad;

      const div = document.createElement("div");
      div.className = "io-photo" + (asg.kind === "dup" || asg.kind === "blur" ? " is-dedup" : "");
      div.style.width = tileSize + "px";
      div.style.height = tileSize + "px";
      const hm = hallByKey[asg.hall];
      div.style.setProperty("--hc", asg.kind === "dup" || asg.kind === "blur" ? "#8c96a4" : (hm ? hm.accent : "#e8c474"));
      div.innerHTML = `<img src="${asg.photo.thumb || asg.photo.photo}" alt="">`;
      frag.appendChild(div);

      // 计算发射时间：前 0.22s 展示完整旋转照片球，0.22s → 2.45s 持续高频向四周展厅喷射飞出！
      const launchAt = 0.22 + (i / TOTAL_NODES) * 2.15;
      const flyDur = 0.44 + (i % 5) * 0.03;

      let tx = cx, ty = cy, targetSlot = null;
      if (asg.kind === "slot" && slotMap[asg.hall] && slotMap[asg.hall][asg.slotIdx]) {
        targetSlot = slotMap[asg.hall][asg.slotIdx];
        tx = targetSlot.x; ty = targetSlot.y;
      } else if (asg.kind === "extra" && hallCardEls[asg.hall]) {
        const cr = hallCardEls[asg.hall].getBoundingClientRect();
        tx = cr.left + cr.width * (0.25 + ((i * 29) % 50) / 100);
        ty = cr.top + cr.height * (0.4 + ((i * 17) % 45) / 100);
      } else if (asg.kind === "dup") {
        tx = dupRect.left + dupRect.width * 0.5;
        ty = dupRect.top + dupRect.height * 0.5;
      } else {
        tx = blurRect.left + blurRect.width * 0.5;
        ty = blurRect.top + blurRect.height * 0.5;
      }

      // 弧线中段控制点（给飞行轨迹自然优雅的抛出弧度）
      const ctrlX = (cx + tx) / 2 + (tx < cx ? -36 : 36);
      const ctrlY = Math.min(cy, ty) - 48 - (i % 4) * 14;

      nodes.push({
        el: div, sx, sy, sz,
        asg, targetSlot,
        launchAt, flyDur,
        tx, ty, ctrlX, ctrlY,
        startX: cx, startY: cy,
        launched: false, landed: false,
        rot: ((i * 37) % 24) - 12
      });
    });
    pWrap.appendChild(frag);

    /* ---------- 60fps 真实 3D 照片球旋转 + 贝塞尔曲线向外分拣引擎 ---------- */

    const state = { progress: 0 };

    function tickSphere(now) {
      if (!playing) return;
      const elapsed = tl ? tl.time() : 0;
      if(!M.state.touring)M.score?.tick(elapsed);
      if(tl?.paused()){rafId=requestAnimationFrame(tickSphere);return;}
      const angleY = elapsed * 0.85;
      const angleX = Math.sin(elapsed * 0.6) * 0.22;
      const cosY = Math.cos(angleY), sinY = Math.sin(angleY);
      const cosX = Math.cos(angleX), sinX = Math.sin(angleX);
      // 随进度推进，中心球体半径随剩余照片数自然略微收缩
      const remainRatio = Math.max(0.28, 1 - Math.max(0, (elapsed - 0.25) / 2.65) * 0.62);
      const curR = sphereR * remainRatio;

      for (let i = 0; i < nodes.length; i++) {
        const nd = nodes[i];
        if (nd.landed) continue;

        if (elapsed < nd.launchAt) {
          // 球面上 3D 绕轴公转
          const rx = nd.sx * cosY - nd.sz * sinY;
          const rz1 = nd.sx * sinY + nd.sz * cosY;
          const ry = nd.sy * cosX - rz1 * sinX;
          const rz = nd.sy * sinX + rz1 * cosX;
          const depth = (rz + 1.35) / 2.35; // 0.15 .. 1.0
          const px = cx + rx * curR - tileSize / 2;
          const py = cy + ry * curR - tileSize / 2;
          const sc = 0.56 + depth * 0.58;
          nd.startX = px + tileSize / 2;
          nd.startY = py + tileSize / 2;
          nd.el.style.transform = `translate3d(${px.toFixed(1)}px,${py.toFixed(1)}px,0) scale(${sc.toFixed(3)}) rotate(${(nd.rot * 0.4).toFixed(1)}deg)`;
          nd.el.style.zIndex = String(10 + Math.round(depth * 90));
          nd.el.style.opacity = (0.48 + depth * 0.52).toFixed(2);
        } else {
          if (!nd.launched) {
            nd.launched = true;
            nd.el.classList.add("flying");
            nd.el.style.zIndex = "140";
          }
          const u = Math.min(1, (elapsed - nd.launchAt) / nd.flyDur);
          // 平滑加减速曲线 (cubic ease-in-out)
          const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
          const inv = 1 - e;
          const bx = inv * inv * nd.startX + 2 * inv * e * nd.ctrlX + e * e * nd.tx;
          const by = inv * inv * nd.startY + 2 * inv * e * nd.ctrlY + e * e * nd.ty;
          const sc = 1.08 - e * 0.34;
          const op = u > 0.86 ? (1 - u) / 0.14 : 1;
          nd.el.style.transform = `translate3d(${(bx - tileSize / 2).toFixed(1)}px,${(by - tileSize / 2).toFixed(1)}px,0) scale(${sc.toFixed(3)}) rotate(${(nd.rot * inv).toFixed(1)}deg)`;
          nd.el.style.opacity = op.toFixed(2);

          if (u >= 1) {
            nd.landed = true;
            nd.el.style.display = "none";
            if (nd.targetSlot && nd.targetSlot.el) {
              nd.targetSlot.el.classList.add("filled");
            }
            const cardEl = hallCardEls[nd.asg.hall];
            if (cardEl && nd.asg.kind === "slot") {
              cardEl.classList.remove("hit");
              void cardEl.offsetWidth;
              cardEl.classList.add("hit");
            }
          }
        }
      }

      if (elapsed < 3.4) {
        rafId = requestAnimationFrame(tickSphere);
      }
    }
    rafId = requestAnimationFrame(tickSphere);

    /* ---------- 精确主时间轴：实时数字狂飙 + 100% 确认 + 无缝星光跃迁进 3D 地球博物馆 ---------- */
    const doneEl = stage.querySelector("#ioDoneNum");
    const pctEl = stage.querySelector("#ioPctNum");
    const fillEl = stage.querySelector("#ioPbarFill");
    const dupEl = stage.querySelector("#ioDupNum");
    const blurEl = stage.querySelector("#ioBlurNum");
    const liveTag = stage.querySelector("#ioLiveTag");
    const ctaPill = stage.querySelector("#ioCtaPill");

    tl = gsap.timeline({
      onComplete: () => { cleanup(); }
    });
    gsap.ticker.lagSmoothing(0);

    // 0.00s – 0.18s 整体明快切入
    tl.fromTo(stage, { opacity: 0 }, { opacity: 1, duration: 0.16, ease: "power2.out" }, 0);

    // 0.25s – 2.82s：总进度 0% → 100%、各展厅实时数字 + 底部去重数字同步狂飙
    tl.to(state, {
      progress: 1,
      duration: 2.55,
      ease: "power1.inOut",
      onUpdate: () => {
        const p = state.progress;
        if (doneEl) doneEl.textContent = String(Math.round(p * M.photos.length));
        if (pctEl) pctEl.textContent = Math.round(p * 100) + "%";
        if (fillEl) fillEl.style.width = (p * 100).toFixed(1) + "%";
        if (dupEl) dupEl.textContent = String(Math.round(p * dupTotal));
        if (blurEl) blurEl.textContent = String(Math.round(p * blurTotal));
        halls.forEach(h => {
          const el = hallCountEls[h.key];
          if (el) el.textContent = String(Math.round(p * hallTargets[h.key]));
        });
      }
    }, 0.25);

    // 分类期间柔和清脆的分拣节拍音
    for (let k = 0; k < 7; k++) {
      tl.call(() => { if (M.sound) M.sound("click"); }, null, 0.35 + k * 0.34);
    }

    // 2.85s：100% 整理完成！所有展厅齐刷刷亮金、底部「跃迁 3D 博物馆」高光激活
    tl.call(() => {
      if (liveTag) { liveTag.classList.add("done"); liveTag.innerHTML = "<i></i>分类完成 100%"; }
      if (ctaPill) ctaPill.classList.add("ready");
      stage.querySelectorAll(".io-card").forEach(c => c.classList.add("done"));
      if (M.sound) M.sound("whoosh");
    }, null, 2.84);

    // 3.35s – 4.25s：两侧六大展厅收束汇聚回屏幕正中，点亮金蓝星光漩涡 → 直接接管 3D 地球微电影！
    tl.to(".io-left", { x: 180, scale: 0.45, opacity: 0, filter: "blur(8px)", duration: 0.48, ease: "power3.in" }, 3.36)
      .to(".io-right", { x: -180, scale: 0.45, opacity: 0, filter: "blur(8px)", duration: 0.48, ease: "power3.in" }, 3.36)
      .to([".io-top", ".io-bottom", ".io-center"], { opacity: 0, scale: 0.92, duration: 0.38, ease: "power2.in" }, 3.40)
      .set("#inVortex", { opacity: 1 }, 3.48)
      .fromTo("#inVortex .in-vring", { scale: 0.2, opacity: 0.95 }, { scale: 3.4, opacity: 0, duration: 0.7, stagger: 0.1, ease: "power2.out" }, 3.50)
      .fromTo("#inVortex .in-vcore", { scale: 0.3, opacity: 0.9 }, { scale: 2.2, opacity: 0, duration: 0.6, ease: "power2.out" }, 3.52)
      .call(() => {
        if (M.tour && !M.tour.active()) M.tour.start(targetDur,3.66);
      }, null, 3.66)
      .to(stage, { opacity: 0, duration: 0.52, ease: "power2.out" }, 3.74);
  }

  function cancel(){
    M.score?.stop();
    cleanup();
    M.globe.setTourProgress(-1,0);
    M.setAct(1,true);
  }
  function togglePause(){
    if(!playing||!tl||M.state.touring)return;
    const hold=!tl.paused();
    tl.paused(hold); M.score?.pause(hold);
    document.body.classList.toggle("intro-paused",hold);
    $("#tourPause").textContent=hold?"▶ 继续":"⏸ 暂停";
  }
  M.intro = { cancel,togglePause,
    play,
    skip,
    active: () => playing
  };

  document.addEventListener("DOMContentLoaded", () => {
    const btn = $("#introBtn");
    if (btn) {
      btn.addEventListener("click", () => {
        const dur = M.tour ? M.tour.mode() : 38;
        play({ dur });
      });
    }
    try {
      const sp = new URLSearchParams(location.search);
      const iv = sp.get("intro");
      if (iv) {
        const durParam = parseInt(sp.get("dur") || "", 10);
        const dur = [30, 38, 90, 180].includes(durParam) ? durParam : 38;
        const boot = () => {
          if (!M.ready) { setTimeout(boot, 80); return; }
          if (M.tour && M.tour.setMode) M.tour.setMode(dur);
          if (iv === "ready") showReadyCurtain(dur);
          else play({ dur });
        };
        setTimeout(boot, 160);
      }
    } catch (e) {}
  });
})();

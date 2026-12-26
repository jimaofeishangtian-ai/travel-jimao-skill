/* 第六幕：导演级一键微电影引擎（30s 快剪 / 38s 旅行精华 / 90s 快节奏沉浸微电影 / 3min 完整纪录片 · 照片快切蒙太奇 + 视频动静交错 + 电影回忆字幕） */
"use strict";
(function () {
  const M = window.MUSEUM, D = M.D, $ = M.$, $$ = M.$$;
  let tl = null, filmTween = null, paused = false, idleTimer = null, draggingBar = false;
  let selectedDur = 38;
  let activeTotal = 38, lead=0;
  let speed=1,runLength=38;
  const shown = t=>lead+t/speed;
  const fromRatio = r=>Math.max(0,(r*runLength-lead)*speed);
  let actMarks = [0, 50.5, 65.5, 74.0, 81.5];
  let cityPlan = [];

  const fmtTime = s => {
    const t = Math.max(0, Math.min(Math.round(runLength), Math.floor(s)));
    return String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0");
  };

  /* ---------- 电影回忆字幕控制 ---------- */
  function showSub(kicker, line, topCenter) {
    const box = $("#cinemaSub"), kEl = $("#csKicker"), lEl = $("#csLine");
    if (!box || !kEl || !lEl) return;
    if (!line) { hideSub(); return; }
    box.classList.toggle("top-center", !!topCenter);
    kEl.textContent = kicker || "";
    kEl.style.display = kicker ? "block" : "none";
    lEl.textContent = line;
    box.setAttribute("aria-hidden", "false");
    box.classList.add("show");
  }
  function hideSub() {
    const box = $("#cinemaSub");
    if (!box) return;
    box.classList.remove("show");
    box.setAttribute("aria-hidden", "true");
  }

  /* ---------- 智能导演剧本读取 / 自动兜底生成（跨用户、跨模型通用） ---------- */
  function getDirectorScript() {
    const sc = D.directorScript || {};
    const route = D.route || [];
    const autoHeroIds = new Set(
      route
        .map(id => M.cityById[id])
        .filter(Boolean)
        .sort((a, b) => ((b.videos || []).length * 4 + (b.items || []).length) - ((a.videos || []).length * 4 + (a.items || []).length))
        .slice(0, Math.min(8, Math.max(4, Math.ceil(route.length * 0.45))))
        .map(c => c.id)
    );
    return {
      opening: sc.opening || {
        kicker: `行旅档案 · ${D.footprint.countryCount ?? 0} 国 ${D.footprint.cityCount || route.length} 城`,
        line: "把散落在相册里的山海、灯火与欢笑，按时间重新连成一条线。"
      },
      cities: sc.cities || {},
      autoHeroIds,
      acts: sc.acts || {
        gallery:  { kicker: "第二幕 · 3D 影像画廊", line: "换一个维度，与走过的风景、烟火和生灵重逢。" },
        spectrum: { kicker: "第三幕 · 旅行之最 · 人生高光榜", line: "跨越山海与昼夜，每一项数字背后都是滚烫的实拍记忆。" },
        film:     { kicker: "第四幕 · 器材与画质档案", line: "镜头不断迭代，陪你看世界的眼睛始终炽热。" },
        passport: { kicker: "终章 · 个人旅行护照", line: "一枚枚签证章落纸成印 · 山海有期，下一站见。" }
      }
    };
  }

  /* 选择城市代表镜头。 */
  function pickCityBeats(city, scriptEntry, maxBeats) {
    const items = (city && city.items) || [];
    if (!items.length) return [];
    const byId = Object.fromEntries(items.map(x => [x.id, x]));
    const picks = [];
    const used = new Set();
    const pushItem = it => {
      if (!it || used.has(it.id)) return;
      used.add(it.id);
      picks.push(it);
    };
    items.filter(it=>D.must?.includes(it.id)).forEach(pushItem);
    if(maxBeats===1)pushItem(items.find(it=>it.type==="video"));
    if (scriptEntry && Array.isArray(scriptEntry.beats)) {
      scriptEntry.beats.forEach(id => pushItem(byId[id]));
    }
    const photos = items.filter(x => x.type !== "video");
    const vids = items.filter(x => x.type === "video");
    if (!picks.length && photos.length) pushItem(photos[0]);
    if (maxBeats >= 2 && vids.length) pushItem(vids[0]);

    // 先跨不同展厅轮询挑图（让同城既有风景、又有美食/文博/生灵/人像）
    const byHall = {};
    photos.forEach(p => {
      const hk = M.hallKeyOf(p);
      if (!byHall[hk]) byHall[hk] = [];
      byHall[hk].push(p);
    });
    const hallKeys = Object.keys(byHall);
    let round = 0;
    while (picks.length < maxBeats && round < 12) {
      let added = false;
      for (const hk of hallKeys) {
        if (picks.length >= maxBeats) break;
        const p = byHall[hk][round];
        if (p && !used.has(p.id)) { pushItem(p); added = true; }
      }
      if (!added) break;
      round++;
    }
    for (const v of vids) { if (picks.length >= maxBeats) break; pushItem(v); }
    return picks.slice(0, maxBeats);
  }

  // 相片分配剩余时长，视频尽量按原片段长度放完。
  function computeBeatTimings(beats,start,seconds,scale){
    let cur=start;
    return beats.map(item=>{
      const dur=seconds(item)*scale;
      const beat={item,at:cur,end:cur+dur,dur};
      cur+=dur;return beat;
    });
  }

  // 首次播放包含 3.66 秒的分类片头。先用实际秒数分配镜头，再换算 GSAP 时间。
  function buildSchedule(dur,head=3.66) {
    const script=getDirectorScript(), route=(D.route||[]).filter(id=>M.cityById[id]?.items?.length);
    const ratio=dur/(dur-head),short=dur===30,quick=dur<=38;
    // 地球段使用实际时钟。第一个地点在地球开始后半秒出现。
    const orbit=short?2.85:dur===38?3.34:3.8;
    const preset=short?[18.6,25.5,25.5,25.5]:dur===38?[22.6,28.2,31.4,33.8]:
      dur===90?[56,69,77,82]:[118,142,154,166];
    const open=orbit*ratio;
    const [cityEnd,spec,film,pass]=preset.map(t=>(t-head)*ratio);
    const cfg={open,cityEnd,gal:cityEnd+.08,spec,film,pass,total:dur};
    const pins=D.must||[];
    if(short&&pins.length){
      cfg.spec=film-Math.max(1.5,pins.length*1.15)*ratio;
      cfg.cityEnd=Math.min(cityEnd,cfg.spec-1.5*ratio);cfg.gal=cfg.cityEnd+.08;
    }
    if(!short&&pins.length>2){
      cfg.spec=film-Math.max((film-spec)/ratio,pins.length*(quick?1.15:1.65))*ratio;
      cfg.cityEnd=Math.min(cityEnd,cfg.spec-(quick?3.3:6)*ratio);cfg.gal=cfg.cityEnd+.08;
    }
    if(!route.length){
      // 没有拍摄地点时直接接画廊，保留原画廊时长，绝不显示虚构航线。
      const saved=cfg.gal-.2;
      for(const k of ["spec","film","pass","total"])cfg[k]-=saved;
      cfg.open=0;cfg.gal=.2;cfg.cityEnd=.1;
    }
    const budget=(cfg.cityEnd-cfg.open)/ratio;
    // 以 V4 的 0.8 倍速度为基准，连续视频留出完整动作的时间。
    const photo=quick ? .70 : dur===90 ? .99 : 1.53;
    const clip=short?1.15:quick?1.45:dur===90?2.26:3;
    const cost=it=>it.type==="video"?Math.min(clip,it.duration||clip):photo;
    const limit=Math.min(route.length,Math.max(1,Math.floor(budget/(short?1.08:quick?.9:1.6))));
    const chosen=new Set();
    if(limit){
      chosen.add(0);
      if(limit>1)chosen.add(route.length-1);
      while(chosen.size<limit){
        let best=-1,rank=-1;
        route.forEach((id,i)=>{
          if(chosen.has(i))return;
          const distance=Math.min(...Array.from(chosen,j=>Math.abs(j-i)));
          const score=distance+(M.cityById[id].videos?.length ? .3 : 0);
          if(score>rank){best=i;rank=score}
        });
        chosen.add(best);
      }
    }
    const groups=Array.from(chosen).sort((a,b)=>a-b).map(i=>{
      const id=route[i],city=M.cityById[id],entry=script.cities[id]||{};
      const candidates=pickCityBeats(city,entry,city.items.length);
      const video=candidates.find(it=>it.type==="video");
      const cover=candidates.find(x=>x.type!=="video");
      const first=quick&&video&&i!==0?video:cover||video;
      const queue=[...new Set([first,video,...candidates,...city.items].filter(Boolean))];
      return {id,city,entry,raw:[queue.shift()],queue};
    });
    let used=groups.reduce((n,g)=>n+cost(g.raw[0]),0);
    const ranked=[...groups].sort((a,b)=>b.queue.length-a.queue.length);
    for(let round=0;round<100&&used<budget;round++){
      let added=false;
      for(const g of ranked){
        const i=g.queue.findIndex(x=>used+cost(x)<=budget+photo*.4);
        if(i<0)continue;
        const it=g.queue.splice(i,1)[0];g.raw.push(it);used+=cost(it);added=true;
      }
      if(!added)break;
    }
    // 素材不足时提前结束城市段，避免定格或将同一视频重复播放。
    const factor=Math.min(1.16,budget/Math.max(.01,used));
    const duration=it=>cost(it)*factor;
    if(used>0&&budget>used*factor+.01){
      const saved=(budget-used*factor)*ratio;
      for(const k of ["cityEnd","gal","spec","film","pass","total"])cfg[k]-=saved;
    }
    cfg.speed=ratio;
    let cursor=open;
    const plan=groups.map(({id,city,entry,raw})=>{
      const start=cursor;
      const beats=computeBeatTimings(raw,start,duration,ratio);
      cursor=beats.at(-1)?.end||start;
      return {id,idx:D.route.indexOf(id),start,end:cursor,span:cursor-start,isHero:!!entry.hero,
        beats,kicker:[city.years,city.name].filter(Boolean).join(" · "),line:entry.line||city.note||""};
    });
    return {cfg,script,plan};
  }

  function actForTime(sec) {
    for (let i = actMarks.length - 1; i >= 0; i--) {
      if (sec >= actMarks[i]) return i;
    }
    return 0;
  }

  function syncDock(sec) {
    M.score?.tick(shown(sec));
    const pct = Math.max(0, Math.min(100, (shown(sec) / runLength) * 100));
    const fill = $("#tourFill"), knob = $("#tourKnob"), tm = $("#tourTime"), bar = $("#tourBar");
    if (fill) fill.style.width = pct.toFixed(2) + "%";
    if (knob) knob.style.left = pct.toFixed(2) + "%";
    if (tm) tm.textContent = `${fmtTime(shown(sec))} / ${fmtTime(Math.round(runLength))}`;
    if (bar) {
      bar.setAttribute("aria-valuemax", String(Math.round(runLength)));
      bar.setAttribute("aria-valuenow", String(Math.round(shown(sec))));
    }
    if(D.must?.length){
      const idx=Math.floor((sec-actMarks[2])/(actMarks[3]-actMarks[2])*D.must.length);
      M.pinned?.(D.must[idx]||null)
    }
    const curAct = actForTime(sec);
    $$("#tourDock .td-act").forEach((b, i) => b.classList.toggle("on", i === curAct));
  }

  function wakeControls() {
    if (M.state.touring) $("#tourDock").style.opacity="1";
  }
  function syncPauseUI() {
    const dockBtn = $("#tourPause"), topBtn = $("#tourPauseTop");
    if (dockBtn) {
      dockBtn.textContent = paused ? "▶ 继续" : "⏸ 暂停";
      dockBtn.classList.toggle("is-paused", paused);
    }
    if (topBtn) {
      topBtn.textContent = paused ? "▶ 继续 · 空格" : "⏸ 暂停 · 空格";
      topBtn.classList.toggle("is-paused", paused);
    }
    document.body.classList.toggle("tour-paused", paused);
  }

  function syncPausedMedia(isPaused) {
    $$("#museum video").forEach(v => {
      try {
        if (isPaused) {
          if (!v.paused) { v.dataset.wasPlaying = "1"; v.pause(); }
        } else if (v.dataset.wasPlaying === "1") {
          delete v.dataset.wasPlaying;
          v.play().catch(() => {});
        }
      } catch (e) {}
    });
    const video=$("#mustShow video");
    if(video){if(isPaused)video.pause();else video.play().catch(()=>{})}
    if (filmTween) filmTween.paused(isPaused);
    if (M.setAudioPaused) M.setAudioPaused(isPaused);
  }

  function togglePause() {
    if (!tl || !M.state.touring) return;
    paused = !paused;M.score?.pause(paused);
    tl.paused(paused);
    syncPauseUI();
    syncPausedMedia(paused);
    M.globe?.pauseFlight(paused);
    if (paused) {
      clearTimeout(idleTimer);
      const dock = $("#tourDock"), ctrl = $("#tourTopCtrl");
      if (dock) gsap.to(dock, { opacity: 1, duration: .18, overwrite: "auto" });
      if (ctrl) gsap.to(ctrl, { opacity: 1, duration: .18, overwrite: "auto" });
    } else {
      wakeControls();
    }
  }

  function seek(sec) {
    if (!tl || !M.state.touring) return;
    const target = Math.max(0, Math.min((runLength-lead)*speed - .05, sec));
    const wantAct = actForTime(target);
    const script = getDirectorScript();
    tl.seek(target, true);
    if (M.state.act !== wantAct) M.setAct(wantAct, true);

    if (wantAct === 0 && M.globe) {
      const hit = cityPlan.find(cp => target >= cp.start && target < cp.end);
      if (hit) {
        if (M.globe.setTourProgress) M.globe.setTourProgress(hit.idx, 0);
        else if (M.globe.setTourRouteIdx) M.globe.setTourRouteIdx(hit.idx);
        M.globe.focus(hit.id, false, { dur: .32, zoomMul: .72, silentSound: true });
        const beat = hit.beats.find(b => target >= b.at && target < b.end) || hit.beats[hit.beats.length - 1];
        if (beat && M.globe.showDrawerItem) M.globe.showDrawerItem(beat.item.id);
        if (activeTotal > 38 && hit.line && hit.span>2) {
          showSub(hit.kicker + (hit.beats.some(b => b.item.type === "video") ? " · 动静回忆" : ""), hit.line, false);
        } else hideSub();
      } else {
        M.globe.close();
        if (target < (cityPlan[0] ? cityPlan[0].start : 2)) {
          if (M.globe.setTourBlank) M.globe.setTourBlank();
          M.globe.orbit(target/Math.max(.001,cityPlan[0]?.start||1),(cityPlan[0]?.start||1)/speed);hideSub();
        } else {
          if (M.globe.setTourProgress) M.globe.setTourProgress(-1, 0);
          hideSub();
        }
      }
    } else if (wantAct === 1 && M.gallery) {
      const span = actMarks[2] - actMarks[1];
      const frac = (target - actMarks[1]) / Math.max(1, span);
      if(activeTotal===30)M.gallery.setForm(span/speed<=2.8||frac<.48?"wall":"cover",true,.45,.005);
      else if (frac < .18) M.gallery.setForm("ring", true, .45, .005);
      else if (frac < .36) M.gallery.setForm(span>5.2?"tunnel":"ring", true, .45, .005);
      else if (frac < .57) M.gallery.setForm("wall", true, .45, .005);
      else M.gallery.setForm("cover", true, .45, .005);
      if (activeTotal > 30) showSub(script.acts.gallery.kicker, script.acts.gallery.line, true);
      else hideSub();
    } else if (wantAct === 2 && M.wall) {
      const span = Math.max(1, actMarks[3] - actMarks[2]);
      const frac = Math.max(0, Math.min(0.999, (target - actMarks[2]) / span));
      const allAw = M.wall.awards ? M.wall.awards() : [];
      const idx = allAw.length ? Math.floor(frac * allAw.length) : 0;
      const aw = M.wall.spotlight ? M.wall.spotlight(idx) : null;
      if (aw) showSub(`第三幕 · 旅行之最 · ${aw.badge}`, `${aw.stat} · ${aw.title} — ${aw.sub}`, true);
      else if (activeTotal > 30) showSub(script.acts.spectrum.kicker, script.acts.spectrum.line, true);
      else hideSub();
    } else if (wantAct === 3 && M.film) {
      M.film.scrollToLast(.5);
      if (activeTotal > 30) showSub(script.acts.film.kicker, script.acts.film.line, true);
      else hideSub();
    } else if (wantAct === 4 && M.passport) {
      const passProgress = (target - actMarks[4]) / Math.max(1,(runLength-lead)*speed-actMarks[4]);
      if (passProgress >= .72 && M.passport.revealAll) M.passport.revealAll();
      else if (passProgress >= .08) M.passport.open(0, .22);
      else M.passport.reset();
      if (activeTotal > 30) showSub(script.acts.passport.kicker, script.acts.passport.line, true);
      else hideSub();
    }
    syncDock(target);
    wakeControls();
  }

  function moveCursor(el, pulse) {
    const cur = $("#tourCursor");
    if (!el) return;
    const r = el.getBoundingClientRect();
    gsap.to(cur, { x: r.left + r.width / 2 - 9, y: r.top + r.height / 2 - 9, duration: .36, ease: "power2.out" });
    if (pulse !== false) gsap.fromTo(cur, { scale: 1 }, { scale: .55, duration: .11, yoyo: true, repeat: 1, delay: .32 });
  }

  function dismissGuide() {
    const g = $("#tourGuide");
    if (g) g.classList.add("dismissed");
  }

  function setMode(dur) {
    const d = [30, 38, 90, 180].includes(+dur) ? +dur : 38;
    selectedDur = d;
    if($("#durationText"))$("#durationText").textContent=d===180?"3分钟":d+"秒";
    $$("#tourModes .tm-btn").forEach(b => b.classList.toggle("active", +b.dataset.dur === d));
  }

  const warm=new Map();
  function prime(plan,start){
    const urls=plan.slice(start,start+3).flatMap(cp=>cp.beats.slice(0,3).map(b=>b.item.type==="video"?b.item.poster:b.item.photo||b.item.src)).filter(Boolean);
    for(const k of warm.keys())if(!urls.includes(k))warm.delete(k);
    for(const url of urls)if(!warm.has(url)){
      const img=new Image();warm.set(url,img);img.src=url;img.decode?.().catch(()=>{});
    }
  }
  function start(overrideDur,head=0) {
    if (M.state.touring || !M.ready) return;
    dismissGuide();
    if (overrideDur) setMode(overrideDur);
    M.initGlobe(); M.initGallery(); M.initWall(); M.initFilm(); M.initPassport();
    const G = M.globe, GA = M.gallery, W = M.wall, F = M.film, P = M.passport;
    const { cfg, script, plan } = buildSchedule(selectedDur,head);
    if(!head)M.score?.begin(selectedDur);
    activeTotal = selectedDur;lead=head;speed=cfg.speed;runLength=shown(cfg.total);M.score?.until(runLength);
    cityPlan = plan;
    prime(plan,0);
    actMarks = [0, cfg.gal, cfg.spec, cfg.film, cfg.pass];

    $$("#tourDock .td-act").forEach((b, i) => { b.hidden=selectedDur===30&&(i===2||i===3);b.dataset.seek = String(actMarks[i] || 0); });

    M.state.touring = true;
    paused = false;
    syncPauseUI();
    document.body.classList.add("touring");
    window.dispatchEvent(new Event("resize"));
    gsap.to("#topbar", { opacity: 0, y: -64, duration: .45, ease: "power2.inOut", overwrite: "auto" });
    gsap.to("#foot", { opacity: 0, duration: .3, overwrite: "auto" });
    
    
    if (G.setAutoOpen) G.setAutoOpen(false);
    M.sound("whoosh");
    G.setAuto(false); G.close(); if(GA.hall()!=="all") GA.setHall("all",true);
    if (G.setTourBlank) G.setTourBlank();
    else if (G.setTourProgress) G.setTourProgress(-1, 0);
    if (GA && GA.setHall) GA.setHall("all", true);
    if (W && W.setFilter) W.setFilter("all");
    hideSub();

    const cur = $("#tourCursor");
    gsap.set(cur, { x: innerWidth * .5, y: innerHeight * .78, scale: 1 });
    syncDock(0);
    gsap.set("#tourDock", { opacity: .96 });

    clearTimeout(idleTimer);
    wakeControls();

    tl = gsap.timeline({ onComplete: ()=>{stop();M.onFilmEnd?.()}, onUpdate: () => syncDock(tl.time()) });
    gsap.ticker.lagSmoothing(0);
    const o = { t: 0 };

    // 镜头与进度条共用时钟，拖回开头、暂停和恢复都能回到同一经纬度。
    if(M.state.act!==0)M.setAct(0,true);
    if(plan.length){
      const first=M.cityById[plan[0].id];
      $("#orbitStats").textContent=$("#introCountries").textContent+" 国 · "+$("#introCities").textContent+" 城";
      $("#orbitFirst").textContent="第一站　"+first.name;
      G.orbit(0,cfg.open/speed);
      tl.to(o,{t:1,duration:cfg.open,ease:"none",onUpdate:()=>G.orbit(o.t,cfg.open/speed)},0);
    }
    /* ---------- 第一幕：高密度照片快切蒙太奇 + 实拍视频交错播放 + 版图渐进点亮与轨迹生长 ---------- */
    plan.forEach((cp,order) => {
      tl.call(() => {
        prime(plan,order);
        const flyDur = activeTotal <= 38 ? Math.min(.37, cp.span * .38) : Math.min(.58, cp.span * .32);
        if (G.setTourProgress) G.setTourProgress(cp.idx, flyDur);
        else if (G.setTourRouteIdx) G.setTourRouteIdx(cp.idx);
        G.focus(cp.id, false, { item:cp.beats[0]?.item.id,dur:flyDur,zoomMul:cp.isHero?.68:.74,silentSound:activeTotal===30&&cp.idx%3!==0 });
        if (activeTotal > 38 && cp.line&&cp.span>2) {
          showSub(cp.kicker + (cp.beats.some(b => b.item.type === "video") ? " · 动静回忆" : ""), cp.line, false);
        } else {
          hideSub();
        }
      }, null, cp.start);

      for (let bi = 1; bi < cp.beats.length; bi++) {
        const beat = cp.beats[bi];
        tl.call(() => {
          if (G.showDrawerItem) G.showDrawerItem(beat.item.id);
        }, null, beat.at);
      }
    });
    tl.call(() => { G.close(); if (G.setTourProgress) G.setTourProgress(-1, 0); else if (G.setTourRouteIdx) G.setTourRouteIdx(-1); hideSub(); }, null, cfg.cityEnd);

    const galSpan=cfg.spec-cfg.gal;
    tl.call(()=>{
      M.setAct(1,true);
      GA.setForm(activeTotal===30?"wall":"ring",true,.88,.006);
      if(activeTotal>30)showSub(script.acts.gallery.kicker,script.acts.gallery.line,true);
    },null,cfg.gal);
    if(activeTotal===30){
      if(galSpan/speed>2.8){
        tl.call(()=>GA.setForm("cover",true,.54,.003),null,cfg.gal+galSpan*.48);
        const count=Math.floor(galSpan*.52/(speed*.73));
        for(let k=1;k<count;k++)tl.call(()=>GA.setFocus((GA.focus()+1)%Math.max(1,GA.items().length),true,.34),null,cfg.gal+galSpan*(.48+.52*k/count));
      }
    }else{
      if(galSpan>5.2)tl.call(()=>GA.setForm("tunnel",true,.65,.003),null,cfg.gal+galSpan*.18);
      tl.call(()=>GA.setForm("wall",true,.69,.003),null,cfg.gal+galSpan*.36);
      tl.call(()=>GA.setForm("cover",true,.61,.003),null,cfg.gal+galSpan*.57);
      const stops=Math.max(1,Math.floor(galSpan*.43/(activeTotal<=38?.78:activeTotal===90?1.06:1.6)));
      for(let k=1;k<stops;k++){
        tl.call(()=>GA.setFocus((GA.focus()+1)%Math.max(1,GA.items().length),true,.39),null,cfg.gal+galSpan*(.57+.43*k/stops));
      }
    }
    if(activeTotal!==30){
    /* ---------- 第三幕：旅行之最 · 人生高光榜（逐张聚光翻牌，画面清澈零闪烁） ---------- */
    const specSpan = cfg.film - cfg.spec;
    const allAwards = W.awards ? W.awards() : [];
    const pickOrder = activeTotal <= 38
      ? [0, 2, 7].filter(i => i < allAwards.length)
      : (activeTotal === 90
        ? [0, 2, 7].filter(i => i < allAwards.length)
        : allAwards.map((_, i) => i));
    const awardSteps = pickOrder.length ? pickOrder : [0];
    tl.call(() => {
      M.setAct(2, true);
      if (W.clearSpotlight) W.clearSpotlight();
      showSub("第三幕 · 旅行之最 · 人生高光榜", "跨越山海与昼夜，每一项数字背后都是滚烫的实拍记忆。", true);
    }, null, cfg.spec);
    const aStep = (specSpan * .92) / awardSteps.length;
    awardSteps.forEach((awIdx, k) => {
      const at = cfg.spec + .18 + k * aStep;
      tl.call(() => {
        const aw = W.spotlight ? W.spotlight(awIdx) : null;
        const cardEl = $(`#highlightsGrid .hl-card[data-idx="${awIdx}"]`);
        if (cardEl) moveCursor(cardEl, false);
        if (aw) showSub(`旅行之最 · ${aw.badge}`, `${aw.stat} · ${aw.title} — ${aw.sub}`, true);
      }, null, at);
    });
    tl.call(() => { if (W.clearSpotlight) W.clearSpotlight(); }, null, cfg.film - .12);

    /* ---------- 第四幕：器材胶片 + 多组画质重游滑杆 ---------- */
    const filmSpan = cfg.pass - cfg.film;
    tl.call(() => {
      M.setAct(3, true);
      if (activeTotal > 30) showSub(script.acts.film.kicker, script.acts.film.line, true);
    }, null, cfg.film)
      .call(() => { filmTween = F.scrollToLast(Math.min(2.2, filmSpan * .42)); }, null, cfg.film + .2)
      .add(F.demo(Math.min(2.4, filmSpan * .38)), cfg.film + filmSpan * .12);
    if (activeTotal > 90) {
      tl.call(() => {
        const tabs = $$("#cmpTabs .cmp-tab");
        if (tabs.length > 1) { moveCursor(tabs[1]); tabs[1].click(); }
      }, null, cfg.film + filmSpan * .46)
        .add(F.demo(Math.min(2.0, filmSpan * .26)), cfg.film + filmSpan * .49);
      tl.call(() => {
        const tabs = $$("#cmpTabs .cmp-tab");
        if (tabs.length > 2) { moveCursor(tabs[tabs.length - 1]); tabs[tabs.length - 1].click(); }
      }, null, cfg.film + filmSpan * .74)
        .add(F.demo(Math.min(1.8, filmSpan * .23)), cfg.film + filmSpan * .76);
    }

    }
    /* ---------- 第五幕：立体护照翻开 + 连盖 8 枚签证章 + 余韵定格 ---------- */
    const passSpan = cfg.total - cfg.pass;
    const stampInterval = Math.min(activeTotal<=38?.22:activeTotal===90?.38:.58, Math.max(.022, (passSpan*(1-lead/activeTotal)-1.8)/Math.max(1,D.stamps.length)));
    tl.call(() => {
      M.setAct(4, true);
      P.reset();
      showSub(script.acts.passport.kicker, script.acts.passport.line, true);
    }, null, cfg.pass)
      .call(() => { moveCursor($("#ppCover")); P.open(0, stampInterval); }, null, cfg.pass + Math.min(.45, passSpan * .07))
      .to({}, { duration: .08 }, cfg.total - .08);
    tl.timeScale(speed);
    const pins=D.must||[];
    if(pins.length){
      const start=cfg.spec, span=cfg.film-start;
      pins.forEach((id,i)=>tl.call(()=>M.pinned(id),null,start+span*i/pins.length));
      tl.call(()=>M.pinned(null),null,cfg.film);
    }
  }

  function stop() {
    if (!M.state.touring) return;
    M.score?.stop();
    M.state.touring = false; M.pinned?.(null);
    M.globe?.pauseFlight(false);
    if(M.intro?.active())M.intro.skip(false);
    warm.clear();
    paused = false;
    syncPauseUI();
    if (M.setAudioPaused) M.setAudioPaused(false);
    $$("#museum video").forEach(v => { delete v.dataset.wasPlaying; });
    clearTimeout(idleTimer);
    hideSub();
    document.body.classList.remove("touring", "tour-paused");
    window.dispatchEvent(new Event("resize"));
    gsap.to("#topbar", { opacity: 1, y: 0, duration: .5, ease: "power3.out", overwrite: "auto" });
    gsap.to("#foot", { opacity: 1, duration: .35, overwrite: "auto" });
    gsap.killTweensOf("#tourTopCtrl");
    gsap.killTweensOf("#tourDock");
    if (filmTween) { filmTween.kill(); filmTween = null; }
    if (tl) { tl.kill(); tl = null; }
    gsap.ticker.lagSmoothing(500, 33);
    gsap.killTweensOf("#tourCursor");
    try {
      M.globe && (M.globe.close(), M.globe.setTourProgress ? M.globe.setTourProgress(-1, 0) : (M.globe.setTourRouteIdx && M.globe.setTourRouteIdx(-1)));
      M.wall && (M.wall.clearSpotlight ? M.wall.clearSpotlight() : M.wall.clear());
      gsap.set("#prologueData", { opacity: 0 });
      M.setAct(M.state.act, true);
    } catch (e) {}

  }

  M.tour = {
    schedule:buildSchedule,
    preload:dur=>prime(buildSchedule(dur).plan,0),
    start, stop, togglePause, seek, setMode,
    mode: () => selectedDur,
    total: () => runLength,
    plan: () => cityPlan,
    active: () => M.state.touring,
    paused: () => paused,
    time: () => (tl ? tl.time() : 0)
  };

  document.addEventListener("keydown", e => {
    if (!M.state.touring) return;
    if (e.key === "Escape") stop();
    else if (e.key === " ") { e.preventDefault(); if(!e.repeat)togglePause(); }
  });
  document.addEventListener("pointermove", () => { if (M.state.touring) wakeControls(); }, { passive: true });
  document.addEventListener("DOMContentLoaded", () => {
    const b = $("#tourBtn"); if (b) b.addEventListener("click", () => start());
    const tgc = $("#tgClose"); if (tgc) tgc.addEventListener("click", e => { e.stopPropagation(); dismissGuide(); });
    const tm = $("#tourModes");
    if (tm) tm.addEventListener("click", e => {
      const btn = e.target.closest("[data-dur]");
      if (!btn) return;
      M.sound("click");
      setMode(+btn.dataset.dur);
      const lbl = btn.textContent;
      M.toast(`已切换播放模式：${lbl}`);
    });
    const x = $("#tourExit"); if (x) x.addEventListener("click",()=>M.state.touring?stop():M.intro.cancel());
    const p = $("#tourPause"); if (p) p.addEventListener("click",()=>M.state.touring?togglePause():M.intro.togglePause());
    const pt = $("#tourPauseTop"); if (pt) pt.addEventListener("click", togglePause);
    const pp = $("#tourPausedPill"); if (pp) pp.addEventListener("click", () => { if (paused) togglePause(); });
    const bar = $("#tourBar");
    if (bar) {
      bar.addEventListener("keydown",e=>{
        if(!["ArrowLeft","ArrowRight"].includes(e.key))return;
        e.preventDefault();seek(tl.time()+(e.key==="ArrowLeft"?-2:2));
      });
      const ratio = e => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))); };
      bar.addEventListener("pointerdown", e => { draggingBar = true; bar.setPointerCapture(e.pointerId); seek(fromRatio(ratio(e))); });
      bar.addEventListener("pointermove", e => { if (draggingBar) seek(fromRatio(ratio(e))); });
      const end = () => { draggingBar = false; wakeControls(); };
      bar.addEventListener("pointerup", end); bar.addEventListener("pointercancel", end);
    }
    $$("#tourDock .td-act").forEach(btn => btn.addEventListener("click", () => seek(+btn.dataset.seek)));
  });
})();



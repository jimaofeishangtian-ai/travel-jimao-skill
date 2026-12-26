/* 第二幕：3D 画廊 · 4 阵型无人机变阵 + CoverFlow 聚焦 + 缩略图导轨 + Ambilight */
"use strict";
(function () {
  const M = window.MUSEUM, D = M.D, $ = M.$, $$ = M.$$;
  const FOV = 43;
  let renderer, scene, camera, root, clock, raycaster, mouse;
  let allFrames = [], allItems = [], frames = [], items = [], N = 0, videos = [], hallFilter = "all";
  let wallVelocity=0,wallPointer=null,wallLast=0,form = "cover", focus = 0, ringRot = 0, ringFocus = -1, ringPaused = false, tunnelPos = 0, wallRot = 0, tAuto = 0, lastInfo = -1;
  let hover = -1, running = false, W = 0, H = 0, inited = false, wheelLock = 0, busyUntil = 0;
  /* 各阵型对应的相机距离（阵型切换时相机同步补间） */
  const FORM_Z = { cover: 6.2, ring: 11.7, tunnel: 6.2, wall: 6.2 };
  /* 阵型操作提示（中文优先，弱化英文装饰标签） */
  const HINTS = {
    cover: "点击画框聚焦 · ← → 切换 · 滚轮翻页 · 可拖拽导轨",
    ring: "悬停暂停自转 · 点击拉近",
    tunnel: "滚轮推进 · 穿梭时光画廊",
    wall: "动态影像同步流转 · 滚轮平移"
  };

  /* ---------- 画框尺寸：严格按真实宽高比（竖视频竖框、横视频宽框，无黑边） ---------- */
  function frameSize(w, h) {
    const ar = (w && h) ? w / h : 1.5;
    if (ar >= 1) { const fw = Math.min(1.6, 1.15 * ar); return { w: fw, h: fw / ar, ar }; }
    const fh = Math.min(1.3, 1.05 / ar); return { w: fh * ar, h: fh, ar };
  }

  function init() {
    if (inited) return; inited = true;
    const canvas = $("#galCanvas");
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x000000, 0);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(FOV, 1, .1, 120);
    camera.position.set(0, 0, 6.2);
    root = new THREE.Group(); scene.add(root);
    clock = new THREE.Clock();
    raycaster = new THREE.Raycaster(); mouse = new THREE.Vector2();
    scene.add(new THREE.AmbientLight(0x9fb4c6, 1.0));
    const key = new THREE.PointLight(0xd7b46d, 1.1, 40); key.position.set(4, 4, 8); scene.add(key);

    // 画廊条目：30 张精选照片（覆盖四大展厅） + 8 段动态视频（含沿途掠影厅），按年份排序
    const photos = D.gallery.map(p => ({ ...p, type: "photo", src: p.photo, tex: p.gl || p.photo }));
    const vids = M.videos.filter(v => v.wall).map(v => ({ ...v, tex: v.data }));
    allItems = [...photos, ...vids].sort((a, b) => (a.year || 0) - (b.year || 0) || String(a.date || "").localeCompare(String(b.date || "")));

    allItems.forEach((it, i) => {
      const s = frameSize(it.w, it.h);
      const g = new THREE.Group();
      let tex;
      if (it.type === "video") {
        const v = document.createElement("video");
        v.src = it.tex || it.src; v.muted = true; v.loop = true; v.playsInline = true; v.preload = "auto";
        it._el = v; videos.push(v);
        tex = new THREE.VideoTexture(v);
      } else {
        tex = new THREE.TextureLoader().load(location.protocol==="file:" ? (it.tex || it.thumb) : (it.photo || it.tex || it.thumb));
      }
      tex.encoding = THREE.sRGBEncoding; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 1 }));
      plane.userData.i = i; g.add(plane);
      const back = new THREE.Mesh(new THREE.BoxGeometry(s.w + .034, s.h + .034, .04), new THREE.MeshBasicMaterial({ color: 0xf9f4ec, transparent: true, opacity: .72 }));
      back.position.z = -.035; g.add(back);
      // 背面暗影镜像：环幕阵型里远处的画框背对镜头时，透出一点画面余光而不是死黑
      const ghost = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), new THREE.MeshBasicMaterial({ map: tex, color: 0x5c666f, transparent: true, opacity: .34 }));
      ghost.rotation.y = Math.PI; ghost.position.z = -.058; g.add(ghost);
      const e = .013, hw = s.w / 2 + e, hh = s.h / 2 + e;
      const hCol = parseInt((M.hallMeta(it).accent || "#b99c62").replace("#", ""), 16);
      const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-hw, -hh, .012), new THREE.Vector3(hw, -hh, .012), new THREE.Vector3(hw, hh, .012), new THREE.Vector3(-hw, hh, .012)]),
        new THREE.LineBasicMaterial({ color: 0xf5eee0, transparent: true, opacity: .82 }));
      g.add(edge);
      g.userData = { i, plane, back, edge, ghost, w: s.w, h: s.h, item: it, sc: 1 };
      root.add(g); allFrames.push(g);
    });

    items = [...allItems]; frames = [...allFrames]; N = items.length;
    const wanted=sessionStorage.getItem("tmFocus:"+location.pathname);
    const pref = items.findIndex(it => it.id === (wanted && items.some(p=>p.id===wanted) ? wanted : D.gallery[0]?.id));
    focus = pref >= 0 ? pref : 0;

    buildHallBar(); buildStrip(); bind(); resize();
    for (let i = 0; i < N; i++) place(i, 0);
    M.gallery = { setForm, setFocus, setHall, hall: () => hallFilter, focus: () => focus, form: () => form, items: () => items, frames: () => frames, camera, step };
  }

  /* ---------- 四种阵型布局 ---------- */
  function layoutCover(i) {
    let k = i - focus;
    if(N>2 && Math.abs(k)>N/2) k-=Math.sign(k)*N;
    const a=Math.abs(k), side=Math.sign(k), view=2*Math.tan(FOV*Math.PI/360)*FORM_Z.cover;
    const width=view*camera.aspect, u=frames[i].userData, main=frames[focus].userData;
    const fit=(v)=>Math.min(view*.91/v.h,width*(camera.aspect<1.2?.84:.58)/v.w);
    if(!a) return {x:0,y:0,z:0,ry:0,sc:fit(u),op:1};
    const edge=main.w*fit(main)/2, gap=(width/2-edge);
    const x=side*(edge+gap*(.26+(a-1)*.47));
    const z=-a*1.12;
    return {x:x*(1-z/FORM_Z.cover),y:0,z,ry:-side*.18,sc:fit(u)*.89,op:a>3?0:1};
  }
  function layoutRing(i) {
    const ang = i / N * Math.PI * 2 + ringRot, r = 7.2;
    if (i === ringFocus) return { x: 0, y: 0, z: r - 3.4, ry: 0, sc: 1.5, op: 1 };
    return { x: Math.sin(ang) * r, y: ((i % 3) - 1) * .72, z: Math.cos(ang) * r - .5, ry: ang, sc: .8, op: 1 };
  }
  function layoutTunnel(i) {
    const d=i-tunnelPos,ang=i*1.43+Math.PI*.15;
    const r=Math.min(2.65,Math.max(.6,camera.aspect*1.08));
    const op=Math.min(1,Math.max(0,(d+.6)/.52))*Math.min(1,Math.max(0,(11-d)/5));
    const weight=Math.max(0,1-Math.abs(d));
    return {x:Math.cos(ang)*r*(1-weight*.52),y:Math.sin(ang)*(1.19-weight*.88),
      z:2.15-1.12*d,ry:-Math.cos(ang)*.27,sc:Math.min(1.32,camera.aspect*1.32),op};
  }
  // 柱面墙按列循环。把接缝放在视野后方，拖过任意圈数都能接着往下看。
  const wallRows=()=>N>=18?3:N>=8?2:1;
  const wallCols=()=>Math.ceil(N/wallRows());
  const wrap=(d,n)=>d-n*Math.floor(d/n+.5);
  const pitch=()=>Math.max(.168,Math.min(1.12,(2*Math.atan(camera.aspect*.395)+.36)/wallCols()));
  function layoutWall(i) {
    const rows=wallRows(),cols=wallCols(),row=i%rows,col=Math.floor(i/rows);
    const offset=wrap(col+wallRot,cols);
    const ang=offset*pitch(),radius=6.2;
    const scale=Math.min(rows===3?.58:rows===2?1.05:1.65,radius*pitch()*.56);
    return {x:Math.sin(ang)*radius,y:((rows-1)/2-row)*(3.25/rows),
      z:FORM_Z.wall-Math.cos(ang)*radius,ry:-ang,sc:scale,op:Math.abs(ang)<1.52?1:0};
  }
  function centerWall(){
    wallVelocity=0;wallRot=-Math.floor(focus/wallRows());
  }
  function turnWall(delta){
    wallRot=wrap(wallRot+delta,wallCols());
    const col=((Math.round(-wallRot)%wallCols())+wallCols())%wallCols();
    const next=Math.min(N-1,col*wallRows()+Math.min(1,wallRows()-1));
    if(focus!==next){focus=next;info(items[focus]);}
  }
  function grabWall(){
    busyUntil=0;
    gsap.killTweensOf(camera.position);
    camera.position.z=FORM_Z.wall;
    for(const g of frames){
      const u=g.userData;
      gsap.killTweensOf([g.position,g.rotation,g.scale,u.plane.material,u.back.material,u.edge.material,u.ghost.material,u.plane.material.color]);
      u.plane.material.color.setRGB(1,1,1);
    }
    hover=-1;wallVelocity=0;
  }
  const LAYOUT = { cover: layoutCover, ring: layoutRing, tunnel: layoutTunnel, wall: layoutWall };

  /* 直接落位（用于逐帧连续运动） */
  function place(i, t) {
    const g = frames[i], L = LAYOUT[form](i), u = g.userData;
    const sc = L.sc * (i === hover ? 1.12 : 1);
    g.position.set(L.x, L.y + (form === "ring" ? Math.sin(t * .6 + i) * .05 : form === "wall" ? Math.sin(t * .8 + i * .5) * .014 : 0), L.z);
    g.rotation.set(0, L.ry, 0);
    g.scale.setScalar(sc);
    u.sc = L.sc;
    u.plane.material.opacity = L.op; u.edge.material.opacity = L.op * .8; u.back.material.opacity = L.op * .72;
    if (u.ghost) u.ghost.material.opacity = L.op * .34;
    g.visible = L.op > .01;
  }
  /* GSAP 平滑变阵（无人机编队式飞舞） */
  function apply(dur = 1.15, stagger = .012) {
    busyUntil = performance.now() + (dur + N * stagger) * 1000 + 60;
    frames.forEach((g, i) => {
      const L = LAYOUT[form](i), u = g.userData, dl = form==="cover"?0:i * stagger;
      gsap.killTweensOf([g.position,g.rotation,g.scale,u.plane.material,u.edge.material,u.back.material]);
      u.sc = L.sc; u.op = L.op;
      const distance=Math.min(Math.abs(i-focus),N-Math.abs(i-focus));
      const light=form==="cover" ? [1,.54,.29,.12][Math.min(3,distance)] : 1;
      gsap.to(u.plane.material.color,{r:light,g:light,b:light,duration:dur*.65,overwrite:"auto"});
      u.back.material.color.setHex(form==="cover" && !distance ? 0xfaf6ef : 0x101715);
      u.back.material.opacity=1;
      gsap.to(g.position, { x: L.x, y: L.y, z: L.z, duration: dur, ease: "power3.inOut", delay: dl, overwrite: "auto" });
      gsap.to(g.rotation, { x: 0, y: L.ry, z: 0, duration: dur, ease: "power3.inOut", delay: dl, overwrite: "auto" });
      gsap.to(g.scale, { x: L.sc, y: L.sc, z: L.sc, duration: dur, ease: "power3.inOut", delay: dl, overwrite: "auto" });
      gsap.to(u.plane.material, { opacity: L.op, duration: dur * .7, delay: dl, overwrite: "auto" });
      gsap.to(u.edge.material, { opacity: form==="cover"?0:L.op*.8, duration: dur * .7, delay: dl, overwrite: "auto" });
      gsap.to(u.back.material, { opacity: L.op, duration: dur * .7, delay: dl, overwrite: "auto" });
      if (u.ghost) gsap.to(u.ghost.material, { opacity: L.op * .34, duration: dur * .7, delay: dl, overwrite: "auto" });
      g.visible = L.op > .01;
    });
  }

  /* ---------- 阵型切换 / 聚焦切换 ---------- */
  function setForm(f, silent, dur = 1.25, stagger = .014) {
    if (!LAYOUT[f]) return;
    const prev = form;
    if (prev==="tunnel") focus=Math.max(0,Math.min(N-1,Math.round(tunnelPos)));
    if (prev==="ring" && ringFocus>=0) focus=ringFocus;
    if (f==="ring") ringRot=-focus/N*Math.PI*2;
    if(f==="wall")centerWall();
    wallPointer=null;$("#galCanvas").classList.remove("grabbing");
    gsap.killTweensOf(camera.position);
    if (f === "tunnel" && form !== "tunnel") tunnelPos = focus;
    form = f; ringFocus = -1; ringPaused = false; tAuto = 0; lastInfo = -1;
    $$(".form-btn").forEach(b => b.classList.toggle("active", b.dataset.form === f));
    $("#galHint").textContent = HINTS[f];
    $("#galStrip").style.opacity = f === "cover" ? 1 : .3;
    $("#galInfo").style.opacity = f === "wall" ? 0 : 1;
    // 离开环幕时相机要向前穿过环幕前排画框所在的空间：让画框先飞走、相机稍后再推近，避免画框贴脸
    const camDelay = (prev === "ring" && f !== "ring") ? dur * .34 : 0;
    gsap.to(camera.position, { z: FORM_Z[f], duration: dur * .96, delay: camDelay, ease: "power3.inOut", overwrite: "auto" });
    apply(dur, stagger);
    if (!silent) M.sound("whoosh");
    info(items[form === "tunnel" ? Math.round(tunnelPos) : focus]);
  }
  function setFocus(i, silent, dur = .85) {
    focus = ((i % N) + N) % N;
    if (form !== "cover") {
      gsap.killTweensOf(camera.position);
      const fromRing = form === "ring";
      form = "cover"; ringFocus = -1; ringPaused = false;
      $$(".form-btn").forEach(b => b.classList.toggle("active", b.dataset.form === "cover"));
      $("#galStrip").style.opacity = 1;
      $("#galInfo").style.opacity = 1;
      $("#galHint").textContent = HINTS.cover;
      gsap.to(camera.position, { z: FORM_Z.cover, duration: dur * 1.25, delay: fromRing ? dur * .5 : 0, ease: "power3.inOut", overwrite: "auto" });
    }
    apply(Math.min(.58,dur), 0);
    info(items[focus]);
    const strip = $("#galStrip"), el = strip.children[focus];
    if (el) strip.scrollTo({ left: el.offsetLeft - strip.clientWidth / 2 + el.offsetWidth / 2, behavior: "smooth" });
    if (!silent) M.sound("click");
  }
  function step(d) {
    if (form === "tunnel") { tunnelPos = (Math.round(tunnelPos)+d+N)%N; tAuto = 0; apply(.7, .006); info(items[Math.round(tunnelPos)]); }
    else if(form==="ring"){
      focus=((ringFocus>=0?ringFocus:focus)+d+N)%N;
      ringFocus=focus;ringPaused=true;
      const angle=-focus/N*Math.PI*2;
      ringRot=angle+Math.round((ringRot-angle)/(Math.PI*2))*Math.PI*2;
      apply(.48,0);info(items[focus]);
    }else if(form==="wall"){
      focus=(focus+d+N)%N;
      grabWall();centerWall();info(items[focus]);
    }else setFocus(focus + d);
  }
  function info(it) {
    if (!it) return;
    M.currentItem=it; M.describe?.(it,items.indexOf(it),N,hallFilter);
    $("#giTitle").textContent = it.label || "";
    $("#giType").textContent = M.typeLabel(it);
    const src = (it.type !== "video" && M.photoById && M.photoById[it.id]) ? M.photoById[it.id] : it;
    const ex = it.type === "video" ? "" : [src.focal, src.fnum, src.shutter, src.iso].filter(Boolean).join(" · ");
    const m = it.type === "video"
      ? [`${it.w}×${it.h}`, it.date || (it.year ? it.year + " 年" : ""), it.place || "", "本地循环"]
      : [it.date || "", it.place || "", it.device || "未记录机型", ex || (it.mp ? it.mp + " MP" : "")];
    $("#giMeta").innerHTML = m.filter(Boolean).map(x => `<span>${M.esc(x)}</span>`).join("");
    $("#giHex").textContent = (it.hex || "#000000").toUpperCase();
    $("#giSwatch").style.background = it.hex || "#000";
    if (it.hex) M.ambilight.set(it.hex, .9);
  }

  /* ---------- 五大展厅动态切馆（平滑退场非本厅画框，居中重组当前展厅） ---------- */
  function buildHallBar() {
    const bar = $("#galHalls");
    if (!bar) return;
    const cnt = {};
    allItems.forEach(it => { const k = M.hallKeyOf(it); cnt[k] = (cnt[k] || 0) + 1; });
    bar.innerHTML = `<button class="gal-hbtn active" data-hall="all">画廊精选 <i>${allItems.length}</i></button>`
      + M.HALL_ORDER.filter(k => cnt[k] > 0).map(k => {
        const hm = M.hallMeta(k);
        return `<button class="gal-hbtn" data-hall="${k}" style="--hc:${hm.accent}">${hm.short} <i>${cnt[k]}</i></button>`;
      }).join("");
    bar.addEventListener("click", e => {
      const b = e.target.closest(".gal-hbtn[data-hall]");
      if (b) setHall(b.dataset.hall);
    });
  }
  function setHall(hk, silent) {
    const next = hk || "all";
    if (next === hallFilter && silent) return;
    hallFilter = next;
    $$("#galHalls .gal-hbtn").forEach(b => b.classList.toggle("active", b.dataset.hall === hallFilter));
    const activeSet = new Set();
    items = []; frames = [];
    allItems.forEach((it, idx) => {
      if (hallFilter === "all" || M.hallKeyOf(it) === hallFilter) {
        const localI = items.length;
        items.push(it);
        const g = allFrames[idx];
        g.userData.i = localI;
        g.userData.plane.userData.i = localI;
        frames.push(g);
        activeSet.add(idx);
      }
    });
    allFrames.forEach((g, idx) => {
      if (!activeSet.has(idx)) {
        const u = g.userData;
        gsap.killTweensOf([g.position, g.rotation, g.scale, u.plane.material, u.edge.material, u.back.material]);
        gsap.to(g.position, { z: -10, duration: .45, ease: "power2.in" });
        gsap.to([u.plane.material, u.edge.material, u.back.material], { opacity: 0, duration: .35, onComplete: () => { g.visible = false; } });
        if (u.ghost) gsap.to(u.ghost.material, { opacity: 0, duration: .35 });
      }
    });
    N = items.length;
    ringFocus = -1; ringPaused = false; hover = -1;
    focus = hallFilter === "all" ? Math.max(0, items.findIndex(it => it.id === (sessionStorage.getItem("tmFocus:"+location.pathname) || D.gallery[0]?.id))) : 0;
    tunnelPos = focus;
    if(form==="wall")centerWall();
    buildStrip();
    apply(.82, .01);
    info(items[focus]);
    if (!silent) {
      M.sound("whoosh");
      M.toast(hallFilter === "all" ? `已恢复画廊精选 ${N} 件展品` : `已切入 ${M.hallMeta(hallFilter).icon} ${M.hallMeta(hallFilter).cn} · ${N} 件展品`);
    }
  }

  /* ---------- 缩略图导轨（可拖拽 / 点击） ---------- */
  let stripBound = false;
  function buildStrip() {
    const strip = $("#galStrip");
    strip.innerHTML = items.map((it, i) => {
      const hm = M.hallMeta(it);
      return it.type === "video"
        ? `<div class="gt vt" data-i="${i}" style="--hc:${hm.accent}"><img src="${it.poster}" alt=""></div>`
        : `<div class="gt" data-i="${i}" style="--hc:${hm.accent}"><img src="${it.thumb}" alt="${M.esc(it.label)}"></div>`;
    }).join("");
    if (stripBound) return;
    stripBound = true;
    strip.addEventListener("click", e => { const t = e.target.closest("[data-i]"); if (t && !strip._moved) setFocus(+t.dataset.i); });
    let down = false, x0 = 0, s0 = 0;
    strip.addEventListener("pointerdown", e => { down = true; strip._moved = false; x0 = e.clientX; s0 = strip.scrollLeft; strip.classList.add("drag"); strip.setPointerCapture(e.pointerId); });
    strip.addEventListener("pointermove", e => { if (!down) return; const dx = e.clientX - x0; if (Math.abs(dx) > 4) strip._moved = true; strip.scrollLeft = s0 - dx; });
    strip.addEventListener("pointerup", () => { down = false; strip.classList.remove("drag"); setTimeout(() => { strip._moved = false; }, 0); });
  }
  function markStrip() { $$("#galStrip .gt").forEach((el, i) => el.classList.toggle("on", i === focus)); }

  /* ---------- 交互 ---------- */
  function pick(e) {
    const c = $("#galCanvas"), r = c.getBoundingClientRect();
    mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    raycaster.setFromCamera(mouse, camera);
    const hit = raycaster.intersectObjects(frames.filter(g=>g.visible&&g.userData.plane.material.opacity>.05).map(g => g.userData.plane), false)[0];
    return hit ? hit.object.userData.i : -1;
  }
  function setHover(i) {
    if (hover === i) return;
    const prev = hover; hover = i;
    $("#galCanvas").style.cursor = i >= 0 ? "pointer" : "default";
    if (form === "cover") {
      [prev, i].forEach(k => { if (k >= 0 && frames[k]) { const sc = frames[k].userData.sc; gsap.to(frames[k].scale, { x: sc * (k === i && k!==focus ? 1.015 : 1), y: sc * (k === i && k!==focus ? 1.015 : 1), z: sc * (k === i && k!==focus ? 1.015 : 1), duration: .28, ease: "power2.out" }); } });
    }
    if (form === "ring") {
      ringPaused = i >= 0 || ringFocus >= 0;
      if (i >= 0) info(items[i]); else if (ringFocus < 0) info(items[focus]);
    }
  }
  function bind() {
    const c = $("#galCanvas");
    let blockClick=false;
    c.addEventListener("pointerdown",e=>{
      blockClick=false;
      if(form!=="wall"||M.state.touring||!e.isPrimary||e.button!==0)return;
      wallVelocity=0;
      wallPointer={id:e.pointerId,x:e.clientX,y:e.clientY,last:e.clientX,time:e.timeStamp,moved:false};
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener("pointermove",e=>{
      if(M.state.touring)return;
      const w=wallPointer;
      if(!w){setHover(pick(e));return;}
      if(e.pointerId!==w.id)return;
      if(!w.moved){
        if(Math.hypot(e.clientX-w.x,e.clientY-w.y)<5)return;
        w.moved=blockClick=true;
        grabWall();c.classList.add("grabbing");
      }
      const delta=(e.clientX-w.last)*2*Math.tan(FOV*Math.PI/360)/(Math.max(1,H)*pitch());
      const dt=Math.max(5,e.timeStamp-w.time);
      turnWall(delta);
      wallVelocity=Math.max(-12,Math.min(12,wallVelocity*.5+delta*500/dt));
      w.time=e.timeStamp;w.last=e.clientX;
    });
    const release=e=>{
      if(!wallPointer||wallPointer.id!==e.pointerId)return;
      if(e.type!=="pointerup"||e.timeStamp-wallPointer.time>80)wallVelocity=0;
      wallPointer=null;c.classList.remove("grabbing");
    };
    for(const type of ["pointerup","pointercancel","lostpointercapture"])c.addEventListener(type,release);
    c.addEventListener("pointerleave",()=>setHover(-1));
    c.addEventListener("click", e => {
      if(blockClick||M.state.touring){blockClick=false;return;}
      const i = pick(e); if (i < 0) return;
      if (form === "ring") {
        ringFocus = ringFocus === i ? -1 : i; ringPaused = ringFocus >= 0;
        if (ringFocus >= 0) { let a = -i / N * Math.PI * 2; while (a - ringRot > Math.PI) a -= Math.PI * 2; while (a - ringRot < -Math.PI) a += Math.PI * 2; ringRot = a; }
        apply(.9, .01); info(items[i]); M.sound("click");
      }
      else if (form === "cover") { if (i !== focus) setFocus(i); else M.openLightbox(i, items); }
      else if (form === "tunnel") { tunnelPos = i; tAuto = 0; apply(.8, .008); info(items[i]); M.sound("click"); }
      else setFocus(i);
    });
    c.addEventListener("wheel", e => {
      e.preventDefault();
      const now = performance.now();
      if (form === "tunnel") { tunnelPos = Math.max(0, Math.min(N - 1, tunnelPos + e.deltaY * .0035)); tAuto = 0; apply(.35, 0); const ri = Math.round(tunnelPos); if (ri !== lastInfo) { lastInfo = ri; info(items[ri]); } return; }
      if(form==="wall"){grabWall();turnWall(-(Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY)*.007);return;}
      if (form === "ring") { gsap.to(camera.position, { z: Math.max(8, Math.min(18, camera.position.z + e.deltaY * .006)), duration: .4, overwrite: "auto" }); return; }
      if (now - wheelLock < 190) return;
      wheelLock = now;
      step(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });
    $("#galForms").addEventListener("click", e => { const b = e.target.closest("[data-form]"); if (b && b.dataset.form!==form) setForm(b.dataset.form,false,.69,.004); });
    window.addEventListener("resize", resize);
    document.addEventListener("keydown", e => {
      if (M.state.act !== 1 || M.lb.open || M.state.touring) return;
      if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
      else if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
    });
  }
  function resize() {
    if (!renderer) return;
    const el = $("#galCanvas"), r = el.getBoundingClientRect();
    if (r.width < 2) return;
    W = r.width; H = r.height;
    renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    if (form === "wall" || form==="cover") apply(.3, 0);
  }

  /* ---------- 渲染循环 ---------- */
  function loop() {
    requestAnimationFrame(loop);
    if (!renderer || M.state.act !== 1 || document.hidden) return;
    const t = clock.getElapsedTime();
    if (performance.now() > busyUntil && !M.state.touring) {
      if (form === "ring" && !ringPaused) { ringRot += .0016; for (let i = 0; i < N; i++) place(i, t); }
      else if (form === "tunnel") {
        tAuto++;
        if (tAuto > 150) {
          tunnelPos += .005; if (tunnelPos > N - 1) tunnelPos = 0;
          for (let i = 0; i < N; i++) place(i, t);
          const ri = Math.round(tunnelPos); if (ri !== lastInfo) { lastInfo = ri; info(items[ri]); }
        }
      } else if (form === "wall") { const dt=Math.min(.04,t-wallLast);wallLast=t;
        if(!wallPointer&&Math.abs(wallVelocity)>.015){turnWall(wallVelocity*dt);wallVelocity*=Math.exp(-7.6*dt);}
        for (let i = 0; i < N; i++) place(i, t); }
      else if (form === "cover" && frames[focus]) frames[focus].position.y = Math.sin(t * 1.1) * .03;
    }
    markStrip();
    renderer.render(scene, camera);
  }

  M.hooks[1] = {
    enter() {
      init(); resize();
      if (!running) { running = true; requestAnimationFrame(loop); }
      M.ambilight.on();
      videos.forEach(v => { v.play().catch(() => {}); });
      apply(.9, .006);
      info(items[form === "tunnel" ? Math.round(tunnelPos) : focus]);
    },
    leave() { wallPointer=null;wallVelocity=0;$("#galCanvas").classList.remove("grabbing");videos.forEach(v => v.pause()); M.ambilight.off(); }
  };
  M.initGallery = init;
})();

/* 第一幕：3D 交互地理沙盘（真实海岸线点阵 + 菲涅尔大气 + 动态国家/省界点亮 + 城市光柱 + 漫游小人） */
"use strict";
(function () {
  const M = window.MUSEUM, D = M.D, $ = M.$, $$ = M.$$;
  const R = 2.32, FOV = 43;
  // 按用户真实足迹中心动态决定初始地球朝向（无论用户在东亚、欧洲还是北美，开屏即正对自己的旅程）
  const HOME = (() => {
    const cs = (M.cities || []).filter(c => typeof c.lat === "number" && typeof c.lng === "number");
    if (!cs.length) return { lat: 28.0, lng: 108.0 };
    const lat = cs.reduce((a, c) => a + c.lat, 0) / cs.length;
    const sinL = cs.reduce((a, c) => a + Math.sin(c.lng * Math.PI / 180), 0) / cs.length;
    const cosL = cs.reduce((a, c) => a + Math.cos(c.lng * Math.PI / 180), 0) / cs.length;
    return { lat: Math.max(-55, Math.min(62, lat)), lng: Math.atan2(sinL, cosL) * 180 / Math.PI };
  })();
  const CAND = [];
  for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8; for (const r of [30, 56, 88, 126]) CAND.push([Math.cos(a), Math.sin(a), r]); }

  let sunrise,renderer, scene, camera, world, globe, clock, stars, landPts, dust;
  let nodes = [], hitMeshes = [], routes = [], raycaster, mouse;
  let hover = null, active = null, drawerOpen = false;
  let dragging = false, dragMoved = false, lastX = 0, lastY = 0, vel = 0, autoRotate = false, idleT = 0;
  let intro = { v: 1 }, landTarget = null, landStart = null, running = false, W = 0, H = 0;
  let dwItems = [], dwIndex = 0, dwCity = null;
  let borderMats = {}, countryLbls = [], relayOn = true, relayT = 0, lastDtT = 0, lastRelaySeg = -1;
  let cometHead = null, cometTrail = [], tourRouteIdx = -1;
  let terrVisitedCv = null, terrVisitedTex = null, terrVisitedMesh = null;
  let terrActiveCv = null, terrActiveTex = null, terrActiveMesh = null, activeBorderMesh = null;
  let travelerDot = null, travelerRing = null, activeTerrMeta = null;
  let tourLeg = { t: 1 }, tourLegTween = null, tourPhaseStart = 0, tourBlank = false, wanderClock = 0;
  const VEC_Z = new THREE.Vector3(0, 0, 1), VEC_N = new THREE.Vector3();
  const cityTerrCache = {}, routeOrder = {};
  (D.route || []).forEach((id, i) => { routeOrder[id] = i; });
  let guidePaused=false;
  let autoOpen = false, autoOpenTimer = null, autoOpenIdx = 0;
  let oceanMesh = null, atmoMesh = null, rimMesh = null, gridMesh = null, texSphere = null, cloudsMesh = null;
  let curStyle = "classic";
  const styleTexCache = {};
  const SEG_DUR = 1.45, PAUSE_DUR = 1.1;
  const visited = new Set();
  const records = M.computeTravelRecords ? M.computeTravelRecords() : { totalKm: 0, farthestKm: 0, farthestPair: ["—", "—"], cityCount: 17 };
  function updateRecords() {
    const el = $("#globeRecords");
    if (!el) return;
    el.innerHTML =
      `<span><i></i>累计跨城航程 <b>~${records.totalKm.toLocaleString("en-US")} km</b></span>` +
      `<span><i></i>最远双城 <b>${M.esc(records.farthestPair[0])} ↔ ${M.esc(records.farthestPair[1])} · ${records.farthestKm.toLocaleString("en-US")} km</b></span>` +
      `<span class="rec-lit"><i></i>已点亮探索 <b>${visited.size} / ${records.cityCount} 城</b></span>`;
  }

  /* ---------- 坐标与旋转 ---------- */
  function latLng(lat, lng, r) {
    r = r || R;
    const p = (90 - lat) * Math.PI / 180, t = (lng + 180) * Math.PI / 180;
    return new THREE.Vector3(-r * Math.sin(p) * Math.cos(t), r * Math.cos(p), r * Math.sin(p) * Math.sin(t));
  }
  function rotFor(lat, lng) {                 // 让该经纬度正对相机（+Z）
    const p = latLng(lat, lng, 1);
    return { x: Math.atan2(p.y, Math.hypot(p.x, p.z)), y: Math.atan2(-p.x, p.z) };
  }
  function shortest(from, to) {
    let d = (to - from) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return from + d;
  }
  const visW = () => 2 * Math.tan(FOV * Math.PI / 360) * camera.position.z * camera.aspect;
  const TOP_PAD=14, halfFov=Math.tan(FOV*Math.PI/360);
  let BAR_H=142;
  const frame={x:0,y:0};
  const getDrawerWidth=()=>drawerOpen?$("#cityDrawer").offsetWidth:0;
  function fit(width,height){
    const d=Math.max(100,Math.min(width,height));
    return Math.hypot(R,R*H/(halfFov*d));
  }
  function homeZ(){
    return fit(W-(W>680?Math.min(380,W*.28):0)-28,H-BAR_H-32);
  }
  function tourFitZ(){
    if(W<=680)return fit(W-30,H*.45-26);
    return fit(W-getDrawerWidth()-28,H-(M.tour.mode()>30?170:36));
  }
  function worldX(){
    if(M.state.touring&&W<=680)return 0;
    return drawerOpen?-getDrawerWidth()/2:(W>680?Math.min(380,W*.28)/2:0);
  }
  function worldY(){
    if(M.state.touring&&W<=680)return drawerOpen?-H*.275:0;
    return -(drawerOpen&&M.state.touring&&M.tour.mode()>30?65:BAR_H/2);
  }
  // 移动镜头的取景窗口，让球心始终沿光轴投影，左右分屏时仍是正圆。
  function projectFrame(){
    if(camera.view?.fullWidth!==W || camera.view.fullHeight!==H || camera.view.offsetX!==-frame.x || camera.view.offsetY!==-frame.y)
      camera.setViewOffset(W,H,-frame.x,-frame.y,W,H);
    camera.updateMatrixWorld();
    world.updateMatrixWorld(true);
  }
  function stopMotion(){
    gsap.killTweensOf([frame,camera.position,globe.rotation,intro]);
    vel=0;
  }
  function pauseFlight(pause){
    gsap.getTweensOf([camera.position,globe.rotation,frame,tourLeg,intro]).forEach(t=>t.paused(pause));
  }
  let orbitPhase=0,orbitProgress=-1;
  const orbitLabels=new Set();
  function showOrbitNames(count){
    orbitLabels.clear();
    const route=D.route||[];
    const picks=[0,Math.floor(route.length*.46),route.length-1];
    for(const k of picks)if(k<count)orbitLabels.add(route[k]);
  }
  function orbit(t,seconds=3.34){
    if(!tourBlank||!M.state.touring)return;
    orbitPhase=t;
    orbitProgress=(t*seconds-.50)/Math.max(.1,seconds-1.05)*Math.max(1,D.route.length-1);
    const first=M.cityById[D.route[0]]||HOME;
    const dest=rotFor(first.lat,first.lng),u=1-t;
    stopMotion();
    intro.v=1;
    if(landPts)landPts.visible=curStyle==="classic";
    const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
    const angle=reduced?.35:1.23;
    globe.rotation.set(dest.x-(reduced?.10:.28)*u,dest.y-angle*u*(.30+.70*u),0);
    const baseDistance=W<=680?fit(W-36,H*.68):fit(W*.60,H-52);
    camera.position.z=baseDistance*(1+(reduced?.14:.34)*u-.018*t);
    frame.x=W<=680?0:W*(.177-.036*u*u);
    frame.y=W<=680?H*.06:0;
    const az=.56+.46*t, scale=R*camera.position.z/Math.sqrt(camera.position.z**2-R**2);
    sunrise.position.set(scale*Math.cos(az),scale*Math.sin(az),0);
    sunrise.scale.setScalar(1.55);
    sunrise.material.opacity=Math.sin(Math.PI*t)*(reduced?.68:1);
    sunrise.visible=true;
    $("#actGlobe").classList.add("in-orbit");
    const count=Math.max(0,Math.min(D.route.length,Math.floor(orbitProgress)+1));
    showOrbitNames(count);
    const caption=count===D.route.length?"第一站　"+first.name:count?"足迹点亮　"+count+" / "+D.route.length:"";
    if($("#orbitFirst").textContent!==caption)$("#orbitFirst").textContent=caption;
    $("#orbitTitle").style.opacity=String(Math.min(1,t*7,u*8));
  }

  /* ---------- 初始化 ---------- */
  function init() {
    if (renderer) return;
    const canvas = $("#glCanvas");
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x000000, 0);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(FOV, 1, .1, 140);
    camera.position.set(0, 0, 6.9);
    world = new THREE.Group(); scene.add(world);
    globe = new THREE.Group(); world.add(globe);
    clock = new THREE.Clock();
    raycaster = new THREE.Raycaster(); mouse = new THREE.Vector2();

    // 海洋球体：菲涅尔蓝金边缘（classic 原版深海鎏金）
    const vShader = "varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }";
    const ocean = oceanMesh = new THREE.Mesh(new THREE.SphereGeometry(R, 96, 64), new THREE.ShaderMaterial({
      uniforms: { cBase: { value: new THREE.Color(0x040b13) }, cA: { value: new THREE.Color(0x2c6c8d) }, cB: { value: new THREE.Color(0xdcb771) } },
      vertexShader: vShader,
      fragmentShader: "uniform vec3 cBase; uniform vec3 cA; uniform vec3 cB; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - max(dot(normalize(vN), normalize(vV)), 0.0), 2.3); vec3 col = cBase + mix(cA, cB, smoothstep(0.42, 1.0, f)) * f * 1.2; gl_FragColor = vec4(col, 1.0); }"
    }));
    globe.add(ocean);

    // 贴图地球层（暗夜灯火 / 蔚蓝地球 / 千里江山 共用，与 latLng 数学 100% 对齐）
    texSphere = new THREE.Mesh(new THREE.SphereGeometry(R * 1.0008, 96, 64), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    texSphere.visible = false;
    texSphere.material.onBeforeCompile=shader=>{
      shader.vertexShader="varying vec3 nView;\n"+shader.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\n nView=normalize(normalMatrix*normal);");
      shader.fragmentShader="varying vec3 nView;\n"+shader.fragmentShader.replace("#include <map_fragment>","#include <map_fragment>\n float light=smoothstep(-.54,.88,dot(normalize(nView),normalize(vec3(.67,.72,.31))));diffuseColor.rgb*=mix(vec3(.48,.56,.74),vec3(1.21,1.24,1.21),light);");
    };
    globe.add(texSphere);

    // 贴图球柔和球面菲涅尔高光罩（增强蔚蓝地球 / 暗夜灯火 / 千里江山立体球感）
    rimMesh = new THREE.Mesh(new THREE.SphereGeometry(R * 1.008, 96, 64), new THREE.ShaderMaterial({
      uniforms: { cRim: { value: new THREE.Color(0x6bb4dc) } },
      vertexShader: vShader,
      fragmentShader: "uniform vec3 cRim; varying vec3 vN; varying vec3 vV; void main(){vec3 n=normalize(vN);float f=1.-max(dot(n,normalize(vV)),0.);float sun=smoothstep(-.6,1.,dot(n,normalize(vec3(.6,.82,.05))));vec3 col=mix(cRim,vec3(.97,.94,.78),pow(sun,9.));gl_FragColor=vec4(col,(.04+.86*sun)*pow(f,2.6));}",
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
    }));
    rimMesh.visible = false;
    globe.add(rimMesh);

    // 蔚蓝地球缓慢飘动云层球壳
    cloudsMesh = new THREE.Mesh(new THREE.SphereGeometry(R * 1.014, 64, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .38, depthWrite: false }));
    cloudsMesh.visible = false;
    globe.add(cloudsMesh);

    // 大气层外发光（背面加色）
    const atmo = atmoMesh = new THREE.Mesh(new THREE.SphereGeometry(R * 1.085, 128, 96), new THREE.ShaderMaterial({
      uniforms: { cA: { value: new THREE.Color(0x4f9cc4) }, cB: { value: new THREE.Color(0xdcb771) } },
      vertexShader: vShader,
      fragmentShader: "uniform vec3 cA;uniform vec3 cB;varying vec3 vN;varying vec3 vV;void main(){vec3 n=normalize(vN);float mu=abs(dot(n,normalize(vV)));float h=clamp(mu/.388,0.,1.);float light=smoothstep(-.85,.95,dot(n,normalize(vec3(.64,.76,.0))));vec3 tint=mix(cA*1.32,vec3(.83,.95,1.),pow(light,6.));gl_FragColor=vec4(tint,pow(h,6.)*(.23+.68*light));}",
      side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
    }));
    globe.add(atmo);
    // 掠过晨昏线的太阳，锚点跟随投影后的地球边缘。
    const flare=document.createElement("canvas");flare.width=flare.height=256;
    const ctx=flare.getContext("2d"),sun=ctx.createRadialGradient(128,128,0,128,128,128);
    [[0,"#fffef5"],[.04,"#fffbe5"],[.12,"#ffe7bdc9"],[.28,"#ffba795c"],[.55,"#ff985d1e"],[1,"#ee885500"]].forEach(([k,c])=>sun.addColorStop(k,c));
    ctx.fillStyle=sun;ctx.fillRect(0,0,256,256);
    sunrise=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(flare),blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,depthTest:false}));
    sunrise.visible=false;sunrise.renderOrder=8;world.add(sunrise);

    // 柔和经纬网格
    const gp = [];
    for (let lat = -75; lat <= 75; lat += 15) for (let lng = -180; lng < 180; lng += 5) gp.push(latLng(lat, lng, R * 1.002), latLng(lat, lng + 5, R * 1.002));
    for (let lng = -180; lng < 180; lng += 15) for (let lat = -80; lat < 80; lat += 5) gp.push(latLng(lat, lng, R * 1.002), latLng(lat + 5, lng, R * 1.002));
    gridMesh = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(gp),
      new THREE.LineBasicMaterial({ color: 0x45708a, transparent: true, opacity: .15, depthWrite: false }));
    globe.add(gridMesh);

    // 旧版海岸线仅在无 GEO_BORDERS 时回退使用（避免与 1:50m 标准国界重影及大西洋旧版脏多边形）
    if (!window.GEO_BORDERS) {
      const segs = [];
      D.geo.coast.forEach(ring => {
        const n = ring.length / 2;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          segs.push(latLng(ring[i * 2 + 1], ring[i * 2], R * 1.003), latLng(ring[j * 2 + 1], ring[j * 2], R * 1.003));
        }
      });
      globe.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(segs),
        new THREE.LineBasicMaterial({ color: 0xead6a4, transparent: true, opacity: .32, depthWrite: false })));
    }

    // 陆地点阵（兼作开场「粒子成球」；存在国界线时过滤旧版大西洋幽灵点并克制亮度）
    const g = D.geo.points, rawN = g.length / 2;
    const valid = [];
    for (let i = 0; i < rawN; i++) {
      const lng = g[i * 2], lat = g[i * 2 + 1];
      if (window.GEO_BORDERS && lat >= 42.5 && lat <= 51.2 && lng >= -26.5 && lng <= -11.5) continue;
      valid.push([lng, lat]);
    }
    const n = valid.length;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    landTarget = new Float32Array(n * 3); landStart = new Float32Array(n * 3);
    const cGold = new THREE.Color(0xd8bc82), cDim = new THREE.Color(0x7c6f52);
    for (let i = 0; i < n; i++) {
      const v = latLng(valid[i][1], valid[i][0], R * 1.004);
      landTarget.set([v.x, v.y, v.z], i * 3);
      const s = 2.6 + ((i * 7919) % 1000) / 1000 * 3.4, a = (i * 2.399963) % (Math.PI * 2), yy = ((i * 3571) % 1000) / 1000 * 2 - 1, rr = Math.sqrt(Math.max(0, 1 - yy * yy));
      landStart.set([Math.cos(a) * rr * s, yy * s, Math.sin(a) * rr * s], i * 3);
      pos.set(landTarget.subarray(i * 3, i * 3 + 3), i * 3);
      const c = i % 5 === 0 ? cGold : cDim; col.set([c.r, c.g, c.b], i * 3);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    lg.setAttribute("color", new THREE.BufferAttribute(col, 3));
    landPts = new THREE.Points(lg, new THREE.PointsMaterial({ size: .017, vertexColors: true, transparent: true, opacity: window.GEO_BORDERS ? .38 : .92, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
    globe.add(landPts);

    syncVisitedBorders();
    buildBorders();
    buildTerritoryOverlays();
    buildTravelerMarker();

    // 星尘
    const sp = [];
    for (let i = 0; i < 1200; i++) {
      const r = 12 + ((i * 2654435761) % 1000) / 1000 * 22, th = ((i * 2.399963) % (Math.PI * 2)), ph = Math.acos(((i * 7919) % 1000) / 1000 * 2 - 1);
      sp.push(r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph), r * Math.sin(ph) * Math.sin(th));
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
    stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x6b8596, size: .02, transparent: true, opacity: .5, depthWrite: false }));
    scene.add(stars);

    buildCities(); buildRoutes(); buildBar(); buildLabels(); updateRecords();
    const home = rotFor(HOME.lat, HOME.lng);
    globe.rotation.set(home.x, home.y, 0);
    resize(); bind();
    let initStyle = "night";
    try {
      const sp = new URLSearchParams(location.search).get("style");
      if (sp && STYLE_PAL[sp]) initStyle = sp;
    } catch (e) {}
    setStyle(initStyle);
    updateTerritoryLayer(-1);
    M.globe = { orbit,pauseFlight,focus: focusCity, close: closeDrawer, showDrawerItem, assemble: assemble, setAuto: v => { autoRotate = v; }, setRelay, setAutoOpen, setTourRouteIdx, setTourProgress, setTourBlank, setStyle, getStyle: () => curStyle, getTourState: () => ({ tourRouteIdx, tourBlank, legT: tourLeg.t, activeTerritory: activeTerrMeta ? activeTerrMeta.name : null, visibleRoutes: routes.filter(r => r.line && r.line.visible).length }), lookAt, nodes, camera, globe, world, renderer, visited };
  }

  /* ---------- 四套电影级地图风格实时切换（深海鎏金 / 暗夜灯火 / 蔚蓝地球 / 千里江山） ---------- */
  const loadTexImg = src => new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error("texture load failed"));
    im.src = src;
  });
  function drawGeoRings(ctx, rings, W, H, fill, stroke, lw) {
    if (!rings || !rings.length) return;
    ctx.beginPath();
    for (const r of rings) {
      const n = r.length / 2;
      if (n < 3) continue;
      let prevLng = r[0];
      ctx.moveTo(((r[0] + 180) / 360) * W, ((90 - r[1]) / 180) * H);
      for (let i = 1; i < n; i++) {
        const lng = r[i * 2], lat = r[i * 2 + 1];
        const x = ((lng + 180) / 360) * W, y = ((90 - lat) / 180) * H;
        if (Math.abs(lng - prevLng) > 180) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        prevLng = lng;
      }
      ctx.closePath();
    }
    if (fill) { ctx.fillStyle = fill; ctx.fill("evenodd"); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
  }
  async function composeThemeTexture(style) {
    if (styleTexCache[style]) return styleTexCache[style];
    const W = 2048, H = 1024;
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    const GB = window.GEO_BORDERS || {};
    const ET = window.EARTH_THEMES || {};

    if (style === "night") {
      ctx.fillStyle = "#03070e"; ctx.fillRect(0, 0, W, H);
      if (ET.night) {
        const im = await loadTexImg(ET.night);
        ctx.drawImage(im, 0, 0, W, H);
      }
      // 柔和暗蓝压海增强灯火与动态版图发光对比（版图高亮改由动态球壳控制，支持微电影逐站渐进点亮）
      ctx.fillStyle = "rgba(4,10,20,0.06)"; ctx.fillRect(0, 0, W, H);
    } else if (style === "satellite") {
      ctx.fillStyle = "#0b2038"; ctx.fillRect(0, 0, W, H);
      if (ET.satellite) {
        const im = await loadTexImg(ET.satellite);
        ctx.drawImage(im, 0, 0, W, H);
      }
      if (ET.clouds && !styleTexCache._clouds) {
        const cim = await loadTexImg(ET.clouds);
        const ct = new THREE.Texture(cim);
        ct.needsUpdate = true;
        styleTexCache._clouds = ct;
      }
    } else if (style === "guochao") {
      // 宋韵千里江山 · 青绿绢本舆图（100% 程序化绘制，零外链）
      const seaG = ctx.createLinearGradient(0, 0, 0, H);
      seaG.addColorStop(0, "#142730"); seaG.addColorStop(.5, "#1d3842"); seaG.addColorStop(1, "#12242c");
      ctx.fillStyle = seaG; ctx.fillRect(0, 0, W, H);
      // 绢本斜纹宣纸肌理
      ctx.strokeStyle = "rgba(218,198,150,0.032)"; ctx.lineWidth = 1;
      for (let i = -H; i < W + H; i += 28) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + H * .35, H); ctx.stroke();
      }
      // 全球陆地：石青→石绿矿物渐变（去过的国家与省份高亮统一由动态版图层控制）
      const landG = ctx.createLinearGradient(0, 0, 0, H);
      landG.addColorStop(0, "#356066"); landG.addColorStop(.28, "#3e7869"); landG.addColorStop(.52, "#2f6158"); landG.addColorStop(.78, "#356962"); landG.addColorStop(1, "#2a4e54");
      (GB.world || []).forEach(c => {
        drawGeoRings(ctx, c.rings, W, H, landG, "rgba(16,30,28,0.45)", 0.9);
      });
      // 中国 34 省：统一青绿玉色底图
      (GB.chinaProvinces || []).forEach(p => {
        drawGeoRings(ctx, p.rings, W, H, "#4c8f77", "rgba(20,36,30,0.38)", 0.8);
      });
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    styleTexCache[style] = tex;
    return tex;
  }
  const STYLE_PAL = {
    classic: { atmoA: 0x4f9cc4, atmoB: 0xdcb771, rim: 0x6bb4dc, grid: 0x45708a, gridOp: .15, dom: 0xd9b46c, intl: 0x7fd0e6, world: 0x89b7cc, wVis: 0x7fd0e6, prov: 0xc8a765, pVis: 0xf5d68e, china: 0xf6d88b, dash: 0xdcb771 },
    night:   { atmoA: 0x2f6c9a, atmoB: 0xe6b865, rim: 0x5ca4d6, grid: 0x3a6484, gridOp: .09, dom: 0xf2c56b, intl: 0x7dd8f0, world: 0x739cb5, wVis: 0x8ce2fa, prov: 0xdcb464, pVis: 0xffe096, china: 0xffe399, dash: 0xe2ba6d },
    satellite:{ atmoA: 0x5ab0f0, atmoB: 0xc9e6ff, rim: 0x80c8ff, grid: 0x8fc8e8, gridOp: .10, dom: 0xf6cb6b, intl: 0x88e6ff, world: 0xd2e9f5, wVis: 0x9ef0ff, prov: 0xf0d28c, pVis: 0xffe396, china: 0xffea9e, dash: 0xf0cf82 },
    guochao: { atmoA: 0x5e9c92, atmoB: 0xdcb972, rim: 0x78b8a8, grid: 0xc4ad78, gridOp: .11, dom: 0xe86b52, intl: 0x8ee2eb, world: 0x84aea6, wVis: 0x96ebf0, prov: 0xd0b070, pVis: 0xf5d78c, china: 0xfae199, dash: 0xe3c278 }
  };
  async function setStyle(style) {
    if (!STYLE_PAL[style]) style = "classic";
    curStyle = style;
    const pal = STYLE_PAL[style];
    $$("#mapStyleBar .ms-btn").forEach(b => b.classList.toggle("active", b.dataset.style === style));

    if (style === "classic") {
      if (oceanMesh) oceanMesh.visible = true;
      if (texSphere) texSphere.visible = false;
      if (rimMesh) rimMesh.visible = false;
      if (cloudsMesh) cloudsMesh.visible = false;
      if (landPts) landPts.visible = true;
    } else {
      const tex = await composeThemeTexture(style);
      if (curStyle !== style) return;
      if (oceanMesh) oceanMesh.visible = false;
      if (texSphere) { texSphere.material.map = tex; texSphere.material.needsUpdate = true; texSphere.visible = true; }
      if (rimMesh) { rimMesh.material.uniforms.cRim.value.setHex(pal.rim); rimMesh.visible = true; }
      if (cloudsMesh) {
        if (style === "satellite" && styleTexCache._clouds) {
          cloudsMesh.material.map = styleTexCache._clouds;
          cloudsMesh.material.needsUpdate = true;
          cloudsMesh.visible = true;
        } else cloudsMesh.visible = false;
      }
      if (landPts) landPts.visible = false;
    }
    if (atmoMesh) { atmoMesh.material.uniforms.cA.value.setHex(pal.atmoA); atmoMesh.material.uniforms.cB.value.setHex(pal.atmoB); }
    if (gridMesh) { gridMesh.material.color.setHex(pal.grid); gridMesh.material.opacity = pal.gridOp; }
    if (borderMats.world) borderMats.world.color.setHex(pal.world);
    if (borderMats.worldVisited) borderMats.worldVisited.color.setHex(pal.wVis);
    if (borderMats.prov) borderMats.prov.color.setHex(pal.prov);
    if (borderMats.provVisited) borderMats.provVisited.color.setHex(pal.pVis);
    if (borderMats.china) borderMats.china.color.setHex(pal.china);
    if (borderMats.dash) borderMats.dash.color.setHex(pal.dash);
    routes.forEach(r => { r.mat.color.setHex(r.intl ? pal.intl : pal.dom); });
    nodes.forEach(n => {
      const col = n.city.intl ? pal.intl : pal.dom;
      n.beam.material.color.setHex(col);
      n.glow.material.color.setHex(col);
      n.ring.material.color.setHex(col);
      n.ring2.material.color.setHex(col);
    });
    updateTerritoryLayer(tourRouteIdx);
    if (renderer && scene && camera) renderer.render(scene, camera);
  }

  /* ---------- 动态版图逐站渐进点亮 + 漫游发光小人（支持全球任意城市自动解析版图） ---------- */
  function pointInRing(lng, lat, r) {
    let inside = false;
    const n = r.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = r[i * 2], yi = r[i * 2 + 1], xj = r[j * 2], yj = r[j * 2 + 1];
      if (((yi > lat) !== (yj > lat)) && (lng < (xj - xi) * (lat - yi) / (yj - yi + 1e-12) + xi)) inside = !inside;
    }
    return inside;
  }
  function isInsideRings(lng, lat, rings) {
    let inside=false;
    for(const r of rings||[])if(pointInRing(lng,lat,r))inside=!inside;
    return inside;
  }
  function ringMinDist2(lng, lat, r) {
    let best = Infinity;
    for (let i = 0; i < r.length; i += 2) {
      const d = (r[i] - lng) * (r[i] - lng) + (r[i + 1] - lat) * (r[i + 1] - lat);
      if (d < best) best = d;
    }
    return best;
  }
  function ringBounds(r) {
    let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity, sLng = 0, sLat = 0;
    const n = r.length / 2;
    for (let i = 0; i < n; i++) {
      const x = r[i * 2], y = r[i * 2 + 1];
      if (x < minLng) minLng = x; if (x > maxLng) maxLng = x;
      if (y < minLat) minLat = y; if (y > maxLat) maxLat = y;
      sLng += x; sLat += y;
    }
    return { minLng, maxLng, minLat, maxLat, cLng: n ? sLng / n : 0, cLat: n ? sLat / n : 0, area: (maxLng - minLng) * (maxLat - minLat) };
  }
  function resolveTerritory(city) {
    if (!city) return null;
    if (cityTerrCache[city.id]) return cityTerrCache[city.id];
    const GB = window.GEO_BORDERS;
    if (!GB) return null;
    const code=String(city.country||"").toUpperCase();
    const isCN=["CN","CHN","HK","HKG","MO","MAC","TW","TWN"].includes(code)||(!code&&isInsideRings(city.lng,city.lat,GB.chinaBorder));
    const candidates=(GB.world||[]).filter(x=>x.cc===code||x.iso===code);
    const list=isCN?GB.chinaProvinces:candidates.length?candidates:GB.world;
    let matched = null, hitRing = null;
    for (const item of list) {
      if(!isInsideRings(city.lng,city.lat,item.rings))continue;
      const r = (item.rings || []).find(rg => pointInRing(city.lng, city.lat, rg));
      if (r) { matched = item; hitRing = r; break; }
    }
    if (!matched) {
      let bestDist = isCN?.08**2:candidates.length?.35**2:.035**2;
      for (const item of list) {
        for (const rg of (item.rings || [])) {
          const d = ringMinDist2(city.lng, city.lat, rg);
          if (d < bestDist) { bestDist = d; matched = item; hitRing = rg; }
        }
      }
    }
    if (!matched) return null;
    // 选取目标环（若命中环过小如小岛，则取主环计算漫游范围）
    let mainRing = hitRing || matched.rings[0];
    let mainB = ringBounds(mainRing);
    for (const rg of (matched.rings || [])) {
      const b = ringBounds(rg);
      if (b.area > mainB.area && b.area > mainB.area * 2.5 && !hitRing) { mainRing = rg; mainB = b; }
    }
    let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
    (matched.rings || []).forEach(rg => {
      const b = ringBounds(rg);
      if (b.minLng < minLng) minLng = b.minLng; if (b.maxLng > maxLng) maxLng = b.maxLng;
      if (b.minLat < minLat) minLat = b.minLat; if (b.maxLat > maxLat) maxLat = b.maxLat;
    });
    let anchorLng = city.lng * 0.45 + mainB.cLng * 0.55;
    let anchorLat = city.lat * 0.45 + mainB.cLat * 0.55;
    if (!isInsideRings(anchorLng, anchorLat, matched.rings)) {
      anchorLng = city.lng * 0.75 + mainB.cLng * 0.25;
      anchorLat = city.lat * 0.75 + mainB.cLat * 0.25;
      if (!isInsideRings(anchorLng, anchorLat, matched.rings)) { anchorLng = city.lng; anchorLat = city.lat; }
    }
    const shortName = String(matched.name || "").replace(/(省|市|自治区|壮族自治区|回族自治区|维吾尔自治区|特别行政区)$/, "");
    const res = {
      key: (isCN ? "CN:" : "W:") + (matched.adcode || matched.iso || matched.name),
      name: matched.name || city.name,
      shortName: shortName || matched.name || "",
      intl: !isCN,
      rings: matched.rings || [],
      bbox: { minLng, maxLng, minLat, maxLat, spanLng: Math.max(0.2, maxLng - minLng), spanLat: Math.max(0.2, maxLat - minLat) },
      anchorLng,
      anchorLat
    };
    cityTerrCache[city.id] = res;
    return res;
  }
  function buildTerritoryOverlays() {
    const TW = 2048, TH = 1024;
    terrVisitedCv = document.createElement("canvas"); terrVisitedCv.width = TW; terrVisitedCv.height = TH;
    terrVisitedTex = new THREE.CanvasTexture(terrVisitedCv); terrVisitedTex.anisotropy = 4;
    terrVisitedMesh = new THREE.Mesh(
      new THREE.SphereGeometry(R * 1.0028, 96, 64),
      new THREE.MeshBasicMaterial({ map: terrVisitedTex, transparent: true, opacity: 1, depthWrite: false })
    );
    globe.add(terrVisitedMesh);

    terrActiveCv = document.createElement("canvas"); terrActiveCv.width = TW; terrActiveCv.height = TH;
    terrActiveTex = new THREE.CanvasTexture(terrActiveCv); terrActiveTex.anisotropy = 4;
    terrActiveMesh = new THREE.Mesh(
      new THREE.SphereGeometry(R * 1.0033, 96, 64),
      new THREE.MeshBasicMaterial({ map: terrActiveTex, transparent: true, opacity: 0.95, depthWrite: false })
    );
    terrActiveMesh.visible = false;
    globe.add(terrActiveMesh);

    activeBorderMesh = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 0.96, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    activeBorderMesh.visible = false;
    globe.add(activeBorderMesh);
  }
  function buildTravelerMarker() {
    travelerDot = new THREE.Mesh(
      new THREE.SphereGeometry(.026, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xfff2b2, transparent: true, opacity: .98, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    travelerDot.visible = false;
    globe.add(travelerDot);

    travelerRing = new THREE.Mesh(
      new THREE.RingGeometry(.026, .042, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd66b, transparent: true, opacity: .92, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    travelerRing.visible = false;
    globe.add(travelerRing);
  }
  function updateTerritoryLayer(activeIdx) {
    if (!terrVisitedCv || !terrActiveCv) return;
    const GB = window.GEO_BORDERS || {};
    const TW = terrVisitedCv.width, TH = terrVisitedCv.height;
    const vCtx = terrVisitedCv.getContext("2d");
    const aCtx = terrActiveCv.getContext("2d");
    vCtx.clearRect(0, 0, TW, TH);
    aCtx.clearRect(0, 0, TW, TH);

    if (activeIdx < 0) {
      activeTerrMeta = null;
      if (tourBlank) {
        terrVisitedTex.needsUpdate = true;
        terrVisitedMesh.visible = false;
        terrActiveMesh.visible = false;
        if (activeBorderMesh) activeBorderMesh.visible = false;
        return;
      }
      const intlFill = curStyle === "guochao" ? "rgba(104,194,202,0.44)" : (curStyle === "satellite" ? "rgba(110,214,244,0.18)" : "rgba(105,212,244,0.24)");
      const domFill  = curStyle === "guochao" ? "rgba(224,174,86,0.46)" : (curStyle === "satellite" ? "rgba(246,204,106,0.18)" : "rgba(246,198,92,0.26)");
      (GB.world || []).forEach(c => { if (c.visited) drawGeoRings(vCtx, c.rings, TW, TH, intlFill, null, 0); });
      (GB.chinaProvinces || []).forEach(p => { if (p.visited) drawGeoRings(vCtx, p.rings, TW, TH, domFill, null, 0); });
      terrVisitedTex.needsUpdate = true;
      terrVisitedMesh.visible = true;
      terrActiveMesh.visible = false;
      if (activeBorderMesh) activeBorderMesh.visible = false;
      return;
    }

    const route = D.route || [];
    const curCity = M.cityById[route[activeIdx]];
    const curTerr = resolveTerritory(curCity);
    activeTerrMeta = curTerr;

    // 1. 已走过的历史版图：柔和留痕（一眼分清走过哪些、还没走到哪些）
    const seenPast = new Set();
    for (let i = 0; i < activeIdx; i++) {
      const pc = M.cityById[route[i]];
      const pt = resolveTerritory(pc);
      if (!pt || (curTerr && pt.key === curTerr.key) || seenPast.has(pt.key)) continue;
      seenPast.add(pt.key);
      drawGeoRings(
        vCtx, pt.rings, TW, TH,
        pt.intl ? "rgba(105,212,244,0.16)" : "rgba(246,198,92,0.17)",
        pt.intl ? "rgba(127,208,230,0.42)" : "rgba(246,216,139,0.42)",
        1.1
      );
    }
    terrVisitedTex.needsUpdate = true;
    terrVisitedMesh.visible = true;

    // 2. 当前正在播放的版图：高光呼吸面域 + 发光边界 + 小面积国家/直辖市聚光补强
    if (curTerr && curCity) {
      const isIntl = curCity.intl;
      drawGeoRings(aCtx,curTerr.rings,TW,TH,
        isIntl?"rgba(96,220,255,.40)":"rgba(255,185,93,.46)",null,0);
      terrActiveTex.needsUpdate = true;
      terrActiveMesh.visible = true;

      if (activeBorderMesh) {
        if (activeBorderMesh.geometry) activeBorderMesh.geometry.dispose();
        activeBorderMesh.geometry = new THREE.BufferGeometry().setFromPoints(ringsToSegments(curTerr.rings, R * 1.0064));
        activeBorderMesh.material.color.setHex(isIntl ? 0xb4f6ff : 0xfff1b5);
        activeBorderMesh.visible = true;
      }
    } else {
      terrActiveMesh.visible = false;
      if (activeBorderMesh) activeBorderMesh.visible = false;
    }
  }

  /* ---------- 五层高清全球国界 + 中国标准雄鸡轮廓/34省界/十段线 ---------- */
  function ringsToSegments(rings, radius) {
    const pts = [];
    (rings || []).forEach(ring => {
      const n = ring.length / 2;
      if (n < 2) return;
      for (let i = 0; i < n - 1; i++) {
        const a=ring[i*2],b=ring[i*2+1],dx=ring[i*2+2]-a,dy=ring[i*2+3]-b;
        if(Math.abs(dx)>180)continue;
        const nSeg=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))/2));
        for(let j=0;j<nSeg;j++)pts.push(latLng(b+dy*j/nSeg,a+dx*j/nSeg,radius),latLng(b+dy*(j+1)/nSeg,a+dx*(j+1)/nSeg,radius));
      }

    });
    return pts;
  }
  // 依据取景中心经纬度识别陆地，海域留空，不借用最近国家。
  const formatCoord=(lat,lng)=>Math.abs(lat).toFixed(2)+"°"+(lat<0?"S":"N")+"  /  "+Math.abs(lng).toFixed(2)+"°"+(lng<0?"W":"E");
  let atlas=null,outline=null,lastCountry=null,readTime=0,lastKey="";
  function readCenter(force=false){
    const gb=window.GEO_BORDERS;
    if(!gb)return;
    const enabled=!drawerOpen&&!M.state.touring&&!M.intro?.active()&&!M.state.zen;
    if(!enabled){if(outline)outline.visible=false;lastCountry=null;lastKey="";return;}
    const now=performance.now();
    if(!force&&now-readTime<42)return;
    readTime=now;
    const lat=globe.rotation.x*180/Math.PI;
    const lng=((-90-globe.rotation.y*180/Math.PI+180)%360+360)%360-180;
    const key=formatCoord(lat,lng),x=W/2+frame.x,y=H/2+frame.y;
    $("#geoAim").style.transform="translate("+x+"px,"+y+"px)";
    if(!force&&lastKey===key)return;
    lastKey=key;
    if(!atlas){
      atlas=[{name:"中国",iso:"CHN",rings:gb.chinaBorder},...gb.world].map(c=>({...c,boxes:c.rings.map(ringBounds)}));
      outline=new THREE.LineSegments(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({color:0xffdc92,transparent:true,opacity:.96,depthWrite:false}));
      globe.add(outline);
    }
    const country=atlas.find(c=>c.boxes.some(b=>lng>=b.minLng&&lng<=b.maxLng&&lat>=b.minLat&&lat<=b.maxLat)&&isInsideRings(lng,lat,c.rings));
    $("#geoCoords").textContent=key;
    $("#geoName").textContent=country?.name||"海域";
    if(country!==lastCountry){
      outline.visible=!!country;
      if(country){
        outline.geometry.dispose();
        outline.geometry=new THREE.BufferGeometry().setFromPoints(ringsToSegments(country.rings,R*1.006));
      }
      lastCountry=country;
    }
  }
  function syncVisitedBorders() {
    const GB = window.GEO_BORDERS;
    if (!GB) return;
    const visWorld = new Set(), visProv = new Set();
    (M.cities || []).forEach(c => {
      const t = resolveTerritory(c);
      if (!t) return;
      if (t.intl) visWorld.add(t.key);
      else visProv.add(t.key);
    });
    const visIso = new Set();
    (GB.world || []).forEach(item => {
      const k = "W:" + (item.iso || item.name);
      item.visited = visWorld.has(k);
      if (item.visited && item.iso) visIso.add(item.iso);
    });
    if (visProv.size > 0) visIso.add("CHN");
    (GB.chinaProvinces || []).forEach(pv => {
      const k = "CN:" + (pv.adcode || pv.name);
      pv.visited = visProv.has(k);
    });
    (GB.countryLabels || []).forEach(it => {
      if (Array.isArray(it) && it.length >= 6) it[5] = visIso.has(it[0]) ? 1 : 0;
    });
  }
  function buildBorders() {
    const GB = window.GEO_BORDERS;
    if (!GB) return;
    // ① 全球各国国界（非到访 / 已到访海外）
    const wNormal = [], wVisited = [];
    (GB.world || []).forEach(c => { (c.visited ? wVisited : wNormal).push(...c.rings); });
    borderMats.world = new THREE.LineBasicMaterial({ color: 0x89b7cc, transparent: true, opacity: .38, depthWrite: false });
    globe.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ringsToSegments(wNormal, R * 1.0036)), borderMats.world));
    borderMats.worldVisited = new THREE.LineBasicMaterial({ color: 0x7fd0e6, transparent: true, opacity: .82, depthWrite: false });
    globe.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ringsToSegments(wVisited, R * 1.0048)), borderMats.worldVisited));

    // ② 中国 34 省界（未到访淡金细线 / 已到访亮金轮廓）
    const pNormal = [], pVisited = [];
    (GB.chinaProvinces || []).forEach(pv => { (pv.visited ? pVisited : pNormal).push(...pv.rings); });
    borderMats.prov = new THREE.LineBasicMaterial({ color: 0xc8a765, transparent: true, opacity: .28, depthWrite: false });
    globe.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ringsToSegments(pNormal, R * 1.0042)), borderMats.prov));
    borderMats.provVisited = new THREE.LineBasicMaterial({ color: 0xf5d68e, transparent: true, opacity: .76, depthWrite: false });
    globe.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ringsToSegments(pVisited, R * 1.0050)), borderMats.provVisited));

    // ③ 中国标准国界外轮廓（雄鸡）+ 南海十段线
    borderMats.china = new THREE.LineBasicMaterial({ color: 0xf6d88b, transparent: true, opacity: .94, depthWrite: false });
    globe.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ringsToSegments(GB.chinaBorder, R * 1.0056)), borderMats.china));
    borderMats.dash = new THREE.LineBasicMaterial({ color: 0xdcb771, transparent: true, opacity: .74, depthWrite: false });
    globe.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ringsToSegments(GB.chinaDash, R * 1.0056)), borderMats.dash));

    // ④ 全球国名淡水印 DOM（仅缩放拉近时按视野动态淡入）
    const wrap = $("#glCountries");
    if (wrap && GB.countryLabels) {
      wrap.innerHTML = "";
      countryLbls = GB.countryLabels.map(it => {
        const [iso, zh, lng, lat, area, vis] = it;
        const el = document.createElement("span");
        el.className = "c-lbl" + (vis ? " vis" : "") + (iso === "CHN" ? " chn" : "");
        el.textContent = zh;
        wrap.appendChild(el);
        return { iso, zh, pos: latLng(lat, lng, R * 1.006), wpos: new THREE.Vector3(), area: +area || 0, visited: !!vis, el };
      });
    }
  }
  function setRelay(on) {
    relayOn = !!on;
    const b = $("#ttToggle");
    if (b) b.textContent = relayOn ? "暂停航线" : "继续航线";
  }
  function lookAt(lat, lng, z) {
    if (!globe || !camera) return;
    autoRotate = false;
    drawerOpen = false;
    const rot = rotFor(lat, lng);
    vel=0;
    gsap.killTweensOf(globe.rotation);
    gsap.killTweensOf(camera.position);
    gsap.killTweensOf(frame);
    globe.rotation.set(rot.x, rot.y, 0);
    if (typeof z === "number") camera.position.z = Math.max(2.92, Math.min(homeZ() + 2.6, z));
    frame.x = worldX();
    frame.y = worldY(camera.position.z);
    projectFrame();readCenter(true);
    nodes.forEach(n => { n.lx = null; n.ly = null; });
    layoutLabels();
    layoutCountries();
    renderer.render(scene, camera);
  }

  /* ---------- 17 城光柱 ---------- */
  function buildCities() {
    const gc = document.createElement("canvas"); gc.width = 4; gc.height = 64;
    const gx = gc.getContext("2d"), gg = gx.createLinearGradient(0, 64, 0, 0);
    gg.addColorStop(0, "rgba(255,255,255,1)"); gg.addColorStop(.28, "rgba(255,255,255,.62)"); gg.addColorStop(1, "rgba(255,255,255,0)");
    gx.fillStyle = gg; gx.fillRect(0, 0, 4, 64);
    const beamTex = new THREE.CanvasTexture(gc);
    const hc = document.createElement("canvas"); hc.width = hc.height = 64;
    const hx = hc.getContext("2d"), hg = hx.createRadialGradient(32, 32, 0, 32, 32, 32);
    hg.addColorStop(0, "rgba(255,255,255,.58)"); hg.addColorStop(.3, "rgba(255,255,255,.22)"); hg.addColorStop(1, "rgba(255,255,255,0)");
    hx.fillStyle = hg; hx.fillRect(0, 0, 64, 64);
    const glowTex = new THREE.CanvasTexture(hc);
    const up = new THREE.Vector3(0, 1, 0);
    D.route.forEach(id => {
      const c = M.cityById[id]; if (!c) return;
      const p = latLng(c.lat, c.lng, R), color = c.intl ? 0x7fd0e6 : 0xe6c27a;
      const node = new THREE.Group(); node.position.copy(p);
      node.quaternion.setFromUnitVectors(up, p.clone().normalize());
      globe.add(node);
      const beamGeo = new THREE.CylinderGeometry(.004, .016, .5, 12, 1, true); beamGeo.translate(0, .25, 0);   // 底座贴在地面，缩放时不会离地
      const beam = new THREE.Mesh(beamGeo,
        new THREE.MeshBasicMaterial({ color, map: beamTex, transparent: true, opacity: .8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide }));
      node.add(beam);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity: .34, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.scale.set(.24, .24, 1); node.add(glow);
      const ring = new THREE.Mesh(new THREE.RingGeometry(.018, .026, 36),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring.rotation.x = Math.PI / 2; ring.position.y = .006; node.add(ring);
      const ring2 = ring.clone(); node.add(ring2);
      const core = new THREE.Mesh(new THREE.SphereGeometry(.016, 12, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      core.position.y = .01; node.add(core);
      const hit = new THREE.Mesh(new THREE.SphereGeometry(.12, 10, 10), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      hit.position.y = .13; node.add(hit);
      const n = { id, city: c, node, beam, glow, ring, ring2, core, hit, el: null, line: null, lw: 0, lh: 0, cand: 0, vis: false, facing: 1, cf: 1, crowd: 0, sx: 0, sy: 0, lx: null, ly: null, wpos: new THREE.Vector3() };
      hit.userData.n = n; hitMeshes.push(hit); nodes.push(n);
    });
  }

  /* ---------- 航线：严格按时间轴串联，单束时光接力流光（取代 16 点齐飞） ---------- */
  function buildRoutes() {
    const seq = D.route.map(id => M.cityById[id]).filter(Boolean);
    for (let i = 0; i < seq.length - 1; i++) {
      const a = latLng(seq[i].lat, seq[i].lng, R + .03), b = latLng(seq[i + 1].lat, seq[i + 1].lng, R + .03);
      const dist = a.distanceTo(b), lift = .08 + dist * .20, pts = [];
      for (let j = 0; j <= 72; j++) {
        const t = j / 72;
        pts.push(a.clone().normalize().lerp(b.clone().normalize(), t).normalize().multiplyScalar(R + .03 + Math.sin(t * Math.PI) * lift));
      }
      const curve = new THREE.CatmullRomCurve3(pts), intl = seq[i + 1].intl || seq[i].intl;
      const color = intl ? 0x7fd0e6 : 0xd9b46c;
      const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: .28, blending: THREE.AdditiveBlending, depthWrite: false });
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(geo, mat);
      globe.add(line);
      routes.push({ curve, mat, line, totalPts: pts.length, from: seq[i], to: seq[i + 1], intl, color });
    }
    // 单束彗星头 + 5 个渐隐尾迹点
    cometHead = new THREE.Mesh(new THREE.SphereGeometry(.032, 12, 12), new THREE.MeshBasicMaterial({ color: 0xfff3cb, transparent: true, opacity: .98, blending: THREE.AdditiveBlending, depthWrite: false }));
    globe.add(cometHead);
    cometTrail = [];
    for (let k = 1; k <= 5; k++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(.026 - k * .0035, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0xf4d489, transparent: true, opacity: (.75 - k * .13), blending: THREE.AdditiveBlending, depthWrite: false }));
      globe.add(s);
      cometTrail.push(s);
    }
  }

  /* ---------- 底部 17 城胶囊栏 ---------- */
  function buildBar() {
    const bar = $("#cityBar");
    bar.innerHTML = D.route.map(id => {
      const c = M.cityById[id]; if (!c) return "";
      return `<button class="capsule${c.intl ? " int" : ""}" data-id="${c.id}"><i></i>${M.esc(c.name)}<small>${c.yearsShort}</small></button>`;
    }).join("");
    bar.addEventListener("click", e => {
      const b = e.target.closest(".capsule"); if (!b || M.state.touring) return;
      M.sound("click"); focusCity(b.dataset.id, true);
    });
    bar.addEventListener("pointerover", e => {
      const b = e.target.closest(".capsule"); if (!b || M.state.touring) return;
      setHover(nodes.find(n => n.id === b.dataset.id) || null);
    });
    bar.addEventListener("pointerleave", () => setHover(null));
    bar.addEventListener("wheel", e => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        bar.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    }, { passive: false });
  }

  /* ---------- 城市标注（DOM + 智能防重叠） ---------- */
  function buildLabels() {
    const wrap = $("#glLabels"), svg = $("#glLeaders");
    nodes.forEach(n => {
      const el = document.createElement("div");
      el.className = "lbl" + (n.city.intl ? " int" : "");
      el.innerHTML = `${M.esc(n.city.name)}<small>${n.city.yearsShort}</small>`;
      wrap.appendChild(el); n.el = el;
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      svg.appendChild(line); n.line = line;
    });
    requestAnimationFrame(() => { measure(); measureObstacles(); });
  }
  function measure() {
    nodes.forEach(n => { n.lw = n.el.offsetWidth || 60; n.lh = n.el.offsetHeight || 30; });
  }
  /* 文案 / 图例 / 提示 / 坐标牌的位置：城市标注一律避让，绝不压字 */
  let obstacles = [];
  function measureObstacles() {
    const cv = $("#glCanvas"); if (!cv) return;
    const cr = cv.getBoundingClientRect(), list = [];
    [".globe-legend", ".map-styles", ".globe-hint", ".globe-coord", ...(drawerOpen ? [] : [".globe-copy"])].forEach(s => {
      const el = $(s); if (!el) return;
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) return;
      list.push({ L: r.left - cr.left - 8, R: r.right - cr.left + 8, T: r.top - cr.top - 8, B: r.bottom - cr.top + 8 });
    });
    obstacles = list;
  }
  const tmp = new THREE.Vector3();
  function layoutLabels(relayTarget=null) {
    const svg = $("#glLeaders"); svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const orbiting=tourBlank&&M.state.touring;
    const dwW = orbiting?0:getDrawerWidth();
    const gc = globe.getWorldPosition(new THREE.Vector3());
    const placed = [];
    const vis = [];
    for (const n of nodes) {
      n.node.getWorldPosition(n.wpos);
      const cam = camera.position.clone().sub(n.wpos).normalize();
      const facing = n.wpos.clone().sub(gc).normalize().dot(cam);
      n.facing = facing;
      n.vis = facing > .12;
      if (!n.vis) { n.el.style.opacity = 0; n.line.style.opacity = 0; continue; }
      tmp.copy(n.wpos).project(camera);
      n.sx = (tmp.x * .5 + .5) * W; n.sy = (-tmp.y * .5 + .5) * H;
      vis.push(n);
    }
    vis.forEach(n => { n.crowd = vis.filter(o => o !== n && Math.hypot(o.sx - n.sx, o.sy - n.sy) < 140).length; });
    const priority=n=>n===hover?100:n.id===active?90:n.id===relayTarget?70:n.city.intl?20:0;
    vis.sort((a,b)=>priority(b)-priority(a)||a.crowd-b.crowd||a.sy-b.sy);
    const limit=drawerOpen?1:camera.position.z<homeZ()-1.1?10:W<680?2:4;
    const m = 10, bottom = H - (orbiting?0:BAR_H) - 6;
    for (const n of vis) {
      if(placed.length>=limit||(M.state.touring&&(!orbiting||!orbitLabels.has(n.id)))||autoOpen||dragging||n.sx<0||n.sx>W-dwW||n.sy<0||n.sy>bottom||(drawerOpen&&n.id!==active)){
        n.el.style.opacity=n.line.style.opacity=0;n.lx=n.ly=null;continue;
      }
      let best = null, bestScore = Infinity;
      for (let k = 0; k < CAND.length; k++) {
        const [ux, uy, r] = CAND[k];
        const cx = n.sx + ux * r * 1.25, cy = n.sy + uy * r * .92;
        const L = cx - n.lw / 2, Rr = cx + n.lw / 2, T = cy - n.lh / 2, B = cy + n.lh / 2;
        let score = r * .6;
        if (L < m || Rr > W - m - dwW || T < m || B > bottom) score += 6000;
        for (const o of vis) {                      // 不遮挡任何城市光柱
          if (o.sx > L - 7 && o.sx < Rr + 7 && o.sy > T - 7 && o.sy < B + 7) score += o === n ? 700 : 420;
        }
        for (const p of placed) {
          const ox = Math.min(Rr, p.R) - Math.max(L, p.L), oy = Math.min(B, p.B) - Math.max(T, p.T);
          if (ox > -5 && oy > -4) score += 3000 + Math.max(0, ox) * Math.max(0, oy);
        }
        for (const o of obstacles) {                   // 不压文案 / 图例 / 提示 / 坐标牌
          const ox = Math.min(Rr, o.R) - Math.max(L, o.L), oy = Math.min(B, o.B) - Math.max(T, o.T);
          if (ox > 0 && oy > 0) score += 3000 + ox * oy;
        }
        if (k === n.cand) score -= 180;                // 强滞回防抖：避免旋转/轻微缩放时标签来回跳位
        if (score < bestScore) { bestScore = score; best = { cx, cy, L, R: Rr, T, B, k }; }
      }
      if(bestScore>2000){n.el.style.opacity=n.line.style.opacity=0;continue;}
      n.cand = best.k; placed.push(best);
      if (n.lx === null || n.ly === null) { n.lx = best.cx; n.ly = best.cy; }
      else { n.lx += (best.cx - n.lx) * .22; n.ly += (best.cy - n.ly) * .22; }
      const isFuture = (tourBlank&&!orbiting) || (tourRouteIdx >= 0 && (routeOrder[n.id] ?? 99) > tourRouteIdx);
      // 微电影播放时左栏空间紧凑且漫游小人已直接标出当前城名，隐藏冗杂城市标签防止扎堆重叠
      const hideInTour = M.state.touring && !orbiting;
      n.el.style.opacity = hideInTour ? 0 : (isFuture ? .15 : 1);
      n.el.style.left = n.lx + "px"; n.el.style.top = n.ly + "px";
      const far = Math.hypot(n.lx - n.sx, n.ly - n.sy) > 16;
      n.line.style.opacity = (hideInTour || isFuture) ? 0 : (far ? .8 : 0);
      n.line.setAttribute("x1", n.sx); n.line.setAttribute("y1", n.sy);
      n.line.setAttribute("x2", n.lx); n.line.setAttribute("y2", n.ly);
    }
  }

  /* 缩放拉近时动态显示视野内的全球国名淡水印 */
  function layoutCountries() {
    if (!countryLbls.length) return;
    const z = camera.position.z;
    const fade = Math.max(0, Math.min(1, (5.85 - z) / 1.9));
    if (M.state.touring || dragging || fade <= 0.02) {
      countryLbls.forEach(c => { if (c.el.style.opacity !== "0") c.el.style.opacity = "0"; });
      return;
    }
    const orbiting=tourBlank&&M.state.touring;
    const dwW = orbiting?0:getDrawerWidth();
    const gc = globe.getWorldPosition(new THREE.Vector3());
    const cand = [];
    for (const c of countryLbls) {
      c.wpos.copy(c.pos).applyMatrix4(globe.matrixWorld);
      const camDir = tmp.copy(camera.position).sub(c.wpos).normalize();
      const facing = c.wpos.clone().sub(gc).normalize().dot(camDir);
      if (facing < .26) { c.el.style.opacity = "0"; continue; }
      c.wpos.project(camera);
      const sx = (c.wpos.x * .5 + .5) * W, sy = (-c.wpos.y * .5 + .5) * H;
      if (sx < 40 || sx > W - dwW - 40 || sy < 30 || sy > H - BAR_H - 24) { c.el.style.opacity = "0"; continue; }
      const dMid = Math.hypot(sx - W * .5, sy - H * .48);
      cand.push({ c, sx, sy, dMid });
    }
    cand.sort((a, b) => (b.c.visited - a.c.visited) || (b.c.area - a.c.area) || (a.dMid - b.dMid));
    const shown = [];
    for (const it of cand) {
      it.c.el.style.opacity = "0";
      if (shown.length >= 10 || it.c.iso===lastCountry?.iso) continue;
      let clash = false;
      for (const s of shown) {
        if (Math.abs(s.sx - it.sx) < 76 && Math.abs(s.sy - it.sy) < 26) { clash = true; break; }
      }
      if (clash) continue;
      // 避开城市光柱附近
      for (const n of nodes) {
        if (n.vis && Math.abs(n.sx - it.sx) < 54 && Math.abs(n.sy - it.sy) < 22) { clash = true; break; }
      }
      if (clash && !it.c.visited && it.c.iso !== "CHN") continue;
      shown.push(it);
      it.c.el.style.left = it.sx.toFixed(1) + "px";
      it.c.el.style.top = it.sy.toFixed(1) + "px";
      it.c.el.style.opacity = (fade * (it.c.iso === "CHN" ? .78 : (it.c.visited ? .72 : .48))).toFixed(2);
    }
  }

  /* ---------- 悬停 / 聚焦 ---------- */
  function setHover(n) {
    if (hover === n) return;
    if (hover) { hover.el.classList.remove("on"); gsap.to(hover.node.scale, { x: 1, y: 1, z: 1, duration: .3 }); }
    hover = n;
    $("#glCanvas").style.cursor = n ? "pointer" : "grab";
    if (n) { n.el.classList.add("on"); gsap.to(n.node.scale, { x: 1.5, y: 1.45, z: 1.5, duration: .3, ease: "power2.out" }); }
  }
  function setTourBlank() {
    orbitPhase=0;orbitProgress=-1;orbitLabels.clear();
    tourBlank = true;
    tourRouteIdx = -1;
    if (tourLegTween) { tourLegTween.kill(); tourLegTween = null; }
    tourLeg.t = 0;
    updateTerritoryLayer(-1);
    routes.forEach(r => { if (r.line) r.line.visible = false; });
    $$(".capsule").forEach(b => { b.classList.add("future-dim"); b.classList.remove("relay-now"); });
    if (travelerDot) travelerDot.visible = false;
    if (travelerRing) travelerRing.visible = false;
    const trEl = $("#glTraveler"); if (trEl) trEl.classList.remove("show");
  }
  function setTourProgress(idx, flyDur) {
    tourBlank = false;
    sunrise.visible=false;
    $("#actGlobe").classList.remove("in-orbit");
    tourRouteIdx = typeof idx === "number" ? idx : -1;
    if (tourLegTween) { tourLegTween.kill(); tourLegTween = null; }
    tourPhaseStart = wanderClock;
    updateTerritoryLayer(tourRouteIdx);
    const trEl = $("#glTraveler");
    if (tourRouteIdx < 0) {
      lastRelaySeg = -1;
      tourLeg.t = 1;
      routes.forEach(r => {
        if (r.line) { r.line.visible = true; r.line.geometry.setDrawRange(0, r.totalPts); }
      });
      $$(".capsule").forEach(b => b.classList.remove("future-dim"));
      if (travelerDot) travelerDot.visible = false;
      if (travelerRing) travelerRing.visible = false;
      if (trEl) trEl.classList.remove("show");
      return;
    }
    $$(".capsule").forEach(b => {
      const ord = routeOrder[b.dataset.id];
      b.classList.toggle("future-dim", typeof ord === "number" && ord > tourRouteIdx);
    });
    const dur = typeof flyDur === "number" ? flyDur : 0.52;
    if (tourRouteIdx > 0 && dur > 0.02) {
      tourLeg.t = 0;
      tourLegTween = gsap.to(tourLeg, { t: 1, duration: dur, ease: "power2.inOut", overwrite: "auto" });
    } else {
      tourLeg.t = 1;
    }
  }
  function setTourRouteIdx(idx) {
    setTourProgress(idx, idx >= 0 ? 0.52 : 0);
  }
  function toggleGuide(){
    if(!autoOpen)return;
    guidePaused=!guidePaused;
    pauseFlight(guidePaused);
    const v=$("#dwStage video");
    if(v){if(guidePaused)v.pause();else v.play().catch(()=>{});}
    $("#ttToggle").textContent=guidePaused?"▶ 继续":"⏸ 暂停";
    $("#actGlobe").classList.toggle("guide-paused",guidePaused);
  }
  function setAutoOpen(on) {
    if(guidePaused)toggleGuide();
    $("#ttToggle").textContent=on?"⏸ 暂停":relayOn?"暂停航线":"继续航线";
    autoOpen = !!on;
    if (autoOpenTimer) { clearInterval(autoOpenTimer); autoOpenTimer = null; }
    const btn = $("#ttAutoOpen"), ag = $("#actGlobe");
    if (btn) { btn.classList.toggle("on", autoOpen); btn.textContent = autoOpen ? "停止播放" : "逐城播放"; }
    if (ag) ag.classList.toggle("auto-opening", autoOpen);
    if(!autoOpen&&drawerOpen&&!M.state.touring)resize();
    if (!autoOpen) {
      if (tourRouteIdx>=0||tourBlank) setTourRouteIdx(-1);
      return;
    }
    const route = D.route || [];
    if (!route.length) return;
    autoOpenIdx = 0;
    const step = () => {
      if(guidePaused)return;
      if (!autoOpen || M.state.touring || M.state.act !== 0) { setAutoOpen(false); return; }
      const id = route[autoOpenIdx];
      setTourRouteIdx(autoOpenIdx);
      focusCity(id, false, { dur: .68, zoomMul: .74, silentSound: autoOpenIdx > 0 && autoOpenIdx % 3 !== 0 });
      const tt = $("#ttText"), c = M.cityById[id];
      if (tt && c) tt.textContent = `自动导览 · ${String(autoOpenIdx + 1).padStart(2, "0")}/${route.length} · ${c.yearsShort} ${c.name}`;
      autoOpenIdx++;
      if (autoOpenIdx >= route.length) {
        if (autoOpenTimer) { clearInterval(autoOpenTimer); autoOpenTimer = null; }
        setAutoOpen(false);
        updateTerritoryLayer(D.route.indexOf(id));
        resize();
        M.toast("已走过 "+route.length+" 座城市");
      }
    };
    step();
    if (route.length > 1) autoOpenTimer = setInterval(step, 2600);
  }
  function focusCity(id, fromBar, opts) {
    const o = opts || {};
    const dur = M.state.touring&&M.tour.paused()?0:(o.dur || 1.08);
    const zoomMul = o.zoomMul || .76;
    if (fromBar && autoOpen) setAutoOpen(false);
    const n = nodes.find(x => x.id === id), c = M.cityById[id];
    if (!n || !c) return;
    active = id; autoRotate = false;
    nodes.forEach(x => x.el.classList.toggle("on", x.id === id));
    $$(".capsule").forEach(b => b.classList.toggle("on", b.dataset.id === id));
    const bar = $("#cityBar"), cap = bar.querySelector(`[data-id="${id}"]`);
    if (cap&&!M.state.touring) bar.scrollTo({ left: cap.offsetLeft - bar.clientWidth / 2 + cap.offsetWidth / 2, behavior: dur < .6 ? "auto" : "smooth" });
    vel=0;
    const rot = rotFor(c.lat, c.lng);
    drawerOpen = true;
    BAR_H=M.state.touring?0:autoOpen?142:76;
    const targetZ = M.state.touring ? tourFitZ() : autoOpen ? fit(W-getDrawerWidth()-24,H-BAR_H-28) : Math.max(3.65,homeZ()*zoomMul);
    gsap.to(globe.rotation, { x: rot.x, y: shortest(globe.rotation.y, rot.y), duration: dur, ease: "power2.inOut", overwrite: "auto" });
    gsap.to(camera.position, { z: targetZ, duration: dur, ease: "power2.inOut", overwrite: "auto" });
    gsap.to(frame, { x: worldX(targetZ), y: worldY(targetZ), duration: Math.min(dur, .85), ease: "power2.inOut", overwrite: "auto" });
    if(!M.state.touring&&!autoOpen)updateTerritoryLayer(D.route.indexOf(id));
    openDrawer(c,o.item);
    if (!o.silentSound) M.sound("whoosh");
  }
  function closeDrawer() {
    M.currentCity = M.drawerPhoto = null;
    if (!drawerOpen) return;
    if(autoOpen)setAutoOpen(false);
    if(!M.state.touring&&tourRouteIdx>=0)setTourRouteIdx(-1);
    BAR_H=M.state.touring?0:142;
    drawerOpen = false; active = null; autoRotate = false;
    if(!M.state.touring&&!autoOpen)updateTerritoryLayer(-1);
    $("#cityDrawer").classList.remove("open");
    $("#cityDrawer").setAttribute("aria-hidden", "true");
    $("#actGlobe").classList.remove("drawer-open");
    nodes.forEach(x => x.el.classList.remove("on"));
    $$(".capsule").forEach(b => b.classList.remove("on"));
    gsap.to(".globe-copy", { opacity: 1, x: 0, duration: .6, ease: "power3.out", overwrite: "auto" });
    gsap.to(camera.position, { z: homeZ(), duration: 1.1, ease: "power3.inOut" });
    gsap.to(frame, { x: worldX(homeZ()), y: worldY(homeZ()), duration: 1.1, ease: "power3.inOut" });
    const home = rotFor(HOME.lat, HOME.lng);
    gsap.to(globe.rotation, { x: home.x, y: shortest(globe.rotation.y, home.y), duration: 1.6, ease: "power3.inOut" });
    measureObstacles();
  }

  /* ---------- 城市记忆抽屉（严格按五大展厅分栏归组，绝不混排） ---------- */
  let dwAllItems = [], dwHall = "all";
  function renderDrawerHallBar() {
    const bar = $("#dwHalls");
    if (!bar) return;
    const counts = {};
    dwAllItems.forEach(it => { const k = M.hallKeyOf(it); counts[k] = (counts[k] || 0) + 1; });
    const present = M.HALL_ORDER.filter(k => counts[k] > 0);
    if (present.length <= 1) {
      const hm = M.hallMeta(present[0] || "city_heritage");
      bar.innerHTML = `<span class="dw-hsingle" style="--hc:${hm.accent}">${hm.icon} ${hm.cn} · 全城 ${dwAllItems.length} 帧</span>`;
      return;
    }
    bar.innerHTML = `<button class="dw-hbtn${dwHall === "all" ? " on" : ""}" data-hall="all">全部 <i>${dwAllItems.length}</i></button>`
      + present.map(k => {
        const hm = M.hallMeta(k);
        return `<button class="dw-hbtn${dwHall === k ? " on" : ""}" data-hall="${k}" style="--hc:${hm.accent}">${hm.icon} ${hm.short} <i>${counts[k]}</i></button>`;
      }).join("");
  }
  function applyDrawerHall(hk,itemId) {
    dwHall = hk || "all";
    dwItems = dwHall === "all" ? dwAllItems : dwAllItems.filter(it => M.hallKeyOf(it) === dwHall);
    dwIndex = itemId?Math.max(0,dwItems.findIndex(x=>x.id===itemId)):0;
    const single = dwItems.length <= 1;
    $("#dwPrev").classList.toggle("off", single); $("#dwNext").classList.toggle("off", single);
    $("#dwPrev").disabled = single; $("#dwNext").disabled = single;
    renderDrawerHallBar();
    $("#dwThumbs").innerHTML = dwItems.map((it, i) => {
      const hm = M.hallMeta(it);
      const sDot = it.tier === "S" ? '<i class="dw-s">S</i>' : "";
      return it.type === "video"
        ? `<div class="dw-th vt" data-i="${i}" style="--hc:${hm.accent}" title="${M.esc(hm.cn + ' · ' + (it.label || ''))}"><img src="${it.poster}" alt="">${sDot}</div>`
        : `<div class="dw-th" data-i="${i}" style="--hc:${hm.accent}" title="${M.esc(hm.cn + ' · ' + (it.label || ''))}"><img src="${it.thumb || it.src}" alt="${M.esc(it.label)}">${sDot}</div>`;
    }).join("");
    $("#dwThumbs").onclick = e => { const t = e.target.closest("[data-i]"); if (t) { dwIndex = +t.dataset.i; renderDrawer(); } };
    renderDrawer();
  }
  function openDrawer(c,itemId) {
    M.currentCity=c.id; dwAllItems = c.items; dwCity = c;
    visited.add(c.id);
    const vCap = $(`.capsule[data-id="${c.id}"]`);
    if (vCap) vCap.classList.add("visited");
    updateRecords();
    // 出境城市的 en 已自带国家后缀（如 KOH LIPE · TH），不再重复拼接
    $("#dwEn").textContent = /·\s*[A-Z]{2}$/.test(c.en) ? c.en : c.en + " · " + c.country;
    $("#dwName").textContent = c.name;
    $("#dwMeta").textContent = `${c.years} · ${formatCoord(c.lat,c.lng)} · ${c.items.length} 帧`;
    $("#dwNote").textContent = c.note || "";
    const hb = $("#dwHalls");
    if (hb) hb.onclick = e => { const b = e.target.closest(".dw-hbtn[data-hall]"); if (b) { M.sound("click"); applyDrawerHall(b.dataset.hall); } };
    applyDrawerHall("all",itemId);
    const d = $("#cityDrawer");
    d.classList.add("open"); d.setAttribute("aria-hidden", "false");
    $("#actGlobe").classList.add("drawer-open");
    gsap.to(".globe-copy", { opacity: 0, x: -26, duration: .45, ease: "power2.out", overwrite: "auto" });
    measureObstacles();
  }
  function renderDrawer() {
    const it = dwItems[dwIndex]; if (!it) return; M.drawerPhoto=it.id;
    const hm = M.hallMeta(it);
    const blurSrc = it.type === "video" ? (it.poster || "") : (it.thumb || it.photo || it.src);
    const place = it.place && dwCity && it.place !== dwCity.name ? it.place : "";
    const hallTag = `${hm.icon} ${hm.cn}`;
    $("#dwStage").innerHTML = (blurSrc ? `<div class="dw-blur" style="background-image:url('${blurSrc}')"></div>` : "")
      + (it.type === "video"
      ? `<video src="${it.src}" poster="${it.poster || ""}" muted ${M.state.touring?"":"loop"} autoplay playsinline></video>`
      : `<img src="${it.photo || it.src}" alt="${M.esc(it.label)}">`)
      + `<span class="dw-hall-badge" style="--hc:${hm.accent}">${M.esc(hallTag)}</span>`
      + `<span class="dw-badge">${M.esc([it.label, place, it.date].filter(Boolean).join(" · "))}</span>`;
    $("#dwCount").textContent = String(dwIndex + 1).padStart(2, "0") + " / " + String(dwItems.length).padStart(2, "0");
    $$("#dwThumbs [data-i]").forEach((t, i) => t.classList.toggle("on", i === dwIndex));
    const box = $("#dwThumbs"), on = $("#dwThumbs .on");
    if (on && box&&!M.state.touring) box.scrollTo({ left: Math.max(0, on.offsetLeft - box.clientWidth / 2 + on.offsetWidth / 2), behavior: "smooth" });
    if(M.tour?.paused()||guidePaused){
      const v=$("#dwStage video");
      if(v){v.pause();if(M.tour?.paused())v.dataset.wasPlaying="1";}
    }
    if (it.hex) M.ambilight.set(it.hex, .7);
  }
  function showDrawerItem(idOrIdx) {
    if (!dwItems.length) return false;
    let idx = -1;
    if (typeof idOrIdx === "string") {
      idx = dwItems.findIndex(x => x.id === idOrIdx);
    } else if (typeof idOrIdx === "number" && Number.isFinite(idOrIdx)) {
      idx = ((Math.floor(idOrIdx) % dwItems.length) + dwItems.length) % dwItems.length;
    }
    if (idx < 0 || idx === dwIndex) return false;
    dwIndex = idx;
    renderDrawer();
    const media = $("#dwStage img, #dwStage video");
    if (media) gsap.fromTo(media, { opacity: .18, scale: 1.035 }, { opacity: 1, scale: 1, duration: .26, ease: "power2.out", overwrite: "auto" });
    return true;
  }
  function dwStep(d) { if (!dwItems.length) return; dwIndex = (dwIndex + d + dwItems.length) % dwItems.length; renderDrawer(); M.sound("click"); }

  /* ---------- 交互绑定 ---------- */
  function bind() {
    const c = $("#glCanvas");
    const pick = e => {
      const r = c.getBoundingClientRect();
      mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
      raycaster.setFromCamera(mouse, camera);
      const hit = raycaster.intersectObjects(hitMeshes, false)[0];
      return hit && hit.object.userData.n.vis ? hit.object.userData.n : null;
    };
    c.addEventListener("pointerdown", e => { if (M.state.touring) return; dragging = true; dragMoved = false; lastX = e.clientX; lastY = e.clientY; c.setPointerCapture(e.pointerId); gsap.killTweensOf(globe.rotation);vel=0; c.style.cursor = "grabbing"; });
    c.addEventListener("pointermove", e => {
      if (M.state.touring) return;
      if (dragging) {
        const dx = e.clientX - lastX, dy = e.clientY - lastY;
        if (Math.abs(dx) + Math.abs(dy) > 3) { dragMoved = true; if (autoOpen) setAutoOpen(false); }
        const rs = Math.max(.0014, Math.min(.0052, (camera.position.z - 2.4) * .00125));
        globe.rotation.y += dx * rs;
        globe.rotation.x = Math.max(-1.28, Math.min(1.28, globe.rotation.x + dy * rs * .85));
        vel = dx * rs * .12; lastX = e.clientX; lastY = e.clientY; idleT = 0;
      } else setHover(pick(e));
    });
    c.addEventListener("pointerup", e => {
      dragging = false; c.style.cursor = hover ? "pointer" : "grab";
      if (M.state.touring) return;
      if (!dragMoved) { const n = pick(e); if (n) { M.sound("click"); focusCity(n.id); } }
    });
    c.addEventListener("pointercancel",()=>{dragging=false;vel=0;});
    c.addEventListener("pointerleave", () => { if (!dragging) setHover(null); });
    c.addEventListener("wheel", e => {
      e.preventDefault();
      if (M.state.touring) return;
      const step = e.deltaY * (.0022 + Math.max(0, camera.position.z - 2.9) * .00055);
      gsap.to(camera.position, { z: Math.max(2.92, Math.min(homeZ() + 2.6, camera.position.z + step)), duration: .45, ease: "power2.out", overwrite: "auto" });
      gsap.to(frame, { x: worldX(), duration: .45, overwrite: "auto" });
    }, { passive: false });
    const ttb = $("#ttToggle");
    if (ttb) ttb.addEventListener("click", () => { M.sound("click"); autoOpen?toggleGuide():setRelay(!relayOn); });
    const tta = $("#ttAutoOpen");
    if (tta) tta.addEventListener("click", () => { M.sound("click"); if(autoOpen){setAutoOpen(false);closeDrawer();}else setAutoOpen(true); });
    const msb = $("#mapStyleBar");
    if (msb) msb.addEventListener("click", e => {
      const b = e.target.closest(".ms-btn"); if (!b) return;
      M.sound("click"); setStyle(b.dataset.style);
    });
    $("#dwClose").addEventListener("click", () => { if (autoOpen) setAutoOpen(false); M.sound("click"); closeDrawer(); });
    $("#dwPrev").addEventListener("click", () => dwStep(-1));
    $("#dwNext").addEventListener("click", () => dwStep(1));
    $("#dwFull").addEventListener("click", () => M.openLightbox(dwIndex, dwItems));
    const dwt = $("#dwTicket"); if (dwt) dwt.addEventListener("click", () => {
      const it = dwItems[dwIndex];
      if (it && M.openTicket) M.openTicket(it);
    });
    $("#dwStage").addEventListener("click", () => M.openLightbox(dwIndex, dwItems));
    document.addEventListener("keydown",e=>{
      if(autoOpen && !M.state.touring && !M.lb.open && !e.repeat && e.code==="Space" && !e.target.closest("dialog,input,textarea")){
        e.preventDefault();toggleGuide();
      }
    });
    window.addEventListener("resize", resize);
  }
  function resize() {
    if (!renderer) return;
    const el = $("#glCanvas"), r = el.getBoundingClientRect();
    if (r.width < 2) return;
    W = r.width; H = r.height;
    BAR_H=M.state.touring||M.state.zen?0:drawerOpen&&!autoOpen?76:142;
    renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    if (!dragging) {
      const tz = (M.state.touring && drawerOpen) ? tourFitZ() : ((!drawerOpen && intro.v >= .999) ? homeZ() : camera.position.z);
      if (M.state.touring && drawerOpen) gsap.to(camera.position, { z: tz, duration: .35, overwrite: "auto" });
      else if (!drawerOpen && intro.v >= .999) gsap.to(camera.position, { z: tz, duration: .4, overwrite: "auto" });
      gsap.to(frame, { x: worldX(tz), y: worldY(tz), duration: .4, overwrite: "auto" });
    }
    measure(); measureObstacles();
  }

  /* ---------- 开场：粒子聚合成球（贴图模式下汇聚后平滑融入万家灯火/山河） ---------- */
  function assemble(dur = 2.8) {
    intro.v = 0;
    const home=rotFor(HOME.lat,HOME.lng);
    if(!matchMedia("(prefers-reduced-motion:reduce)").matches)
      gsap.fromTo(globe.rotation,{y:home.y-.5},{y:home.y,duration:dur,ease:"power2.out",overwrite:true});
    if (landPts) landPts.visible = true;
    gsap.to(intro, { v: 1, duration: dur, ease: "expo.inOut", onComplete: () => {
      if (landPts && curStyle !== "classic") landPts.visible = false;
    } });
    gsap.fromTo(camera.position, { z: homeZ() + 4.6 }, { z: homeZ(), duration: dur, ease: "expo.out" });
  }

  /* ---------- 渲染循环 ---------- */
  function loop() {
    requestAnimationFrame(loop);
    if (!renderer || M.state.act !== 0 || document.hidden) return;
    const now=clock.getElapsedTime();
    const dt=Math.min(.08,Math.max(0,now-lastDtT));
    lastDtT=now;
    const tourPaused = !!(M.state.touring && M.tour && M.tour.paused && M.tour.paused());
    if (!tourPaused&&!guidePaused) wanderClock += dt;
    const t=wanderClock;
    if (intro.v < .999) {
      const a = landPts.geometry.attributes.position.array, f = intro.v;
      for (let i = 0; i < a.length; i++) a[i] = landStart[i] + (landTarget[i] - landStart[i]) * f;
      landPts.geometry.attributes.position.needsUpdate = true;
      if (landPts && curStyle !== "classic") {
        landPts.visible = true;
        landPts.material.opacity = .72 * (1 - Math.pow(f, 2.5));
      }
    }
    if (!dragging && !tourPaused) {
      idleT += 1;
      if (autoRotate && !drawerOpen && idleT > 90) globe.rotation.y += .00055 + vel;
      else if (Math.abs(vel) > .00001) globe.rotation.y += vel;
      vel *= .91;
    }
    // 滚轮拉近时动态增强全球国界与省界清晰度，并淡出左侧序章文案避免压住地球
    const zoomK = Math.max(0, Math.min(1, (homeZ() - camera.position.z) / Math.max(1, homeZ() - 2.95)));
    const ag = $("#actGlobe");
    if (ag) ag.classList.toggle("zoomed-in", !drawerOpen && camera.position.z < homeZ() - 1.15);
    if(borderMats.china){
      const onChina=lastCountry?.iso==="CHN" || (drawerOpen&&M.cityById[active]?.country==="CN") || (tourBlank&&M.cityById[D.route[0]]?.country==="CN");
      borderMats.china.opacity=onChina?.88:.36;
      borderMats.dash.opacity=onChina?.84:.4;
    }
    if (borderMats.world) borderMats.world.opacity = .25 + zoomK * .43;
    if (borderMats.worldVisited) borderMats.worldVisited.opacity = (tourBlank || tourRouteIdx >= 0) ? .14 : (.78 + zoomK * .2);
    if (borderMats.prov) borderMats.prov.opacity = .15 + zoomK * .36;
    if (borderMats.provVisited) borderMats.provVisited.opacity = (tourBlank || tourRouteIdx >= 0) ? .14 : (.72 + zoomK * .22);
    if (landPts && window.GEO_BORDERS && curStyle === "classic") landPts.material.opacity = .38 - zoomK * .18;
    if (terrActiveMesh && terrActiveMesh.visible) {
      const pulse = .74 + .26 * Math.sin(t * 3.6);
      terrActiveMesh.material.opacity = pulse;
      if (activeBorderMesh && activeBorderMesh.visible) activeBorderMesh.material.opacity = .78 + .22 * Math.sin(t * 3.6);
    }

    // 严格按时间轴的单束接力流光（微电影/逐城开窗时改为渐进轨迹生长 + 发光小人漫游）
    let relayTargetId = null;
    if (routes.length || tourRouteIdx>=0 || tourBlank) {
      if (tourBlank) {
        const progress=orbitProgress;
        routes.forEach((r,i)=>{
          if(!r.line)return;
          const q=Math.min(1,Math.max(0,progress-i));
          r.line.visible=q>0;
          r.line.geometry.setDrawRange(0,Math.max(2,Math.round(q*r.totalPts)));
          r.mat.opacity=.35+.56*(1-q);
        });
        if (cometHead) cometHead.visible = false;
        cometTrail.forEach(s => { s.visible = false; });
      } else if (tourRouteIdx >= 0) {
        routes.forEach((r, idx) => {
          if (idx < tourRouteIdx - 1) {
            if (r.line) { r.line.visible = true; r.line.geometry.setDrawRange(0, r.totalPts); }
            r.mat.opacity = .74;
          } else if (idx === tourRouteIdx - 1) {
            if (r.line) { r.line.visible = true; r.line.geometry.setDrawRange(0, Math.max(2, Math.round(tourLeg.t * r.totalPts))); }
            r.mat.opacity = .98;
          } else {
            if (r.line) r.line.visible = false;
            r.mat.opacity = 0;
          }
        });
        if (cometHead) cometHead.visible = false;
        cometTrail.forEach(s => { s.visible = false; });
        const curId = (D.route || [])[tourRouteIdx];
        const curCity = M.cityById[curId];
        relayTargetId = curId || null;
        $$(".capsule").forEach(b => b.classList.toggle("relay-now", b.dataset.id === curId));

        // 发光漫游小人：跨城时沿生长轨迹飞抵下一站，抵达后在当前亮起的版图内缓慢漫游
        const trEl = $("#glTraveler"), trLbl = $("#trLabel");
        if (curCity && travelerDot && travelerRing) {
          let localPos = null, trText = curCity.name;
          const flyingLeg = tourRouteIdx > 0 && tourLeg.t < 0.99 && routes[tourRouteIdx - 1];
          if (flyingLeg) {
            localPos = routes[tourRouteIdx - 1].curve.getPoint(Math.max(0, Math.min(1, tourLeg.t)));
            trText = "飞往 " + curCity.name;
          } else {
            const ct = activeTerrMeta || resolveTerritory(curCity);
            // 落点保持照片的经纬度，脉冲只改变亮度和大小。
            localPos=latLng(curCity.lat,curCity.lng,R*1.012);
            const areaTag = ct ? ct.shortName : "";
            trText = (areaTag && !curCity.name.includes(areaTag) ? areaTag + " · " : "") + curCity.name;
          }
          const tc = curCity.intl ? 0x8ef2ff : 0xffe48c;
          travelerDot.material.color.setHex(tc);
          travelerDot.position.copy(localPos);
          travelerDot.scale.setScalar(.92 + .18 * Math.sin(t * 5.2));
          travelerDot.visible = true;

          travelerRing.material.color.setHex(tc);
          travelerRing.position.copy(localPos);
          VEC_N.copy(localPos).normalize();
          travelerRing.quaternion.setFromUnitVectors(VEC_Z, VEC_N);
          const rp = (t * 1.15) % 1;
          travelerRing.scale.setScalar(.8 + rp * 2.5);
          travelerRing.material.opacity = (1 - rp) * .9;
          travelerRing.visible = true;

          if (trEl && trLbl) {
            const wpos = localPos.clone().applyMatrix4(globe.matrixWorld);
            const gc = globe.getWorldPosition(VEC_N);
            const camDir = tmp.copy(camera.position).sub(wpos).normalize();
            const facing = wpos.clone().sub(gc).normalize().dot(camDir);
            wpos.project(camera);
            const sx = (wpos.x * .5 + .5) * W, sy = (-wpos.y * .5 + .5) * H;
            const dwW = M.state.touring&&W<=680?0:getDrawerWidth();
            const inView = facing > 0.12 && sx > 14 && sx < W - dwW - 14 && sy > 20 && sy < H - 46;
            trEl.classList.toggle("intl", !!curCity.intl);
            trEl.classList.toggle("show", inView);
            if (inView) {
              if (trLbl.textContent !== trText) trLbl.textContent = trText;
              trEl.style.transform = `translate3d(${sx.toFixed(1)}px,${sy.toFixed(1)}px,0)`;
            }
          }
        }
      } else {
        routes.forEach(r => { if (r.line && !r.line.visible) { r.line.visible = true; r.line.geometry.setDrawRange(0, r.totalPts); } });
        const totalCycle = routes.length * SEG_DUR + PAUSE_DUR;
        if (relayOn && !M.state.touring) relayT = (relayT + dt) % totalCycle;
        const segIdx = Math.min(routes.length - 1, Math.floor(relayT / SEG_DUR));
        const inPause = relayT >= routes.length * SEG_DUR;
        const segU = inPause ? 1 : Math.max(0, Math.min(1, (relayT - segIdx * SEG_DUR) / SEG_DUR));
        const activeRoute = routes[segIdx];
        relayTargetId = inPause ? null : activeRoute.to.id;
        routes.forEach((r, idx) => {
          if (inPause) r.mat.opacity = .52;
          else if (idx < segIdx) r.mat.opacity = .48;
          else if (idx === segIdx) r.mat.opacity = .92;
          else r.mat.opacity = .18;
        });
        if (cometHead && activeRoute) {
          const cc = activeRoute.intl ? 0xaef0ff : 0xfff3cb;
          cometHead.material.color.setHex(cc);
          cometHead.position.copy(activeRoute.curve.getPoint(segU));
          cometHead.visible = !inPause;
          cometTrail.forEach((s, k) => {
            const tu = segU - (k + 1) * .045;
            if (!inPause && tu >= 0) {
              s.visible = true;
              s.material.color.setHex(activeRoute.intl ? 0x7fd0e6 : 0xf4d489);
              s.position.copy(activeRoute.curve.getPoint(tu));
            } else s.visible = false;
          });
        }
        if (segIdx !== lastRelaySeg) {
          lastRelaySeg = segIdx;
          const tt = $("#ttText");
          if (tt && activeRoute) {
            tt.textContent = inPause
              ? `时光轨迹 · ${D.footprint.countryCount || 4} 国 ${D.footprint.cityCount || routes.length + 1} 城足迹漫游`
              : `时光轨迹 · ${String(segIdx + 1).padStart(2, "0")}/${routes.length} · ${activeRoute.from.yearsShort} ${activeRoute.from.name} → ${activeRoute.to.yearsShort} ${activeRoute.to.name}`;
          }
          $$(".capsule").forEach(b => b.classList.toggle("relay-now", !inPause && (b.dataset.id === activeRoute.to.id || b.dataset.id === activeRoute.from.id)));
        }
      }
    }
    const kd = Math.max(.42, Math.min(1, (camera.position.z - 3.0) / 3.5));   // 相机越近光柱越短：聚焦南端城市时北方光柱不再戳出地球边缘
    const gc = globe.getWorldPosition(new THREE.Vector3());                   // 地球球心（世界坐标），用于屏幕空间限高
    nodes.forEach((n, i) => {
      const p = (t * .55 + i * .37) % 1;
      const cfT = 1 / (1 + Math.min(8, n.crowd || 0) * .36);                    // 密集片区（云贵川渝）进一步降低叠加亮度，避免过曝成白团
      const isHi = hover === n || active === n.id;
      const isRelay = relayTargetId === n.id;
      const ord = routeOrder[n.id];
      const age=(orbitProgress-(ord??0))/Math.max(1,D.route.length);
      const isFutureNode = tourBlank ? age<0 : tourRouteIdx>=0 && ord>tourRouteIdx;
      const flash=tourBlank&&age>=0?Math.exp(-age*15):0;
      const litBoost = isFutureNode ? 0 : tourBlank ? 1.4+2.3*flash : (isHi ? 1.52 : (isRelay ? 1.32 : (tourRouteIdx >= 0 ? .92 : (visited.has(n.id) ? 1.05 : 0.62))));
      n.cf += (cfT - n.cf) * .08;
      const rk = .55 + kd * .45;
      n.ring.scale.setScalar((1 + p * 2.4) * rk); n.ring.material.opacity = (1 - p) * .46 * n.cf * litBoost;
      const q = (t * .55 + i * .37 + .5) % 1;
      n.ring2.scale.setScalar((1 + q * 2.4) * rk); n.ring2.material.opacity = (1 - q) * .24 * n.cf * litBoost;
      n.glow.material.opacity = (.18 + Math.sin(t * 2.2 + i) * .05) * n.cf * litBoost;
      const gScale = (.045 + kd * .115) * (isHi ? 1.18 : 1);
      n.glow.scale.set(gScale, gScale, 1);
      n.core.visible = !isFutureNode;
      n.core.scale.setScalar((.26 + kd * .42)*(tourBlank?1.32+1.6*flash:isHi?1.3:.8));
      n.beam.visible = !isFutureNode;
      n.ring.visible = !isFutureNode;
      n.ring2.visible = !isFutureNode;
      n.glow.visible = !isFutureNode;
      const s = isHi ? 1.26 : (isRelay ? 1.16 : (visited.has(n.id) ? 1.02 : .84));
      const f = n.vis ? Math.max(0, Math.min(1, n.facing)) : 0;
      let sc = s * kd * (.1 + .9 * f) * (1 + Math.sin(t * 2 + i) * .05);
      if (n.vis && n.sy < 130) {                                              // 靠近画面上缘的节点：按屏幕空间限高，光柱顶端绝不冲出画面顶部
        const dir = tmp.copy(n.wpos).sub(gc).normalize();
        const y0 = n.sy, y1 = (-tmp.copy(n.wpos).addScaledVector(dir, .5).project(camera).y * .5 + .5) * H;
        if (y1 < y0) sc = Math.max(.02, Math.min(sc, (TOP_PAD - y0) / (y1 - y0)));
      }
      n.beam.scale.y = sc*(isHi||isRelay?.6:.16);
    });
    projectFrame();
    readCenter();
    stars.rotation.y = t * .0016;
    if (cloudsMesh && cloudsMesh.visible) cloudsMesh.rotation.y = t*.008;
    layoutLabels(relayTargetId);
    layoutCountries();
    renderer.render(scene, camera);
  }

  M.hooks[0] = {
    enter() {
      init(); resize();
      if (!running) { running = true; requestAnimationFrame(loop); }
      M.ambilight.off();
      if (M.state.touring) return;
      if (!M._globeSeen) { M._globeSeen = true; assemble(1.35); }
      gsap.fromTo(".globe-copy", { opacity: 0, x: -26 }, { opacity: 1, x: 0, duration: 1, delay: .1 });
    },
    leave() { if(autoOpen)setAutoOpen(false);if(drawerOpen)closeDrawer(); },
    escape() { closeDrawer(); }
  };
  M.initGlobe = init;
})();

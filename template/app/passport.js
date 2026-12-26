/* 第五幕：立体护照（烫金封面 3D 翻开 + 8 枚异形跨国地标章 + 可换头像 + 双导出） */
"use strict";
(function () {
  const M = window.MUSEUM, D = M.D, $ = M.$, $$ = M.$$;
  let inited = false, opened = false, stamping = null, avIdx = 0;

  /* ---------- 8 枚印章：形状与地标线稿各不相同，文字全部落在形状内部安全区 ---------- */
  /* 印章数据统一从 data.json 的 stamps 读取（页面与导出图同源，不再硬编码） */
  const STAMPS = (D.stamps && D.stamps.length ? D.stamps : []).map(s => ({
    cn: s.cn || s.name, en: s.en, yr: s.yr || s.year, shape: s.shape, icon: s.icon, ink: s.ink, extra: s.extra
  }));
  const SERIF = "Songti SC,SimSun,Noto Serif CJK SC,serif", MONO = "Cascadia Mono,Consolas,monospace";
  // Local SVG artwork. The same vector master is used for the book, print and canvas.
  const scenes = {
    上海: '<path d="M0 86V71H21V53H32V73H40L45 52V18H49V52L56 80H66V44H73V81H78V31L91 23V81H98V46L110 40V80H115V61H129V74H144V90H0Z"/><circle cx="47" cy="55" r="11"/><circle cx="47" cy="34" r="6"/><path stroke="#ff6848" stroke-width="5" d="M39 55H55M82 34V71"/><path fill="#fff7c4" d="M100 49h7v6h-7zM65 52h5v15h-5z"/>',
    广州: '<path d="M0 88V61H23V45H33V70H39V54H48V80H58Q72 46 55 24H82Q70 49 90 80H97V49H106V68H111V40H121V60H144V88Z"/><path d="M67 26V7H70V26M52 22H85V27H52Z"/><path d="M61 28Q71 53 65 78M76 28Q68 53 82 78M64 43H76M65 59H79" fill="none" stroke="#ffbc44" stroke-width="3"/><path stroke="#fff6cc" stroke-width="3" d="M42 61V73M114 47V65"/>',
    深圳: '<path d="M0 78L32 58V73L45 49V80H53L67 16L79 75L90 38L99 81L116 52L122 72L144 64V89H0Z"/><path d="M67 33V75H58M90 50V76H85" fill="#fffbe0"/><path fill="#00879a" d="M0 75Q35 67 72 77T144 74V88H0Z"/><path fill="#fffced" d="M28 71L46 40V71ZM21 74H57L50 81H29Z"/>',
    重庆: '<path d="M0 53L23 42L41 65L68 41L110 63L144 42V89H0Z" opacity=".53"/><path d="M2 86V64H25V42L18 39L41 32L63 40L56 43V59H77V49L70 46L101 34L131 46L123 49V87Z"/><path fill="#ff9f36" d="M21 48H60V52H21ZM15 62H62V67H15ZM73 56H128V61H73ZM69 70H133V75H69Z"/><path fill="none" stroke="#fff6bd" stroke-dasharray="5 5" stroke-width="5" d="M28 56H55M24 73H58M81 65H121M87 51H118"/><path d="M12 19L121 37" stroke="#152036" stroke-width="2"/><rect x="65" y="27" width="18" height="14" rx="4"/><path stroke="#fff1b1" stroke-width="5" d="M69 33H79"/>',
    丽江: '<path d="M0 78L38 36L51 52L76 16L113 59L120 47L144 72V89H0Z"/><path fill="#fffdf3" d="M25 51L38 36L51 52L39 47L36 53L33 47ZM49 55L76 16L104 49L85 40L81 50L70 38L65 47L61 45Z"/><path fill="#2689b0" d="M0 71L39 58L79 81L111 60L144 76V87H0Z"/><path d="M0 84L29 70L60 85L104 74L144 82V90H0Z"/>',
    千户苗寨: '<path d="M0 59L29 45L63 69L112 43L144 60V88H0Z" opacity=".45"/><path d="M0 90V73L24 58L41 66V61L27 54Q56 55 72 40Q59 45 39 37Q60 36 72 18Q84 36 105 37Q85 45 72 40Q88 55 117 54L103 61V66L120 54L144 70V90Z"/><path fill="#ffbc54" d="M49 61H95V67H49ZM58 42H86V47H58Z"/><path stroke="#fff5c1" stroke-width="8" stroke-dasharray="5 6" d="M48 75H100M16 77H34M112 74H130"/><path stroke="#13283e" stroke-width="3" d="M72 9V26"/>',
    丽贝岛: '<path fill="#139aa2" d="M0 60Q33 51 69 61T144 56V90H0Z"/><path d="M27 60Q40 46 34 31L39 29Q48 46 34 66ZM36 32Q12 28 15 45Q20 38 36 32Q17 33 17 21L34 27Q35 11 52 14L41 28Q62 17 65 34L42 32Q58 39 51 50Z"/><path fill="#fff9d0" d="M0 66L55 64L0 77Z"/><path d="M46 66H109L126 52L115 71L102 77H55ZM59 55H97L89 50H67Z"/><path stroke="#11293e" stroke-width="3" d="M65 54V68M91 54V68"/><path stroke="#fff" stroke-width="3" d="M14 81H52M84 82H122"/>',
    新加坡: '<path d="M0 68H26V80H38L44 42H61L58 80H68L70 41H86L88 80H98L96 39H112L118 80H128V68H144V92H0Z"/><path d="M28 34Q75 36 124 24L117 37Q82 47 39 44Z"/><path stroke="#ffe898" stroke-width="4" d="M50 48L47 77M76 48V78M103 44L106 77"/><path d="M2 76Q28 40 56 78Z" fill="#fff9d4"/><path d="M3 82Q33 76 80 80T144 79" stroke="#18aeb2" stroke-width="6"/>'
  };
  const motifs=[
    '<path d="M0 82L34 43L51 59L75 28L117 71L132 60L144 80V90H0Z"/><path fill="#fff" d="M57 51L75 28L95 49L77 42L73 48L68 44Z"/>',
    '<path d="M0 68Q36 54 72 70T144 69V90H0ZM36 58H108L96 72H50ZM66 14V54H34Z"/><path d="M71 24V54H101Z" fill="#fffce5"/>',
    '<path d="M0 88V60H22V47H38V75H46V37H60V73H65V20H81V52H94V42H108V73H115V57H144V90Z"/><path stroke="#fff6cb" stroke-width="5" stroke-dasharray="6 6" d="M72 30V71M53 45V70M101 48V74"/>'
  ];
  const hues=["#ff694d","#ffc238","#2ddabc","#ff779a","#51c1ff","#ff9846","#49e2db","#b99bff"];
  const shapes=[
    "M6 77V32L31 7H113L138 32V77Z",
    "M6 77V39Q72 -22 138 39V77Z",
    "M6 77V60A66 53 0 0 1 138 60V77Z",
    "M6 77V24L72 6L138 24V77Z"
  ];
  function stampSVG(s, prefix="seal") {
    const i=Math.max(0,STAMPS.indexOf(s)), sky=hues[i%8], ink="#10263c", cream="#fff7dc";
    const city=String(s.cn||""), years=[...new Set(String(s.yr||"").match(/(?:19|20)\d{2}/g)||[])];
    const year=years.length>2?years[0]+"–"+years.at(-1):years.join(" / ")||String(s.yr||"").slice(0,10);
    const label=M.esc([city,s.en,year,s.extra].filter(Boolean).join(" · "));
    const size=Math.min(31,119/Math.max(1,Array.from(city).length));
    const top=shapes[[0,3,2,1,2,0,1,3][i%8]].slice(0,-1);
    const outline=top+"V129Q138 140 127 142L72 151L17 142Q6 140 6 129Z";
    const emblem=scenes[city]||motifs[i%motifs.length];
    const id=prefix+"-"+i;
    const sun=[27,26,104,99,40,104,103,54][i%8];
    return `<svg xmlns="http://www.w3.org/2000/svg" width="432" height="474" viewBox="0 0 144 158" role="img" aria-label="${label}">
      <title>${label}</title><defs><clipPath id="${id}"><path d="${outline}"/></clipPath></defs>
      <path d="${outline}" stroke="${cream}" stroke-width="9" stroke-linejoin="round" fill="${cream}"/>
      <g clip-path="url(#${id})">
       <path fill="${sky}" d="M0 0H144V90H0Z"/>
       <circle cx="${sun}" cy="41" r="16" fill="#fff6b1"/>
       <g fill="${ink}">${emblem}</g>
       <path fill="${cream}" d="M0 83.5H144V122H0Z"/>
       <path fill="${ink}" d="M0 122H144V158H0Z"/>
       <g text-anchor="middle" font-family="Microsoft YaHei, PingFang SC, sans-serif" font-weight="900">
        <text transform="translate(72 113.6) scale(1 1.10)" fill="${ink}" stroke="${ink}" stroke-width=".65" font-size="${size}">${M.esc(city)}</text>
        <text transform="translate(72 ${year.length>6?139:141.5}) scale(1 1.18)" fill="${cream}" font-family="Arial,sans-serif" font-size="${year.length>6?16:19}">${M.esc(year||"✦")}</text>
       </g>
      </g>
      <path d="${outline}" fill="none" stroke="${ink}" stroke-width="2.5" stroke-linejoin="round"/>
    </svg>`;
  }


  /* ---------- 初始化 ---------- */
  function init() {
    if (inited) return; inited = true;
    $("#stamps").innerHTML = STAMPS.map((s, i) => `<div class="stamp" id="stamp${i}" style="color:${s.ink}">${stampSVG(s)}</div>`).join("");
    const F = D.footprint;
    $("#passportBadges").innerHTML = [[F.countryCount, "个国家"], [F.cityCount, "座城市"], [F.latSpan + "°", "纬度跨度"], [M.S.total, "张照片记录"]]
      .map(x => `<div><b>${x[0]}</b><span>${x[1]}</span></div>`).join("");
    $("#persona").textContent = "山海夜行者";
    $("#serial").textContent = `NO. ${F.countryCount}C-${F.cityCount}T / ${M.S.total}`;
    if(location.protocol==="file:"){
      try{
        const p=M.photoById[localStorage.getItem("portrait:"+location.pathname)];
        if(p)D.avatars.unshift({...p,src:p.photo,data:p.thumb});
      }catch{}
    }
    setAvatar(0,true);
    bind();
    M.passport = { changePortrait:a=>{
      D.avatars=[a,...D.avatars.filter(x=>x.id!==a.id)];
      D.passportPhotoId=a.id;
      setAvatar(0,true);
      if(!opened)openBook();
    },opened:()=>opened, open: openBook, stamp: stampAll, reset: resetBook, revealAll, buildPrintBook, stamps: STAMPS };
  }
  function portraitSource(a,canvas=false){
    if(!a)return "";
    if(canvas&&location.protocol==="file:"&&a.data)return a.data;
    return (a.src?.startsWith("assets/")&&a.src)||M.photoById[a.id]?.photo||a.src||a.data;
  }
  function setAvatar(i, silent) {
    avIdx = ((i % D.avatars.length) + D.avatars.length) % D.avatars.length;
    const a = D.avatars[avIdx], img = $("#avatarImg");
    const swap = () => { img.src = portraitSource(a); img.alt = `${a.label} · ${a.date}`; gsap.to(img, { opacity: 1, duration: .28 }); };
    if (silent) { swap(); return; }
    M.sound("click");
    gsap.to(img, { opacity: 0, duration: .16, onComplete: swap });
  }

  /* ---------- 封面 3D 翻开 + 依次盖章 ---------- */
  function resetBook() {
    opened = false;
    if (stamping) { stamping.kill(); stamping = null; }
    const cov = $("#ppCover");
    cov.style.display = "";
    gsap.set(cov, { rotationY: 0, opacity: 1 });
    gsap.set(".stamp", { opacity: 0, scale: 1.9, rotate: -16 });
    const cnt = $("#stampCount"); if (cnt) cnt.textContent = "0 / " + $$(".stamp").length;
  }
  function openBook(delay = .1, gap = .5) {
    if (opened) return stampAll(.1, gap);
    opened = true;
    M.sound("whoosh");
    gsap.to("#ppCover", { rotationY: -180, duration: 1.15, ease: "power2.inOut", transformOrigin: "50% 50%", onComplete: () => { $("#ppCover").style.display = "none"; } });
    gsap.fromTo("#passportBook", { rotateX: 10, y: 26, scale: .95 }, { rotateX: 0, y: 0, scale: 1, duration: 1.2, ease: "power3.out" });
    return stampAll(1.0 + delay, gap);
  }
  function stampAll(delay = .35, gap = .5) {
    if (stamping) stamping.kill();
    gsap.set(".stamp", { opacity: 0, scale: 1.9, rotate: -16 });
    const total = $$(".stamp").length, cnt = $("#stampCount");
    if (cnt) cnt.textContent = "0 / " + total;
    stamping = gsap.timeline();
    $$(".stamp").forEach((s, i) => {
      stamping.to(s, {
        opacity: 1, scale: 1, rotate: 0,
        duration: .34, ease: "back.out(2.6)",
        onStart: () => { M.sound("stamp"); if (cnt) cnt.textContent = (i + 1) + " / " + total; }
      }, delay + i * gap);
    });
    return stamping;
  }

  function revealAll() {
    opened = true;
    if (stamping) { stamping.kill(); stamping = null; }
    const cov = $("#ppCover"); if (cov) cov.style.display = "none";
    gsap.set("#passportBook", { rotateX: 0, y: 0, scale: 1 });
    const list = $$(".stamp");
    list.forEach((s, i) => gsap.set(s, { opacity: 1, scale: 1, rotate: 0 }));
    const cnt = $("#stampCount"); if (cnt) cnt.textContent = `${list.length} / ${list.length}`;
  }
  function bind() {
    const cov = $("#ppCover");
    cov.addEventListener("click", () => openBook());
    cov.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openBook(); } });
    $("#stampBtn").addEventListener("click", () => { if (!opened) openBook(); else stampAll(.1, .42); });
    $("#avatar").addEventListener("click", () => M.choosePortrait?.());
    $("#avatar").addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); M.choosePortrait?.(); } });
    $("#exportBtn").addEventListener("click", exportPassport);
    $("#posterBtn").addEventListener("click", exportPoster);
    const pbBtn = $("#printBookBtn");
    if (pbBtn) pbBtn.addEventListener("click", () => {
      M.sound("click");
      buildPrintBook();
      M.toast("正在打开打印预览 · 目标选「另存为 PDF」");
      setTimeout(() => window.print(), 180);
    });
  }

  /* ---------- 一键打印 PDF 纪念册（A4 竖版画册排版） ---------- */
  function buildPrintBook() {
    const el = $("#printBook");
    if (!el) return null;
    const F = D.footprint || {};
    const name = ($("#holderName") && $("#holderName").value) || D.holder || "旅行者";
    const routeCities = (D.route || []).map(id => M.cityById[id]).filter(Boolean);
    const recs = M.computeTravelRecords ? M.computeTravelRecords() : { totalKm: 0, farthestKm: 0, farthestPair: ["—", "—"] };
    // 按城市挑选最多 18 张代表作（优先含 EXIF 的横版/高清实拍）
    const picks = [];
    const seen = new Set();
    for (const c of routeCities) {
      const cand = (c.items || []).filter(it => it.type === "photo" && it.photo && !seen.has(it.id));
      const best = cand.sort((a, b) => (b.fnum ? 1 : 0) - (a.fnum ? 1 : 0) || (b.mp || 0) - (a.mp || 0))[0];
      if (best) { seen.add(best.id); picks.push({ city: c, it: best }); }
    }
    const extra = M.photos.filter(p => !seen.has(p.id) && p.fnum).slice(0, Math.max(0, 18 - picks.length));
    extra.forEach(p => { seen.add(p.id); picks.push({ city: { name: p.place || "旅途" }, it: p }); });
    const pages = [];
    for (let i = 0; i < picks.length; i += 6) pages.push(picks.slice(i, i + 6));

    // 主力器材汇总（与第四幕同源：直接取 D.stats.devices 的 7 台主力机）
    const devs = [...(D.stats && D.stats.devices ? D.stats.devices : [])]
      .sort((a, b) => a.first - b.first || b.count - a.count);
    const av = portraitSource(D.avatars[avIdx]);

    el.innerHTML = `
      <section class="pb-page pb-cover">
        <div class="pb-kicker">TRAVEL ARCHIVE · PERSONAL EDITION</div>
        <h1>个人旅行纪念册</h1>
        <p class="pb-sub">山海有期 · 岁岁重逢</p>
        ${av ? `<div class="pb-hero"><img src="${av}" alt="封面留影"></div>` : ""}
        <div class="pb-holder">编者 / 持有人：<b>${M.esc(name)}</b></div>
        <div class="pb-stats">
          <div><b>${F.countryCount ?? 0}</b><span>个国家</span></div>
          <div><b>${F.cityCount ?? 0}</b><span>座城市</span></div>
          <div><b>${F.latSpan || 30}°</b><span>纬度跨度</span></div>
          <div><b>~${(recs.totalKm || 0).toLocaleString("en-US")}</b><span>累计航程 km</span></div>
          <div><b>${M.S.total}</b><span>张照片记录</span></div>
        </div>
        <div class="pb-foot">本地离线生成 · 原图参数取自真实 EXIF · 可直接另存 PDF 或装订成册</div>
      </section>

      <section class="pb-page">
        <header class="pb-hdr"><b>第一章 · 时光足迹与签证页</b><span>${F.countryCount ?? 0} 国 ${F.cityCount ?? 0} 城</span></header>
        <table class="pb-table">
          <thead><tr><th>#</th><th>年份</th><th>城市</th><th>经纬度</th><th>帧数</th><th>纪行短记</th></tr></thead>
          <tbody>
            ${routeCities.map((c, i) => `<tr><td>${String(i + 1).padStart(2, "0")}</td><td>${M.esc(c.years)}</td><td><b>${M.esc(c.name)}</b></td><td class="mono">${c.lat.toFixed(2)}°N, ${c.lng.toFixed(2)}°E</td><td>${c.items.length}</td><td>${M.esc(c.note || "")}</td></tr>`).join("")}
          </tbody>
        </table>
        <div class="pb-stamps-title">城市纪念章</div>
        <div class="pb-stamps">${STAMPS.map(s => `<div class="pb-stamp" style="color:${s.ink}">${stampSVG(s,"paper")}</div>`).join("")}</div>
      </section>

      ${pages.map((chunk, pi) => `
      <section class="pb-page">
        <header class="pb-hdr"><b>第二章 · 光影精选档案（${pi + 1} / ${pages.length}）</b><span>真实 EXIF 铭牌</span></header>
        <div class="pb-grid">
          ${chunk.map(({ city, it }) => {
            const ex = [it.device, it.focal, it.fnum, it.shutter, it.iso].filter(Boolean).join(" · ");
            return `<figure class="pb-card">
              <div class="pb-img"><img src="${it.photo || it.src}" alt="${M.esc(it.label || "")}"></div>
              <figcaption>
                <div class="pb-ct"><b>${M.esc(it.label || city.name)}</b><span>${M.esc(it.place || city.name)} · ${M.esc(it.date || it.year || "")}</span></div>
                ${ex ? `<div class="pb-ex">${M.esc(ex)}</div>` : ""}
              </figcaption>
            </figure>`;
          }).join("")}
        </div>
      </section>`).join("")}

      <section class="pb-page">
        <header class="pb-hdr"><b>第三章 · 器材档案与卷尾语</b><span>EXIF 实测统计</span></header>
        <table class="pb-table">
          <thead><tr><th>设备型号</th><th>服役年份</th><th>原图张数</th><th>像素中位</th></tr></thead>
          <tbody>
            ${devs.map(d => {
              const yrStr = d.first === d.last ? String(d.first) : `${d.first}—${d.last}`;
              const med = d.mpMedian ? Number(d.mpMedian).toFixed(1) + " MP" : "—";
              return `<tr><td><b>${M.esc(d.name)}</b></td><td>${yrStr}</td><td>${d.count}</td><td>${med}</td></tr>`;
            }).join("")}
          </tbody>
        </table>
        <div class="pb-colophon">
          <p>“走过山海，留住光影。最远的不是两座城市之间的直线距离，而是多年后再翻开一张旧照片时，仍能记得当时的风、光线和快门声。”</p>
          <div class="pb-sig">旅行数字博物馆 · ${M.esc(name)} 典藏</div>
        </div>
      </section>
    `;
    return el;
  }

  /* ---------- 导出工具 ---------- */
  const loadImage = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("image")); i.src = src; });
  const rr = (x, a, b, w, h, r) => { x.beginPath(); x.roundRect(a, b, w, h, r); };
  const stampImg = async s => loadImage("data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(stampSVG(s).replaceAll("currentColor", s.ink)))));
  async function save(c, name, btn, old, ok) {
    const blob = await new Promise(r => c.toBlob(r, "image/png"));
    if (!blob) throw new Error("empty");
    const a = document.createElement("a");
    a.download = name; a.href = URL.createObjectURL(blob); a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    M.toast(ok);
  }
  const holder = () => ($("#holderName").value || "旅行者").replace(/[\\/:*?"<>|]/g, "");

  /* 2× 横版高清护照图（与网页版同款：同心圆防伪底纹 + 金色内框 + 旅字印徽 + 书脊暗影） */
  async function exportPassport() {
    const btn = $("#exportBtn"), old = btn.textContent;
    btn.disabled = true; btn.textContent = "正在生成…";
    try {
      const c = document.createElement("canvas"); c.width = 2000; c.height = 1260;
      const x = c.getContext("2d"), F = D.footprint;
      x.fillStyle = "#070b10"; x.fillRect(0, 0, 2000, 1260);
      const g = x.createLinearGradient(0, 0, 2000, 1260);
      g.addColorStop(0, "#142f46"); g.addColorStop(1, "#0b2033");
      x.fillStyle = g; rr(x, 70, 55, 1860, 1140, 12); x.fill();
      // 同心圆防伪底纹（左右页各一组，裁切在页内）
      x.save(); rr(x, 70, 55, 1860, 1140, 12); x.clip();
      x.lineWidth = 1.2;
      [[535, 625], [1465, 625]].forEach(([cx, cy]) => {
        for (let r = 70; r < 760; r += 30) {
          x.strokeStyle = `rgba(185,155,94,${Math.max(.02, .085 - r * .00006).toFixed(3)})`;
          x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke();
        }
        x.strokeStyle = "rgba(185,155,94,.045)";
        for (let k = 0; k < 24; k++) {
          const a = k * Math.PI / 12;
          x.beginPath(); x.moveTo(cx + Math.cos(a) * 70, cy + Math.sin(a) * 70); x.lineTo(cx + Math.cos(a) * 760, cy + Math.sin(a) * 760); x.stroke();
        }
      });
      x.restore();
      // 金色外框 + 内框
      x.strokeStyle = "#b99b5e"; x.lineWidth = 2; rr(x, 70, 55, 1860, 1140, 12); x.stroke();
      x.strokeStyle = "rgba(185,155,94,.55)"; x.lineWidth = 1.5; rr(x, 92, 77, 1816, 1096, 8); x.stroke();
      // 书脊暗影
      const sp = x.createLinearGradient(930, 0, 1070, 0);
      sp.addColorStop(0, "rgba(0,0,0,0)"); sp.addColorStop(.5, "rgba(0,0,0,.58)"); sp.addColorStop(1, "rgba(0,0,0,0)");
      x.fillStyle = sp; x.fillRect(930, 55, 140, 1140);
      x.strokeStyle = "rgba(185,155,94,.5)"; x.lineWidth = 1.5; x.beginPath(); x.moveTo(1000, 55); x.lineTo(1000, 1195); x.stroke();
      // 左上角「旅」字印徽
      x.strokeStyle = "#b99b5e"; x.lineWidth = 2; x.beginPath(); x.arc(170, 160, 44, 0, Math.PI * 2); x.stroke();
      x.strokeStyle = "rgba(185,155,94,.5)"; x.lineWidth = 1; x.beginPath(); x.arc(170, 160, 37, 0, Math.PI * 2); x.stroke();
      x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = "#d9bd7d"; x.font = `46px ${SERIF}`; x.fillText("旅", 170, 163);
      x.textBaseline = "alphabetic";
      x.fillStyle = "#d9bd7d";
      // 中文人文标题为主，清除英文工程杂质
      x.font = `20px ${SERIF}`; x.fillStyle = "rgba(217,189,125,.82)"; x.fillText(`行旅影像档案 · ${F.countryCount} 国 ${F.cityCount} 城`, 535, 125);
      x.fillStyle = "#d9bd7d"; x.font = `52px ${SERIF}`; x.fillText("个人旅行护照", 535, 200);
      x.font = `18px ${SERIF}`; x.fillStyle = "rgba(217,189,125,.85)"; x.fillText("持有人", 535, 268);
      const av = portraitSource(D.avatars[avIdx],true);
      if (av) {
        const im = await loadImage(av);
        x.save(); rr(x, 435, 296, 200, 232, 4); x.clip();
        const s = Math.max(200 / im.width, 232 / im.height);
        x.drawImage(im, 535 - im.width * s / 2, 412 - im.height * s / 2, im.width * s, im.height * s);
        x.restore();
        x.strokeStyle = "#b99b5e"; x.lineWidth = 2; x.strokeRect(430, 291, 210, 242);
      }
      x.font = `42px ${SERIF}`; x.fillStyle = "#f0d89e"; x.fillText($("#holderName").value || D.holder || "旅行者", 535, 610);
      x.font = `64px ${SERIF}`; x.fillText($("#persona").textContent, 535, 715);
      x.font = `19px ${SERIF}`; x.fillStyle = "#9d9884"; x.fillText("山海夜行者 · 独立旅行者", 535, 762);
      x.strokeStyle = "#766a4c"; x.lineWidth = 1; x.beginPath(); x.moveTo(205, 815); x.lineTo(865, 815); x.stroke();
      x.font = `46px ${SERIF}`; x.fillStyle = "#d9bd7d";
      x.fillText(`${F.countryCount} 国  ·  ${F.cityCount} 城  ·  ${F.latSpan}° 纬度`, 535, 895);
      x.font = `18px ${SERIF}`; x.fillStyle = "#958d79";
      const southInfo = F.south || { name: "旅途", lat: 0 };
      const southLatTxt = `${Math.abs(southInfo.lat || 0).toFixed(2)}°${(southInfo.lat || 0) >= 0 ? "N" : "S"}`;
      x.fillText(`${M.S.total} 张实拍记录 · 最南抵达${southInfo.name} ${southLatTxt}`, 535, 946);
      x.textAlign = "left"; x.font = `18px ${SERIF}`; x.fillText("山海有期 · 岁岁重逢", 130, 1135);
      x.textAlign = "center"; x.font = `42px ${SERIF}`; x.fillStyle = "#d9bd7d"; x.fillText("城市签证页", 1500, 135);
      x.font = `18px ${SERIF}`; x.fillStyle = "rgba(217,189,125,.8)"; x.fillText("旅行足迹 · 城市纪念章", 1500, 178);
      for (let i = 0; i < STAMPS.length; i++) {
        const im = await stampImg(STAMPS[i]);
        const cx = 1140 + (i % 4) * 212, cy = 519 + Math.floor(i / 4) * 296;     // 收紧两行印章的垂直间距，与网页版一致
        x.save(); x.translate(cx, cy); x.globalAlpha = 1;
        x.drawImage(im, -100, -110, 200, 220); x.restore();
      }
      x.textAlign = "right"; x.font = `16px ${MONO}`; x.fillStyle = "#8a8270";
      x.fillText(`档案号 ${F.countryCount}C-${F.cityCount}T / ${M.S.total}`, 1855, 1135);
      await save(c, `旅行护照_横版_${holder()}.png`, btn, old, "2× 横版高清护照图已生成");
    } catch (e) { console.error(e); M.toast("导出未完成，请重试"); }
    finally { btn.disabled = false; btn.textContent = old; }
  }

  /* 9:16 竖版朋友圈打卡海报 */
  async function exportPoster() {
    const btn = $("#posterBtn"), old = btn.textContent;
    btn.disabled = true; btn.textContent = "正在生成…";
    try {
      const c = document.createElement("canvas"); c.width = 1080; c.height = 1920;
      const x = c.getContext("2d"), F = D.footprint;
      if (D.posterData) {
        const bg = await loadImage(D.posterData);
        const s = Math.max(1080 / bg.width, 1920 / bg.height);
        x.drawImage(bg, (1080 - bg.width * s) / 2, (1920 - bg.height * s) / 2, bg.width * s, bg.height * s);
      } else { x.fillStyle = "#0b2033"; x.fillRect(0, 0, 1080, 1920); }
      const g = x.createLinearGradient(0, 0, 0, 1920);
      g.addColorStop(0, "rgba(4,8,12,.62)"); g.addColorStop(.32, "rgba(4,8,12,.16)"); g.addColorStop(.7, "rgba(4,8,12,.76)"); g.addColorStop(1, "rgba(4,8,12,.95)");
      x.fillStyle = g; x.fillRect(0, 0, 1080, 1920);
      x.textAlign = "center"; x.fillStyle = "#d9bd7d";
      x.font = `26px ${SERIF}`; x.fillStyle = "rgba(217,189,125,.88)"; x.fillText(`行旅影像档案 · ${F.countryCount} 国 ${F.cityCount} 城`, 540, 150);
      x.fillStyle = "#d9bd7d"; x.font = `96px ${SERIF}`; x.fillText("个人旅行护照", 540, 290);
      const av = portraitSource(D.avatars[avIdx],true);
      if (av) {
        const im = await loadImage(av);
        x.save(); x.beginPath(); x.arc(540, 560, 150, 0, Math.PI * 2); x.clip();
        const s = Math.max(300 / im.width, 300 / im.height);
        x.drawImage(im, 540 - im.width * s / 2, 560 - im.height * s / 2, im.width * s, im.height * s);
        x.restore();
        x.strokeStyle = "#c9ae6d"; x.lineWidth = 3; x.beginPath(); x.arc(540, 560, 150, 0, Math.PI * 2); x.stroke();
      }
      x.fillStyle = "#f0d89e"; x.font = `58px ${SERIF}`; x.fillText($("#holderName").value || "旅行者", 540, 810);
      // 动态称号（不再写死「旅行者」，避免与上方自定义姓名重复）
      x.font = `24px ${SERIF}`; x.fillStyle = "#b9c0c7"; x.fillText(`${$("#persona").textContent} · 独立旅行者`, 540, 858);
      // 4 项数据与背景海浪之间加一层柔和暗色渐层托底，提升对比度
      const band = x.createLinearGradient(0, 900, 0, 1180);
      band.addColorStop(0, "rgba(4,8,12,0)"); band.addColorStop(.34, "rgba(4,8,12,.62)"); band.addColorStop(.66, "rgba(4,8,12,.62)"); band.addColorStop(1, "rgba(4,8,12,0)");
      x.fillStyle = band; x.fillRect(0, 900, 1080, 280);
      const southLatStr = F.south ? `${Math.abs(F.south.lat).toFixed(2)}°${F.south.lat >= 0 ? "N" : "S"}` : "—";
      const stats = [[F.countryCount, "个国家", 64], [F.cityCount, "座城市", 64], [F.latSpan + "°", "纬度跨度", 64], [southLatStr, "最南抵达", 44]];
      stats.forEach((st, i) => {
        const cx = 180 + i * 240;
        x.font = `${st[2]}px ${SERIF}`; x.fillStyle = "#d9bd7d"; x.fillText(String(st[0]), cx, 1010);
        x.font = `22px ${SERIF}`; x.fillStyle = "#9aa3ab"; x.fillText(st[1], cx, 1052);
      });
      const pickIdx = STAMPS.length >= 4 ? [0, Math.floor(STAMPS.length / 3), Math.floor(STAMPS.length * 2 / 3), STAMPS.length - 1] : STAMPS.map((_, idx) => idx);
      for (let i = 0; i < pickIdx.length; i++) {
        const stObj = STAMPS[pickIdx[i]];
        if (!stObj) continue;
        const im = await stampImg(stObj);
        const startX = 540 - ((pickIdx.length - 1) * 220) / 2;
        x.save(); x.translate(startX + i * 220, 1290); x.globalAlpha = 1;
        x.drawImage(im, -98, -108, 196, 216); x.restore();
      }
      x.font = `34px ${SERIF}`; x.fillStyle = "#e6dcc6";
      x.fillText(`${F.countryCount} 国 · ${F.cityCount} 城 · ${M.S.total} 张照片记录`, 540, 1560);
      x.font = `24px ${SERIF}`; x.fillStyle = "#9aa3ab";
      x.fillText("山海有期 · 岁岁重逢", 540, 1622);
      x.font = `20px ${MONO}`; x.fillStyle = "#7f878e";
      x.fillText(`${F.countryCount} 国 · ${F.cityCount} 城 · ${F.latSpan}° 纬度`, 540, 1664);
      await save(c, `旅行护照_竖版打卡_${holder()}.png`, btn, old, "9:16 竖版打卡海报已生成");
    } catch (e) { console.error(e); M.toast("导出未完成，请重试"); }
    finally { btn.disabled = false; btn.textContent = old; }
  }

  M.hooks[4] = {
    enter() { init(); if (!M.state.touring && !opened) resetBook(); },   // 已翻开就不再合上（巡演结束后盖章定格保留）
    leave() { if (stamping) { stamping.kill(); stamping = null; } }
  };
  M.initPassport = init;
})();

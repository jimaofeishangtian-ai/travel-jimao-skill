/* 第四幕：旅行器材胶片（每台主力设备代表作 + 参数）+ 跨设备/重游画质滑动对比器 */
"use strict";
(function () {
  const M = window.MUSEUM, D = M.D, $ = M.$, $$ = M.$$;
  let inited = false, pos = 50, drag = false, trackDevs = [], cmpGroups = [], cmpIdx = 0;

  function init() {
    if (inited) return; inited = true;
    buildTrack(); buildCompareGroups(); buildCompare(0); bind();
    M.film = { setPos, demo, track: () => $("#filmTrack"), scrollToLast, setCompare: buildCompare };
  }

  function buildTrack() {
    const devs = [...D.stats.devices].sort((a, b) => a.first - b.first || b.count - a.count);
    trackDevs = devs;
    const max = Math.max(...devs.map(d => d.count));
    $("#filmTrack").innerHTML = devs.map((d, di) => {
      const reps = (d.reps && d.reps.length ? d.reps : (d.repSrc || []).map(s => ({ thumb: s, photo: s }))).slice(0, 3);
      const shots = reps.map((r, i) => `<img src="${r.thumb || r.photo}" data-dev="${di}" data-rep="${i}" alt="${M.esc(d.name)} 代表作" loading="lazy" title="点击查看大图">`).join("");
      const years = d.first === d.last ? `${d.first}` : `${d.first}—${d.last}`;
      const span = Number.isFinite(d.last - d.first) ? d.last - d.first + 1 : "—";
      return `<article class="device">
        <span class="yr">${years}</span>
        <h3>${M.esc(d.name)}</h3>
        <span class="raw">${d.count} 张原图 · 服役 ${span} 年</span>
        <div class="shots">${shots}</div>
        <div class="specs">
          <div><b>${d.count}</b><span>张原图</span></div>
          <div><b>${d.mpMedian ? Number(d.mpMedian).toFixed(1) : "—"}</b><span>像素中位 MP</span></div>
          <div><b>${span}</b><span>服役年数</span></div>
        </div>
        <div class="bar"><i style="width:${Math.max(4, Math.round(d.count / max * 100))}%"></i></div>
      </article>`;
    }).join("");
  }
  /* 巡演用：胶片轨道平滑滚到最后一年的主力机（不再停在半路） */
  function scrollToLast(dur = 1.6) {
    const tr = $("#filmTrack"), last = tr && tr.lastElementChild;
    if (!last) return null;
    const o = { x: tr.scrollLeft };
    const max = Math.max(0, tr.scrollWidth - tr.clientWidth);
    const want = last.offsetLeft + last.offsetWidth - tr.clientWidth + 24;   // 最后一年主力机完整入画，右侧留 24px
    return gsap.to(o, { x: Math.max(0, Math.min(max, want)), duration: dur, ease: "power2.inOut", onUpdate: () => { tr.scrollLeft = o.x; } });
  }

  function findPhoto(id) {
    if (M.photoById && M.photoById[id]) return M.photoById[id];
    for (const c of (M.cities || [])) {
      const hit = (c.items || []).find(it => it && it.id === id);
      if (hit) return { ...hit, place: hit.place || c.name };
    }
    return null;
  }
  function buildCompareGroups() {
    const groups = [];
    if (D.compare && Array.isArray(D.compare.groups) && D.compare.groups.length) {
      D.compare.groups.forEach(g => {
        if (g && g.before && g.after) groups.push(g);
      });
    } else if (D.compare && D.compare.before && D.compare.after) {
      groups.push({ label: "跨时空对比", before: D.compare.before, after: D.compare.after, desc: "跨设备与光影对比" });
    }
    cmpGroups = groups;
    const cmpBox = $("#compare");
    if (!groups.length) {
      if (cmpBox) cmpBox.style.display = "none";
      return;
    }
    const tabs = $("#cmpTabs");
    if (tabs) {
      tabs.innerHTML = groups.map((g, i) => `<button class="cmp-tab${i === 0 ? " active" : ""}" data-ci="${i}">${M.esc(g.label)}</button>`).join("");
      tabs.addEventListener("click", e => {
        const b = e.target.closest(".cmp-tab");
        if (!b) return;
        M.sound("click");
        buildCompare(+b.dataset.ci);
      });
    }
  }
  function buildCompare(idx = 0) {
    const g = cmpGroups[idx] || (D.compare && D.compare.before && D.compare.after ? { before: D.compare.before, after: D.compare.after, desc: "画质对比" } : null);
    if (!g || !g.before || !g.after) return;
    cmpIdx = idx;
    const b = g.before, a = g.after;
    $("#cmpBefore").src = b.photo; $("#cmpBefore").alt = `${b.year} 年 ${b.device || ""} 实拍`;
    $("#cmpAfter").src = a.photo; $("#cmpAfter").alt = `${a.year} 年 ${a.device || ""} 实拍`;
    $("#cmpTagL").textContent = `${b.year} · ${b.device || b.label || ""}`;
    $("#cmpTagR").textContent = `${a.year} · ${a.device || a.label || ""}`;
    const meta = r => {
      const ref = (r && r.id && findPhoto(r.id)) || r || {};
      const ex = [ref.focal || r.focal, ref.fnum || r.fnum, ref.shutter || r.shutter, ref.iso || r.iso].filter(Boolean).join(" · ");
      return [r.date, ex || (r.mp ? r.mp + " MP" : "")].filter(Boolean).join(" · ");
    };
    $("#cmpMetaL").textContent = meta(b);
    $("#cmpMetaR").textContent = meta(a);
    const head = $("#cmpHead"), sub = $("#cmpSub");
    if (head) head.textContent = `${b.device || b.year} vs ${a.device || a.year} · 画质对比`;
    if (sub) sub.textContent = `${g.desc} · 左 ${b.year} ${b.device || ""} ／ 右 ${a.year} ${a.place ? a.place + " " : ""}${a.device || ""}`.replace(/\s+/g, " ");
    $$("#cmpTabs .cmp-tab").forEach((el, i) => el.classList.toggle("active", i === idx));
    setPos(50);
  }
  function setPos(p) {
    pos = Math.max(0, Math.min(100, p));
    $("#cmpStage").style.setProperty("--pos", pos.toFixed(2) + "%");
    $("#cmpHandle").setAttribute("aria-valuenow", Math.round(pos));
  }
  function demo(dur = 3.4) {
    const o = { p: pos }, up = () => setPos(o.p);
    return gsap.timeline()
      .to(o, { p: 12, duration: dur * .3, ease: "power2.inOut", onUpdate: up })
      .to(o, { p: 88, duration: dur * .42, ease: "power2.inOut", onUpdate: up })
      .to(o, { p: 50, duration: dur * .28, ease: "power2.inOut", onUpdate: up });
  }

  function bind() {
    const stage = $("#cmpStage");
    const fromEvent = e => { const r = stage.getBoundingClientRect(); setPos((e.clientX - r.left) / r.width * 100); };
    stage.addEventListener("pointerdown", e => { if (M.state.touring) return; drag = true; stage.setPointerCapture(e.pointerId); fromEvent(e); });
    stage.addEventListener("pointermove", e => { if (drag) fromEvent(e); });
    const end = () => { drag = false; };
    stage.addEventListener("pointerup", end); stage.addEventListener("pointercancel", end);
    $("#cmpHandle").addEventListener("keydown", e => {
      if (e.key === "ArrowLeft") { setPos(pos - 2); e.preventDefault(); }
      else if (e.key === "ArrowRight") { setPos(pos + 2); e.preventDefault(); }
      else if (e.key === "Home") { setPos(0); e.preventDefault(); }
      else if (e.key === "End") { setPos(100); e.preventDefault(); }
    });
    const tr = $("#filmTrack");
    let down = false, x0 = 0, s0 = 0, moved = false;
    tr.addEventListener("pointerdown", e => { down = true; moved = false; x0 = e.clientX; s0 = tr.scrollLeft; tr.classList.add("drag"); tr.setPointerCapture(e.pointerId); });
    tr.addEventListener("pointermove", e => { if (!down) return; const dx = e.clientX - x0; if (Math.abs(dx) > 5) moved = true; tr.scrollLeft = s0 - dx; });
    const up = () => { down = false; tr.classList.remove("drag"); };
    tr.addEventListener("pointerup", up); tr.addEventListener("pointercancel", up);
    // 代表作可点击打开全屏灯箱（拖拽滚动时不误触）
    tr.addEventListener("click", e => {
      if (moved) return;
      const t = document.elementFromPoint(e.clientX, e.clientY), im = t && t.closest ? t.closest("img[data-rep]") : null;
      if (!im) return;
      const d = trackDevs[+im.dataset.dev], reps = d && d.reps;
      if (!reps || !reps.length) return;
      M.sound("click");
      M.openLightbox(+im.dataset.rep, reps.map(r => ({ ...r, type: "photo", src: r.photo })));
    });
    $("#filmPrev").addEventListener("click", () => { M.sound("click"); tr.scrollBy({ left: -320, behavior: "smooth" }); });
    $("#filmNext").addEventListener("click", () => { M.sound("click"); tr.scrollBy({ left: 320, behavior: "smooth" }); });
  }

  M.hooks[3] = { enter() { init(); }, leave() { drag = false; } };
  M.initFilm = init;
})();


/* 第三幕：旅行之最 · 人生高光榜 + 六大通用主题馆藏（取代原色彩光谱墙） */
"use strict";
(function () {
  const M = window.MUSEUM, D = M.D, $ = M.$, $$ = M.$$;
  let inited = false, filter = "all", sortMode = "hall", yearLock = null;
  let cards = [], vids = [], displayItems = [], awards = [], awardEls = [];

  /* ---------- 智能计算 8 项个人「旅行之最」（100% 真实数据，跨任意用户相册通用） ---------- */
  function buildAwardsData() {
    const S = M.S || {}, F = D.footprint || {};
    const rec = M.computeTravelRecords ? M.computeTravelRecords() : { totalKm: 0, farthestKm: 0, farthestPair: ["—", "—"], cityCount: M.cities.length };
    const used = new Set();

    const pickUnused = (list, fallback) => {
      for (const it of (list || [])) {
        if (it && !used.has(it.id)) { used.add(it.id); return it; }
      }
      if (fallback && !used.has(fallback.id)) { used.add(fallback.id); return fallback; }
      return (list && list[0]) || fallback || M.photos[0] || M.wallItems[0] || null;
    };
    const byScoreDesc = (a, b) => ((b.curationScore || 0) - (a.curationScore || 0)) || ((b.mp || 0) - (a.mp || 0));
    const photosSorted = [...M.photos].sort(byScoreDesc);
    const cityTopPhoto = c => {
      if (!c || !c.items || !c.items.length) return null;
      const stills = c.items.filter(x => x.type !== "video");
      return pickUnused(stills.length ? stills : c.items, c.items[0]);
    };

    const citiesByLat = [...M.cities].filter(c => typeof c.lat === "number").sort((a, b) => a.lat - b.lat);
    const southCity = citiesByLat[0] || M.cities[0];
    const northCity = citiesByLat[citiesByLat.length - 1] || M.cities[0];
    const topCity = [...M.cities].sort((a, b) => (b.items || []).length - (a.items || []).length)[0] || M.cities[0];

    const list = [];

    // 01 最南抵达
    if (southCity) {
      const it = cityTopPhoto(southCity);
      const latTxt = `${Math.abs(southCity.lat).toFixed(2)}°${southCity.lat >= 0 ? "N" : "S"}`;
      list.push({
        key: "south", icon: "🧭", badge: "最南抵达",
        stat: latTxt, title: southCity.name,
        sub: `跨越 ${F.latSpan || Math.round(Math.abs((northCity?.lat || 0) - southCity.lat))}° 纬度，抵达最接近赤道的这一站`,
        meta: [southCity.years, it && it.label].filter(Boolean).join(" · "),
        accent: "#72d8f0", item: it
      });
    }

    // 02 最北足迹
    if (northCity && northCity.id !== southCity?.id) {
      const it = cityTopPhoto(northCity);
      const latTxt = `${Math.abs(northCity.lat).toFixed(2)}°${northCity.lat >= 0 ? "N" : "S"}`;
      list.push({
        key: "north", icon: "📍", badge: "最北坐标",
        stat: latTxt, title: northCity.name,
        sub: rec.farthestKm ? `与最南站相隔约 ${rec.farthestKm.toLocaleString("en-US")} km · 山海两端遥望` : "旅途版图向北延伸的最远一角",
        meta: [northCity.years, it && it.label].filter(Boolean).join(" · "),
        accent: "#e8c474", item: it
      });
    }

    // 03 心头好城市（留影最多）
    if (topCity) {
      const it = cityTopPhoto(topCity);
      list.push({
        key: "top_city", icon: "❤️", badge: "偏爱之城",
        stat: `${(topCity.items || []).length} 帧`, title: topCity.name,
        sub: "镜头最偏爱的一座城 · 每一帧风景都不舍得删",
        meta: [topCity.years, it && it.label].filter(Boolean).join(" · "),
        accent: "#f09478", item: it
      });
    }

    // 04 累计行旅航程
    {
      const sceneryShots = photosSorted.filter(p => M.hallKeyOf(p) === "scenery");
      const it = pickUnused(sceneryShots, photosSorted[0]);
      const kmTxt = rec.totalKm ? `${rec.totalKm.toLocaleString("en-US")} km` : `${F.cityCount || M.cities.length} 城`;
      list.push({
        key: "distance", icon: "✈️", badge: "累计航程",
        stat: kmTxt, title: `${F.countryCount || 1} 国 ${F.cityCount || M.cities.length} 城`,
        sub: rec.farthestKm ? `最远单跨：${rec.farthestPair[0]} ↔ ${rec.farthestPair[1]}（${rec.farthestKm.toLocaleString("en-US")} km）` : "把零散的出发，连成一张属于自己的世界地图",
        meta: [it && it.place, it && it.date].filter(Boolean).join(" · "),
        accent: "#6cd3c2", item: it
      });
    }

    // 05 午夜灯火 / 夜行时刻
    {
      const nightShots = photosSorted.filter(p => p.band === "night");
      const nightCount = (S.night && S.night.union) || nightShots.length;
      const it = pickUnused(nightShots, photosSorted[1]);
      if (nightCount > 0 && it) {
        list.push({
          key: "night", icon: "🌙", badge: "夜行灯火",
          stat: `${nightCount} 张`, title: "不眠之夜",
          sub: "当城市亮起华灯，你的快门依然为烟火气滚烫",
          meta: [it.place, it.label, it.date].filter(Boolean).join(" · "),
          accent: "#88b4f2", item: it
        });
      }
    }

    // 06 舌尖烟火 / 旅途美食
    {
      const foodShots = photosSorted.filter(p => M.hallKeyOf(p) === "food");
      const foodCount = (S.food && S.food.total) || foodShots.length;
      const hotpot = S.food && S.food.hotpot;
      const it = pickUnused(foodShots, photosSorted[2]);
      if (foodCount > 0 && it) {
        list.push({
          key: "food", icon: "🍜", badge: "舌尖烟火",
          stat: `${foodCount} 道`, title: "地道风味",
          sub: hotpot ? `其中火锅烧烤独占 ${hotpot} 顿 · 用味蕾记住每一座城` : "每一座抵达的城市，都藏在一口热气腾腾里",
          meta: [it.place, it.label, it.date].filter(Boolean).join(" · "),
          accent: "#f4a168", item: it
        });
      }
    }

    // 07 功勋镜头（拍片最多的设备）
    {
      const devs = (S.devices || []).slice().sort((a, b) => (b.count || 0) - (a.count || 0));
      const heroDev = devs[0];
      if (heroDev) {
        const devPhotos = photosSorted.filter(p => p.device === heroDev.name);
        const repMatch = (heroDev.repIds || []).map(id => M.photoById[id]).filter(Boolean);
        const it = pickUnused([...devPhotos, ...repMatch], photosSorted[3]);
        list.push({
          key: "hero_device", icon: "📷", badge: "功勋镜头",
          stat: `${heroDev.count} 张`, title: heroDev.name,
          sub: `${S.deviceCount || devs.length} 台记录设备中，陪你定格最多瞬间的一台`,
          meta: [`${heroDev.first}—${heroDev.last}`, it && it.label].filter(Boolean).join(" · "),
          accent: "#d6b4f0", item: it
        });
      }
    }

    // 08 灵动高光（动态视频 / 若无视频则展示最高分镇馆大片）
    {
      const wallVids = M.videos.filter(v => v.wall);
      const vidPool = wallVids.length ? wallVids : M.videos;
      const heroVid = vidPool.find(v => v.hall === "wildlife") || vidPool[0];
      if (heroVid) {
        used.add(heroVid.id);
        list.push({
          key: "motion", icon: "🎬", badge: "灵动高光",
          stat: `${vidPool.length} 段`, title: heroVid.label || "动态影像",
          sub: `${heroVid.place || "旅途实拍"} · 把会动的风、海浪与烟火留在画面里`,
          meta: [heroVid.year ? `${heroVid.year} 年` : "", heroVid.place, "动态循环"].filter(Boolean).join(" · "),
          accent: "#7ee0c6", item: heroVid, isVideo: true
        });
      } else {
        const crown = pickUnused(photosSorted, M.photos[0]);
        if (crown) {
          list.push({
            key: "crown", icon: "🏆", badge: "镇馆之作",
            stat: `S 级`, title: crown.label || "年度高光",
            sub: "综合画质、光影与构图得分最高的代表作",
            meta: [crown.place, crown.date].filter(Boolean).join(" · "),
            accent: "#f2ca72", item: crown
          });
        }
      }
    }

    return list.slice(0, 8).map((a, idx) => ({ ...a, num: String(idx + 1).padStart(2, "0") }));
  }

  function renderHighlights() {
    awards = buildAwardsData();
    const grid = $("#highlightsGrid");
    if (!grid) return;
    const sc = $("#specCount");
    if (sc) sc.textContent = `真实 EXIF 实算 · ${awards.length} 项行旅之最 · ${M.photos.length} 帧馆藏精选`;

    grid.innerHTML = awards.map((aw, i) => {
      const it = aw.item;
      const bg = aw.isVideo && it
        ? `<video class="hl-bg" src="${it.src}" poster="${it.poster || ""}" muted loop playsinline preload="metadata"></video>`
        : `<img class="hl-bg" src="${(it && (it.photo || it.thumb || it.src)) || ""}" alt="${M.esc(aw.title)}" loading="lazy">`;
      return `<article class="hl-card" data-idx="${i}" style="--ac:${aw.accent}" tabindex="0">
        ${bg}
        <div class="hl-scrim"></div>
        <div class="hl-top">
          <span class="hl-badge"><i>${aw.num}</i>${aw.icon} ${M.esc(aw.badge)}</span>
          <button type="button" class="hl-ticket" data-ticket="${i}" title="生成这张高光瞬间的 3:4 复古旅行票根">🎟️ 票根</button>
        </div>
        <div class="hl-body">
          <div class="hl-stat">${M.esc(aw.stat)}</div>
          <h4>${M.esc(aw.title)}</h4>
          <p class="hl-sub">${M.esc(aw.sub)}</p>
          <span class="hl-meta">${M.esc(aw.meta)}</span>
        </div>
      </article>`;
    }).join("");
    awardEls = $$("#highlightsGrid .hl-card");
  }

  function spotlight(idx) {
    if (!awardEls.length) return null;
    const safeIdx = ((idx % awardEls.length) + awardEls.length) % awardEls.length;
    const scroll = $("#hlScroll");
    if (scroll) scroll.scrollTop = 0;
    const grid = $("#highlightsGrid");
    if (grid) grid.classList.add("spotlighting");
    awardEls.forEach((el, i) => el.classList.toggle("spot-on", i === safeIdx));
    const aw = awards[safeIdx];
    if (aw && aw.item && aw.item.hex) M.ambilight.set(aw.item.hex, .75);
    return aw || null;
  }

  function clearSpotlight() {
    const grid = $("#highlightsGrid");
    if (grid) grid.classList.remove("spotlighting");
    awardEls.forEach(el => el.classList.remove("spot-on"));
  }

  /* ---------- 下方六大通用主题馆藏图库（干净无闪烁） ---------- */
  function syncEmptyHallChips() {
    const cnt = {};
    let vCnt = 0;
    M.wallItems.forEach(it => {
      const k = M.hallKeyOf(it);
      cnt[k] = (cnt[k] || 0) + 1;
      if (it.type === "video") vCnt++;
    });
    $$("#wallFilters .chip[data-filter]").forEach(btn => {
      const fk = btn.dataset.filter;
      if (fk === "all") return;
      const n = fk === "video" ? vCnt : (cnt[fk] || 0);
      btn.style.display = n > 0 ? "" : "none";
    });
  }

  function buildWall() {
    const hRank = it => { const i = M.HALL_ORDER.indexOf(M.hallKeyOf(it)); return i < 0 ? 9 : i; };
    displayItems = sortMode === "year"
      ? [...M.wallItems].sort((a, b) => (b.year || 0) - (a.year || 0) || String(b.date || "").localeCompare(String(a.date || "")))
      : [...M.wallItems].sort((a, b) => hRank(a) - hRank(b) || (b.curationScore || 0) - (a.curationScore || 0));

    $("#wall").innerHTML = displayItems.map((it, i) => {
      const isV = it.type === "video";
      const hm = M.hallMeta(it);
      const media = isV
        ? `<video src="${it.src}" poster="${it.poster || ""}" muted loop playsinline preload="metadata"></video><span class="play"></span>`
        : `<img src="${it.thumb}" alt="${M.esc(it.label || "")}" loading="lazy">`;
      const where = [hm.cn, it.place || "", it.year || ""].filter(Boolean).join(" · ");
      const pip = `<span class="hall-pip" style="--hc:${hm.accent}">${hm.icon}</span>`;
      return `<figure class="card${it.orientation === "portrait" ? " portrait" : ""}" data-i="${i}" data-year="${it.year || ""}" data-hall="${hm.key}" data-tier="${it.tier || "A"}" data-video="${isV ? "1" : "0"}" data-band="${it.band}" tabindex="0">${media}${pip}<figcaption class="hov"><b>${M.esc(it.label || "")}</b><span>${M.esc(where)}</span></figcaption></figure>`;
    }).join("");
    cards = $$("#wall .card");
    vids = $$("#actSpectrum video");
    if (M.state.act === 2) vids.forEach(v => { v.play().catch(() => {}); });
  }

  function buildYearRail() {
    const rail = $("#yearRail");
    if (!rail) return;
    const counts = {};
    M.wallItems.forEach(it => { const y = it.year || 0; if (y) counts[y] = (counts[y] || 0) + 1; });
    const years = Object.keys(counts).map(Number).sort((a, b) => b - a);
    rail.innerHTML = years.map(y => `<button class="yr-tick" data-year="${y}" data-count="${counts[y]}" title="${y} 年 · ${counts[y]} 帧">${y}</button>`).join("");
  }

  function setSort(mode) {
    sortMode = mode === "year" ? "year" : "hall";
    const btn = $("#wallSortBtn");
    if (btn) {
      btn.dataset.sort = sortMode;
      btn.classList.toggle("active", sortMode === "year");
      btn.textContent = sortMode === "year" ? "按年份排序中" : "按年份排序";
    }
    buildWall();
    applyFilter();
  }

  function jumpYear(y) {
    yearLock = yearLock === y ? null : y;
    if (yearLock && sortMode !== "year") setSort("year");
    else applyFilter();
    $$("#yearRail .yr-tick").forEach(b => b.classList.toggle("on", +b.dataset.year === yearLock));
  }

  function applyFilter() {
    let n = 0;
    cards.forEach(c => {
      const matchF = filter === "all"
        || (filter === "video" && c.dataset.video === "1")
        || c.dataset.hall === filter;
      const show = matchF && (!yearLock || +c.dataset.year === yearLock);
      c.classList.toggle("hide", !show);
      if (show) n++;
    });
    const fc = $("#filterCount");
    if (fc) fc.textContent = `${String(n).padStart(3, "0")} / ${cards.length} 帧${yearLock ? ` · ${yearLock}年` : ""}`;
    $$("#wallFilters .chip[data-filter]").forEach(b => b.classList.toggle("active", b.dataset.filter === filter));
    $$("#yearRail .yr-tick").forEach(b => b.classList.toggle("on", +b.dataset.year === yearLock));
    const empty = $("#wallEmpty");
    if (empty) empty.classList.toggle("show", n === 0);
  }

  function setFilter(f) { filter = f || "all"; applyFilter(); }
  function resetAll() { filter = "all"; yearLock = null; clearSpotlight(); applyFilter(); }

  function init() {
    if (inited) return; inited = true;
    renderHighlights();
    buildWall();
    syncEmptyHallChips();
    buildYearRail();
    applyFilter();
    bind();
    M.wall = {
      awards: () => awards,
      spotlight,
      clearSpotlight,
      setFilter,
      setSort,
      setBand: () => {},
      sweep: () => {},
      clear: clearSpotlight,
      cards: () => cards
    };
  }

  function bind() {
    const grid = $("#highlightsGrid");
    if (grid) {
      grid.addEventListener("click", e => {
        const tk = e.target.closest(".hl-ticket[data-ticket]");
        if (tk) {
          e.stopPropagation();
          const aw = awards[+tk.dataset.ticket];
          if (aw && aw.item && M.openTicket) { M.sound("click"); M.openTicket(aw.item); }
          return;
        }
        const card = e.target.closest(".hl-card[data-idx]");
        if (!card) return;
        const idx = +card.dataset.idx;
        const items = awards.map(a => a.item).filter(Boolean);
        const target = awards[idx] && awards[idx].item;
        const pos = target ? items.indexOf(target) : 0;
        if (items.length) M.openLightbox(Math.max(0, pos), items);
      });
      grid.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") {
          const card = e.target.closest(".hl-card[data-idx]");
          if (card) { e.preventDefault(); card.click(); }
        }
      });
    }

    const jump = $("#hlJumpWall"), sc = $("#hlScroll"), arch = $("#hlArchive");
    if (jump && sc && arch) {
      jump.addEventListener("click", () => {
        M.sound("click");
        const down = sc.scrollTop < 120;
        sc.scrollTo({ top: down ? arch.offsetTop - 12 : 0, behavior: "smooth" });
      });
      sc.addEventListener("scroll", () => {
        jump.textContent = sc.scrollTop > 180 ? "回到旅行之最 ↑" : "浏览全部主题馆藏 ↓";
      }, { passive: true });
    }

    const wr = $("#wallReset"); if (wr) wr.addEventListener("click", () => { resetAll(); M.sound("click"); });
    const wf = $("#wallFilters");
    if (wf) wf.addEventListener("click", e => {
      const sb = e.target.closest("#wallSortBtn");
      if (sb) { M.sound("click"); setSort(sortMode === "hall" ? "year" : "hall"); return; }
      const b = e.target.closest(".chip[data-filter]");
      if (b) { M.sound("click"); setFilter(b.dataset.filter); }
    });

    const rail = $("#yearRail"), bubble = $("#yearBubble");
    if (rail) {
      const showBubble = e => {
        const t = e.target.closest(".yr-tick");
        if (!t || !bubble) return;
        const rr = rail.getBoundingClientRect();
        bubble.textContent = `${t.dataset.year} 年 · ${t.dataset.count} 帧`;
        bubble.style.top = (e.clientY - rr.top + 12) + "px";
        bubble.classList.add("show");
      };
      rail.addEventListener("click", e => { const t = e.target.closest(".yr-tick"); if (t) { M.sound("click"); jumpYear(+t.dataset.year); } });
      rail.addEventListener("pointermove", showBubble);
      rail.addEventListener("pointerleave", () => { if (bubble) bubble.classList.remove("show"); });
    }

    $("#wall").addEventListener("click", e => {
      const c = e.target.closest(".card"); if (!c) return;
      const vis = cards.filter(x => !x.classList.contains("hide"));
      M.openLightbox(vis.indexOf(c), vis.map(x => displayItems[+x.dataset.i]));
    });
    $("#wall").addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") {
        const c = e.target.closest(".card");
        if (c) { e.preventDefault(); c.click(); }
      }
    });
  }

  M.hooks[2] = {
    enter() {
      init();
      vids = $$("#actSpectrum video");
      vids.forEach(v => { v.play().catch(() => {}); });
      M.ambilight.off();
    },
    leave() {
      clearSpotlight();
      vids.forEach(v => v.pause());
    }
  };
  M.initWall = init;
})();

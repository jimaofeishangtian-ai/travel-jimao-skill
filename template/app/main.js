/* 启动：绑定总控、预热各幕、键盘导航 */
"use strict";
(function () {
  const M = window.MUSEUM, $ = M.$, $$ = M.$$;

  function boot() {
    M.boot();
    
    M.setAct(1, true);

    // 预热其余各幕（纹理与网格提前就绪，巡演与切换不卡顿）
    const warm = () => { try { M.initGlobe(); M.initWall(); M.initFilm(); M.initPassport(); } catch (e) { console.warn(e); } };
    if (window.requestIdleCallback) requestIdleCallback(warm, { timeout: 2500 });
    else setTimeout(warm, 1500);

    document.addEventListener("keydown", e => {
      if (M.state.touring || M.lb.open) return;
      if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
      const n = ["2", "1", "", "", "3"].indexOf(e.key);
      if ([0,1,4].includes(n)) { M.sound("click"); M.setAct(n); }
    });

    // 滚轮在幕与幕之间切换（仅当当前幕内容已滚到尽头）
    let wheelAcc = 0, wheelT = 0;
    window.addEventListener("wheel", e => {
      if (M.state.touring || M.lb.open || M.state.act === 1 || M.state.act === 0) return;
      const wall = $("#wall"), inside = e.target.closest && e.target.closest("#wall, #filmTrack, .drawer, .stamps, .passport-book");
      if (inside) {
        const el = e.target.closest("#wall, #filmTrack, .drawer, .stamps, .passport-book");
        if(el.classList.contains("passport-book")&&el.scrollHeight>el.clientHeight)return;
        const atTop = el.scrollTop <= 1, atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
        if ((e.deltaY < 0 && !atTop) || (e.deltaY > 0 && !atBottom)) return;
      }
      const now = performance.now();
      if (now - wheelT > 700) wheelAcc = 0;
      wheelT = now; wheelAcc += e.deltaY;
      if (Math.abs(wheelAcc) > 260) {
        const d = wheelAcc > 0 ? 1 : -1; wheelAcc = 0;
        const order=[1,0,4], next = order[order.indexOf(M.state.act)+d];
        if (next >= 0 && next < M.ACTS.length) { M.sound("click"); M.setAct(next); }
      }
    }, { passive: true });

    // 首屏动画
    gsap.fromTo(".globe-copy", { opacity: 0, x: -26 }, { opacity: 1, x: 0, duration: 1.1, delay: .15, ease: "power3.out" });
    gsap.fromTo("#topbar", { opacity: 0, y: -14 }, { opacity: 1, y: 0, duration: .8, ease: "power3.out" });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

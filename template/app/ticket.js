/* 3:4 复古旅行票根生成器（1170×1560 确定性绘制 + 懒加载离线 base64 图源，file:// 零跨域报错） */
"use strict";
(function () {
  const M = window.MUSEUM, $ = M.$;
  const W = 1170, H = 1560;
  const SERIF = "Songti SC,Noto Serif CJK SC,SimSun,serif";
  const MONO = "Cascadia Mono,SFMono-Regular,Consolas,monospace";
  const SANS = "Microsoft YaHei,PingFang SC,sans-serif";
  let currentItem=null;
  const loadBundle=()=>Promise.resolve(window.TICKET_IMAGES || null);
  const loadImage = src => new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error("image load failed"));
    i.src = src;
  });

  function hexToHsl(hex) {
    const h = String(hex || "#5d7380").replace("#", "");
    const n = parseInt(h.length === 3 ? h.split("").map(c => c + c).join("") : h, 16);
    let r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let H = 0, S = 0, L = (max + min) / 2;
    if (d) {
      S = L > .5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) H = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) H = ((b - r) / d + 2) / 6;
      else H = ((r - g) / d + 4) / 6;
    }
    return { h: H * 360, s: S, l: L };
  }
  const hslStr = (h, s, l) => `hsl(${Math.round(h)}, ${Math.round(Math.max(0, Math.min(1, s)) * 100)}%, ${Math.round(Math.max(0, Math.min(1, l)) * 100)}%)`;

  /* 确定性 8 位序列码 & 编号 */
  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || "trip");
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  function makeCode(seed) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let h = seed || 1, out = "";
    for (let i = 0; i < 8; i++) { h = (Math.imul(h, 1664525) + 1013904223) >>> 0; out += chars[h % chars.length]; }
    return out;
  }

  /* 细微哑光纸纹噪声 */
  function drawPaperGrain(ctx, seed) {
    const off = document.createElement("canvas");
    off.width = 256; off.height = 256;
    const ox = off.getContext("2d");
    const img = ox.createImageData(256, 256);
    let s = (seed || 7) >>> 0;
    for (let i = 0; i < img.data.length; i += 4) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      const v = (s >>> 24) & 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 11;
    }
    ox.putImageData(img, 0, 0);
    const pat = ctx.createPattern(off, "repeat");
    ctx.save(); ctx.fillStyle = pat; ctx.fillRect(0, 0, W, H); ctx.restore();
  }

  /* 构建带上下齿口 + 分隔线左右半圆缺口的竖版票根轮廓路径 */
  function traceTicketPath(ctx, tx, ty, tw, th, splitY) {
    const rCorner = 12;
    const notchR = 19;
    const toothR = 7, toothGap = 32;
    ctx.beginPath();
    // 顶部 left -> right，带重复齿口与居中大缺口
    ctx.moveTo(tx + rCorner, ty);
    const topCenter = tx + tw / 2;
    for (let x = tx + 34; x < tx + tw - 34; x += toothGap) {
      if (Math.abs(x - topCenter) < 38) continue;
      ctx.lineTo(x - toothR, ty);
      ctx.arc(x, ty, toothR, Math.PI, 0, true);
    }
    ctx.lineTo(topCenter - 22, ty);
    ctx.arc(topCenter, ty, 22, Math.PI, 0, true);
    ctx.lineTo(tx + tw - rCorner, ty);
    ctx.quadraticCurveTo(tx + tw, ty, tx + tw, ty + rCorner);
    // 右侧：到撕票线处挖半圆缺口
    ctx.lineTo(tx + tw, splitY - notchR);
    ctx.arc(tx + tw, splitY, notchR, -Math.PI / 2, Math.PI / 2, true);
    ctx.lineTo(tx + tw, ty + th - rCorner);
    ctx.quadraticCurveTo(tx + tw, ty + th, tx + tw - rCorner, ty + th);
    // 底部 right -> left，带居中大缺口与重复齿口
    ctx.lineTo(topCenter + 22, ty + th);
    ctx.arc(topCenter, ty + th, 22, 0, Math.PI, true);
    for (let x = tx + tw - 34; x > tx + 34; x -= toothGap) {
      if (Math.abs(x - topCenter) < 38) continue;
      ctx.lineTo(x + toothR, ty + th);
      ctx.arc(x, ty + th, toothR, 0, Math.PI, true);
    }
    ctx.lineTo(tx + rCorner, ty + th);
    ctx.quadraticCurveTo(tx, ty + th, tx, ty + th - rCorner);
    // 左侧：撕票线处挖半圆缺口
    ctx.lineTo(tx, splitY + notchR);
    ctx.arc(tx, splitY, notchR, Math.PI / 2, -Math.PI / 2, true);
    ctx.lineTo(tx, ty + rCorner);
    ctx.quadraticCurveTo(tx, ty, tx + rCorner, ty);
    ctx.closePath();
  }

  /* 完整等高装饰条形码（所有竖条固定 46px 高，顶底齐平） */
  function drawBarcode(ctx, bx, by, bw, bh, seed, color) {
    ctx.fillStyle = color;
    let s = (seed ^ 0x9e3779b9) >>> 0;
    let x = bx;
    while (x < bx + bw - 3) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      const barW = [2, 3, 4, 6, 8][(s >>> 28) % 5];
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      const gap = [2, 3, 4, 5][(s >>> 28) % 4];
      if (x + barW > bx + bw) break;
      ctx.fillRect(x, by, barW, bh);
      x += barW + gap;
    }
  }

  /* 圆角图片裁切（严格保持真实宽高比 cover） */
  function drawCoverRounded(ctx, im, x, y, w, h, r, isPortrait) {
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.clip();
    const s = Math.max(w / im.width, h / im.height);
    const dw = im.width * s, dh = im.height * s;
    const dx = x + (w - dw) / 2;
    const dy = y + (h - dh) * (isPortrait ? 0.28 : 0.5);
    ctx.drawImage(im, dx, dy, dw, dh);
    ctx.restore();
  }

  async function renderTicket(it) {
    const cv = $("#tkCanvas"), ctx = cv.getContext("2d");
    let dataUrl = null;
    try {
      const imgs = await loadBundle();
      if (imgs && imgs[it.id]) dataUrl = imgs[it.id];
    } catch (e) {}
    if (!dataUrl) dataUrl = (location.protocol!=="file:" && it.photo) || it.gl || it.poster || it.thumb || it.photo || it.src;
    if (!dataUrl) throw new Error("该画面暂无可用图源");
    const im = await loadImage(dataUrl);

    const seed = hashSeed(`${it.id}|${it.date || ""}|${it.label || ""}`);
    const hsl = hexToHsl(it.hex || "#5d7380");
    // 照片主色派生低饱和哑光背景画布（避免过饱和廉价感）
    const bgS = Math.min(0.24, Math.max(0.08, hsl.s * 0.42));
    const bgL = 0.48;
    const bgTop = hslStr(hsl.h, bgS, Math.min(0.56, bgL + 0.06));
    const bgBot = hslStr(hsl.h, bgS * 1.15, Math.max(0.28, bgL - 0.14));

    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, bgTop);
    bgGrad.addColorStop(1, bgBot);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 柔和左上角光晕衰减
    const glow = ctx.createRadialGradient(220, 180, 30, 220, 180, 920);
    glow.addColorStop(0, "rgba(255,250,238,0.16)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    drawPaperGrain(ctx, seed);

    // 票根主体几何
    const tx = 205, ty = 132, tw = 760, th = 1296;
    const splitY = ty + 886;

    // 双层柔和建筑投影
    ctx.save();
    traceTicketPath(ctx, tx, ty + 20, tw, th, splitY + 20);
    ctx.shadowColor = "rgba(10,12,14,0.34)";
    ctx.shadowBlur = 52;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 24;
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.fill();
    ctx.restore();

    // 暖象牙票纸本体
    ctx.save();
    traceTicketPath(ctx, tx, ty, tw, th, splitY);
    const paperG = ctx.createLinearGradient(tx, ty, tx + tw, ty + th);
    paperG.addColorStop(0, "#EFE7D9");
    paperG.addColorStop(1, "#E3D7C3");
    ctx.fillStyle = paperG;
    ctx.fill();
    ctx.clip();

    // 票纸细微纤维纹理
    ctx.fillStyle = "rgba(95,78,52,0.03)";
    for (let i = 0; i < 650; i++) {
      const rx = tx + ((i * 7919 + seed) % tw);
      const ry = ty + ((i * 3571 + seed * 3) % th);
      ctx.fillRect(rx, ry, 2, 1);
    }

    // 顶部极简眉题
    const ink = "#1E1A14", inkSub = "#645A4B";
    ctx.fillStyle = inkSub;
    ctx.font = `18px ${MONO}`;
    ctx.textAlign = "left";
    ctx.fillText("TRAVEL ARCHIVE · MEMORY TICKET", tx + 54, ty + 62);
    ctx.textAlign = "right";
    const gz = M.ganzhi(it.date || it.year);
    const gzSeason = M.ganzhiSeason ? M.ganzhiSeason(it.date || it.year) : gz;
    ctx.fillText(gzSeason ? `岁次 ${gzSeason}` : "典藏留念", tx + tw - 54, ty + 62);

    // 真实原图面板（圆角 + 细内边框）
    const px = tx + 52, py = ty + 88, pw = tw - 104, ph = 750;
    drawCoverRounded(ctx, im, px, py, pw, ph, 16, it.orientation === "portrait" || im.height > im.width);
    ctx.strokeStyle = "rgba(30,26,20,0.14)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 16); ctx.stroke();

    // 唯一横向方角虚线撕票线
    ctx.save();
    ctx.strokeStyle = "rgba(30,26,20,0.34)";
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(tx + 30, splitY);
    ctx.lineTo(tx + tw - 30, splitY);
    ctx.stroke();
    ctx.restore();

    // 底部信息联
    const place = it.place || "旅途记忆";
    const title = it.label || place;
    const dateStr = it.date || (it.year ? `${it.year}` : "—");
    const noStr = `NO.${String(10000 + (seed % 89999))}`;
    const codeStr = makeCode(seed);

    ctx.textAlign = "left";
    ctx.fillStyle = ink;
    ctx.font = `700 54px ${SERIF}`;
    ctx.fillText(title, tx + 54, splitY + 86);

    ctx.textAlign = "right";
    ctx.fillStyle = inkSub;
    ctx.font = `20px ${MONO}`;
    ctx.fillText(noStr, tx + tw - 54, splitY + 56);
    if (gz) {
      ctx.fillStyle = "#9C523B";
      ctx.font = `700 22px ${SERIF}`;
      ctx.fillText(gzSeason || gz, tx + tw - 54, splitY + 88);
    }

    // 地点 + 日期 + 设备
    ctx.textAlign = "left";
    ctx.fillStyle = inkSub;
    ctx.font = `23px ${SANS}`;
    const lineInfo = [place, dateStr, it.device || ""].filter(Boolean).join("  ·  ");
    ctx.fillText(lineInfo, tx + 54, splitY + 134);

    // 主色 swatch + 真实曝光 EXIF / 像素
    ctx.fillStyle = it.hex || "#5d7380";
    ctx.fillRect(tx + 54, splitY + 162, 34, 14);
    ctx.strokeStyle = "rgba(30,26,20,0.25)";
    ctx.lineWidth = 1;
    ctx.strokeRect(tx + 54, splitY + 162, 34, 14);

    ctx.fillStyle = inkSub;
    ctx.font = `17.5px ${MONO}`;
    const exifSpecs = [it.focal, it.fnum, it.shutter, it.iso].filter(Boolean).join(" · ");
    const metaRight = exifSpecs
      ? exifSpecs
      : (it.lat && it.lng ? `${it.lat.toFixed(2)}°N / ${it.lng.toFixed(2)}°E` : (it.w && it.h ? `${it.w}×${it.h}` : (it.hex || "").toUpperCase()));
    ctx.fillText(`${(it.hex || "").toUpperCase()}  ·  ${metaRight}`, tx + 102, splitY + 175);

    // 细分割线
    ctx.strokeStyle = "rgba(30,26,20,0.16)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(tx + 54, splitY + 214);
    ctx.lineTo(tx + tw - 54, splitY + 214);
    ctx.stroke();

    // 等高条形码 + 序列码
    drawBarcode(ctx, tx + 54, splitY + 240, tw - 108, 48, seed, ink);
    ctx.textAlign = "left";
    ctx.fillStyle = inkSub;
    ctx.font = `18px ${MONO}`;
    ctx.fillText(`${codeStr}  ·  ${($("#holderName") && $("#holderName").value) || (M.D && M.D.holder) || "旅行者"}`, tx + 54, splitY + 324);
    ctx.textAlign = "right";
    ctx.font = `18px ${SERIF}`;
    ctx.fillText("山海有期 · 岁岁重逢", tx + tw - 54, splitY + 324);

    ctx.restore();

    // 票根外细边高光
    ctx.save();
    traceTicketPath(ctx, tx, ty, tw, th, splitY);
    ctx.strokeStyle = "rgba(255,250,235,0.45)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    const mark=M.D.treasure;
    if(mark && mark.id===it.id && mark.stamp){
      ctx.save();ctx.translate(tx+tw-181,splitY-112);ctx.rotate(-.14);
      ctx.fillStyle="#fff0d8";ctx.fillRect(-104,-44,208,88);
      ctx.strokeStyle=ctx.fillStyle="#a93620";ctx.lineWidth=4;ctx.strokeRect(-99,-39,198,78);
      ctx.textAlign="center";ctx.font="bold 37px "+SERIF;ctx.fillText(mark.stamp,0,13,180);ctx.restore();
    }
    const sub = $("#tkSub");
    if (sub) sub.textContent = [place, dateStr, gzSeason ? `岁次${gzSeason}` : "", "1170 × 1560 离线渲染"].filter(Boolean).join(" · ");
  }

  async function openTicket(item) {
    if (!item) return;
    currentItem = item;
    const modal = $("#ticketModal");
    modal.classList.add("open");
    const sub = $("#tkSub");
    if (sub) sub.textContent = "正在加载离线图源并合成 3:4 票根…";
    try {
      await renderTicket(item);
      M.sound("shutter");
    } catch (e) {
      console.error(e);
      if (sub) sub.textContent = "票根生成失败：" + (e.message || "未知错误");
      M.toast("票根生成失败，请重试");
    }
  }

  function closeTicket() {
    $("#ticketModal").classList.remove("open");
  }

  async function downloadTicket() {
    const cv = $("#tkCanvas"), btn = $("#tkDownload"), old = btn.textContent;
    btn.disabled = true; btn.textContent = "正在导出…";
    try {
      const blob = await new Promise(r => cv.toBlob(r, "image/png"));
      if (!blob) throw new Error("empty blob");
      const name = ((currentItem && (currentItem.label || currentItem.place || currentItem.id)) || "记忆").replace(/[\\/:*?"<>|]/g, "");
      const a = document.createElement("a");
      a.download = `旅行票根_3x4_${name}.png`;
      a.href = URL.createObjectURL(blob);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      M.toast("3:4 高清旅行票根已下载");
    } catch (e) {
      console.error(e);
      M.toast("导出未完成，请重试");
    } finally {
      btn.disabled = false; btn.textContent = old;
    }
  }

  M.openTicket = openTicket;
  M.closeTicket = closeTicket;
  document.addEventListener("DOMContentLoaded", () => {
    const cl = $("#tkClose"), dl = $("#tkDownload"), md = $("#ticketModal");
    if (cl) cl.addEventListener("click", closeTicket);
    if (dl) dl.addEventListener("click", downloadTicket);
    if (md) md.addEventListener("click", e => { if (e.target === md) closeTicket(); });
  });
})();

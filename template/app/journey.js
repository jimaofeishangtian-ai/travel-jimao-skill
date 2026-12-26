"use strict";
document.addEventListener("DOMContentLoaded",()=>{
 const M=window.MUSEUM,D=M.D, el=id=>document.getElementById(id),on=(id,f)=>el(id).onclick=f;
 const opening=el("opening"),ending=el("ending"),online=location.protocol!=="file:";
 const params=new URLSearchParams(location.search),key="opened:"+location.pathname+":"+(D.museumId||"legacy-museum");
 const seen=()=>{try{localStorage.setItem(key,"1")}catch{}};
 const step=()=>{opening.close();ending.close();seen()};
 const count=M.photos.length+" 张照片 · "+M.videos.length+" 段视频";
 el("inventory").textContent="从 "+D.stats.scanned+" 件素材中选出 "+count;
 el("finishNote").textContent="馆里还有 "+count+"，随时可以增减。";
 const cards=D.gallery.length?D.gallery:M.photos;
 [0,.5,.22].forEach((q,n)=>{
   if(n>=cards.length)return;
   const c=cards[Math.min(cards.length-1,Math.max(n,Math.floor(q*cards.length)))];
   const im=new Image();im.alt="";im.src=c.gl||c.thumb||c.photo;el("envelope").append(im);
 });
 let first=true;try{first=!localStorage.getItem(key)}catch{}
 if(params.has("passport")){
   M.setAct(4,true);M.initPassport();M.passport.revealAll();
   if(innerWidth<=680)requestAnimationFrame(()=>{const book=el("passportBook");book.scrollTop=el("stamps").parentElement.offsetTop});
 }else if((first||params.has("open"))&&!params.has("portrait")&&!params.has("edit")&&!params.has("intro")&&!M.restored){
   M.tour.setMode(38);
   const cfg=M.tour.schedule(38).cfg;
   el("beginTrip").textContent="拆开我的旅行　▶　"+Math.round(3.66+cfg.total/cfg.speed)+" 秒";
   opening.showModal();
 }
 opening.oncancel=seen;
 on("beginTrip",()=>{step();el("playTrip").click()});
 on("skipTrip",step);
 M.onFilmEnd=()=>{seen();ending.showModal()};
 if(!D.stamps?.length)ending.querySelector("small").textContent="旅程已装订　 /　 THE END";
 const help=document.createElement("button");help.id="helpGuide";help.textContent="第一次用？看操作指引";
 el("options").append(help);
 const guide=document.createElement("dialog");guide.className="jDialog";guide.id="howTo";
 guide.innerHTML='<small>使用指引　 /　 HOW TO</small><h2>选好再带走</h2><ol><li>打开相册时，自动筛选已经完成。</li><li>点「播放这趟旅行」，从分类看到护照盖章。</li><li>在「足迹」点城市，点「＋ 添加」补照片和视频。</li><li>点「− 移出」撤展。想找回来，在「选片」里点「已移出」。</li><li>在「选片」勾选多件，一次应用。去「护照」从全部已分类照片里换照片。</li><li>点「存视频」预览分享版，下载或扫码传到手机。</li></ol><button class="jPrime">知道了</button>';
 document.body.append(guide);guide.querySelector("button").onclick=()=>guide.close();
 help.onclick=()=>{el("options").hidden=true;guide.showModal()};
 help.hidden=!online;
 on("endAgain",()=>{step();el("playTrip").click()});
 on("endBrowse",()=>{step();M.setAct(1)});
 on("endEdit",()=>{step();M.setAct(1);M.selectMedia()});
 on("endAvatar",()=>{step();M.choosePortrait()});
 el("endEdit").hidden=el("endSave").hidden=el("shareTrip").hidden=!online;
 let shown=null;
 M.pinned=id=>{
   if(shown===id)return;shown=id;
   const stage=el("mustShow"),p=M.photoById[id]||M.videoById[id];
   stage.replaceChildren();stage.hidden=!p;
   if(p){
    const node=document.createElement(p.poster?"video":"img");
    node.muted=true;node.autoplay=!M.tour.paused();node.loop=node.playsInline=true;
    node.src=p.photo||p.src;stage.append(node);
   }
 };
 const undo=el("rewind"),last=JSON.parse(sessionStorage.getItem("lastMove")||"null");
 if(last?.revision===D.revision){
   sessionStorage.removeItem("lastMove");undo.hidden=false;undo.querySelector("button").onclick=()=>move(last.id,last);
   setTimeout(()=>undo.hidden=true,9000);
 }
 let busy=false;
 async function move(id,restore){
   if(!id||busy)return;
   busy=true;
   try{
     const data=await (await fetch("/api/collection",{cache:"no-store"})).json();
     if(data.revision!==D.revision)throw Error("展馆已更新，请刷新");
     const x=data.items.find(v=>v.id===id);
     const payload={revision:D.revision,changes:{[id]:{status:restore?"on":"off",hall:x.hall,must:x.must||!!restore?.must}},treasure:restore?.treasure||(data.treasure?.id===id?null:data.treasure),portrait:restore?.portrait};
     const r=await (await fetch("/api/collection",{method:"POST",headers:{"Content-Type":"application/json","X-Collection":data.token},body:JSON.stringify(payload)})).json();
     if(!r.ok)throw Error(r.error);
     sessionStorage.setItem("lastMove",JSON.stringify(restore?null:{id,must:x.must,revision:r.revision,treasure:data.treasure,portrait:D.avatars?.[0]?.id,city:M.state.act===0?M.currentCity:null}));
     M.backToMuseum(restore?"已恢复":null,restore?.city||(M.state.act===0?M.currentCity:null),restore?id:null);
   }catch(e){M.toast(e.message);busy=false}
 }
 if(online){
   const btn=document.createElement("button");btn.id="lbRemove";btn.className="line-btn";btn.textContent="− 移出";
   el("lbClose").before(btn);
   btn.onclick=()=>{const it=M.lb.items[M.lb.index];if(it){M.closeLightbox();move(it.id)}};
 }
 if(online)for(const city of [true,false]){
    const group=document.createElement("div");
    group.className="quickEdit";group.innerHTML="<button>＋ 添加</button><button>− 移出</button>";
    const current=()=>city?M.drawerPhoto:M.currentItem?.id;
    group.children[0].onclick=()=>M.selectMedia(current(),false,false,true,city?M.currentCity:null);
    group.children[1].onclick=()=>move(current());
    if(!city){
       const sync=()=>{group.children[1].hidden=M.gallery.form()!=="cover"};
       new MutationObserver(sync).observe(el("galForms"),{attributes:true,subtree:true,attributeFilter:["class"]});sync();
    }
    if(city)el("dwCount").after(group);else el("gem").after(group);
 }
});

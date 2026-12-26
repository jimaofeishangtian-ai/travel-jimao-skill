"use strict";
document.addEventListener("DOMContentLoaded",()=>{
 const M=window.MUSEUM,D=M.D, $=M.$, $$=M.$$, esc=M.esc;
 const el=(id)=>document.getElementById(id);
 const on=(id,fn)=>el(id).onclick=fn;
 const text=(id,v)=>el(id).textContent=v??"";
 const opts=el("options"), editor=el("editor"), masterpiece=el("masterpiece");
 if(!D.route.length){
   const globe=el("actGlobe");globe.classList.add("no-location");
   const notice=document.createElement("div");notice.className="noGps";notice.textContent="还没有定位信息。在「选片」里点照片，再选拍摄城市即可。";
   globe.append(notice);text("cvSub","旅行纪念册");
 }
 const formNames=["单张","环幕","隧道","照片墙"];
 $$(".form-btn").forEach((b,i)=>b.textContent=formNames[i]);
 const part=(label,...ids)=>{
  const t=document.createElement("section");
  const h=document.createElement("h4");h.textContent=label;t.append(h);
  for(const id of ids)t.append(el(id));
  opts.append(t);
 };
 part("地图风格","mapStyleBar");part("观看选项","soundBtn","zenBtn","fullBtn");
 const forms=el("galForms");
 forms.setAttribute("aria-label","照片排列");
 forms.setAttribute("role","group");
 el("placeEn").after(forms);
 const explain=["居中欣赏，左右翻看","照片绕成一圈，点选照片聚焦","向前穿过照片，滚轮控制进度","按住左右拖动，点击放大"];
 $$(".form-btn").forEach((b,i)=>{
   b.title=explain[i];
   const refresh=()=>b.setAttribute("aria-pressed",String(b.classList.contains("active")));
   refresh();new MutationObserver(refresh).observe(b,{attributes:true,attributeFilter:["class"]});
 });
 el("mapStyleBar").addEventListener("click",e=>{
   if(!e.target.closest(".ms-btn"))return;
   if(M.state.act!==0)M.setAct(0,true);
   shut();
 });
 const modes=el("tourModes"),durationKey="duration:"+(D.museumId||location.pathname);
 document.body.append(modes);
 const showModes=open=>{modes.hidden=!open;el("duration").setAttribute("aria-expanded",String(open))};
 const syncMode=()=>text("durationText",M.tour.mode()===180?"3分钟":M.tour.mode()+"秒");
 let savedDur=38;
 try{savedDur=Number(localStorage.getItem(durationKey))||38}catch{}
 M.tour.setMode(savedDur);syncMode();showModes(false);
 const shut=()=>{opts.hidden=true;showModes(false);el("galHalls").classList.remove("visible")};
 on("duration",()=>{const show=modes.hidden;shut();showModes(show)});
 modes.querySelectorAll("button").forEach((b,i)=>b.textContent=["30 秒 · 旅行预告","38 秒 · 旅行精华（推荐）","90 秒 · 旅行电影","3 分钟 · 慢慢看"][i]);
 modes.addEventListener("click",e=>{
   if(!e.target.closest("[data-dur]"))return;
   syncMode();try{localStorage.setItem(durationKey,String(M.tour.mode()))}catch{}
   shut();
 });
 on("more",()=>{const show=opts.hidden;shut();opts.hidden=!show});
 on("filter",()=>{const b=el("galHalls"),show=!b.classList.contains("visible");shut();b.classList.toggle("visible",show)});
 document.addEventListener("click",e=>{if(!e.target.closest("#more,#options,#filter,#duration"))shut()});
 document.addEventListener("keydown",e=>{
  if(e.key==="Escape" && editor.open && (dirty||saving)){e.preventDefault();e.stopImmediatePropagation();if(!saving)closeEditor.click();return}
  if(e.key==="Escape")shut();
  if($("dialog[open]"))e.stopImmediatePropagation()
 },true);
 document.addEventListener("wheel",e=>{if($("dialog[open]")||!opts.hidden)e.stopPropagation()},{capture:true,passive:true});
 on("safe",()=>M.togglePrivacy());
 on("highlights",()=>M.setAct(2));
 on("devices",()=>{M.closeLightbox();M.setAct(3)});
 on("playTrip",()=>{shut();M.intro.play({dur:M.tour.mode()})});
 on("gPrev",()=>M.gallery.step(-1));on("gNext",()=>M.gallery.step(1));
 let start=null;
 el("galCanvas").addEventListener("touchstart",e=>start=e.touches[0].clientX,{passive:true});
 el("galCanvas").addEventListener("touchend",e=>{
  if(M.gallery.form()==="wall")return;
  const dx=e.changedTouches[0].clientX-start;
  if(Math.abs(dx)>40){e.preventDefault();M.gallery.step(dx<0?1:-1)}
 },{passive:false});
 M.describe=(p,i,n,hall)=>{
  const city=M.cities.find(c=>c.items.some(x=>x.id===p.id));
  text("dateLine",p.date||p.year||"日期待确认");text("nameLine",p.label);
  text("placeEn",(city?.en||"Travel Journal").split("·")[0].toLowerCase());
  text("locationLine",p.place||city?.name||"旅途记忆");
  text("slideCount","画廊精选   "+String(i+1).padStart(2,"0")+"   /   "+String(n).padStart(2,"0"));
  text("filter",(hall==="all"?"全部展厅":M.hallMeta(hall).cn)+"　⌄");
 };
 if(M.gallery)M.describe(M.currentItem,M.gallery.focus(),M.gallery.items().length,M.gallery.hall());
 const focusKey="tmFocus:"+location.pathname;
 sessionStorage.removeItem(focusKey);
 const returnState=JSON.parse(sessionStorage.getItem("tmBack")||"null");
 M.restored=!!returnState;
 sessionStorage.removeItem("tmBack");
 if(returnState?.privacy)M.setPrivacy(true,true);
 if(returnState?.act!==undefined&&returnState.act!==1)M.setAct(returnState.act,true);
 if(returnState?.notice)setTimeout(()=>M.toast(returnState.notice),400);
 if(returnState){
   if(returnState.pp && returnState.act===4) M.passport?.open();
   if(returnState.name)el("holderName").value=returnState.name;
   if(returnState.act===0 && returnState.city && M.cityById[returnState.city]){
     M.globe.focus(returnState.city,false,{dur:.1,silentSound:true});
     if(returnState.drawer) M.globe.showDrawerItem(returnState.drawer);
   }
   if(returnState.act===1){
     const id=M.currentItem?.id;
     if(returnState.hall!=="all" && M.gallery.items().some(p=>M.hallKeyOf(p)===returnState.hall)){
      M.gallery.setHall(returnState.hall,true);
      M.gallery.setFocus(Math.max(0,M.gallery.items().findIndex(p=>p.id===id)),true);
     }
     if(returnState.form!=="cover")M.gallery.setForm(returnState.form,true);
   }
 }
 const t=D.treasure,star=t&&M.photoById[t.id];
 const offline=location.protocol==="file:";
 if(offline){el("editOpen").hidden=true;el("changeNote").hidden=true;el("gem").hidden=!star}
 $$("button[data-close]").forEach(b=>b.onclick=()=>b.closest("dialog").close());
 for(const d of [masterpiece])d.addEventListener("click",e=>{if(e.target===d)d.close()});
 function reveal(){
  if(!star){openEditor(M.currentItem?.id,true);return}
  el("masterPhoto").src=star.photo;
  text("masterTitle",t.title);text("masterNote",t.note);text("masterMeta",[star.place,star.date].filter(Boolean).join("   /   "));
  text("masterStamp",t.stamp);masterpiece.showModal()
 }
 on("gem",reveal);
 on("changeNote",()=>{masterpiece.close();openEditor(star.id,true)});
 on("makeTicket",()=>{masterpiece.close();M.openTicket({...star,label:t.title,gl:D.gallery.find(x=>x.id===star.id)?.gl})});
 const hallOptions=M.HALL_ORDER.map(k=>'<option value="'+k+'">'+esc(M.hallMeta(k).cn)+'</option>').join("");
 el("hallFilter").innerHTML='<option value="">所有分类</option>'+hallOptions;
 let cluster="",addingCity=null;
 let data,selected,tab,treasure,dirty=false,saving=false,portrait=false,source,visible=[],index;
 const tabs={on:"展出中",pool:"备选",off:"已移出"};
 const closeEditor=editor.querySelector("[data-close]");
 const changedStatus=x=>source.get(x.id).status!==x.status;
 const currentAvatar=()=>D.avatars?.[0]?.id;
 function changes(){
   const result={};
   for(const x of data.items){
     const old=source.get(x.id);
     if(x.status!==old.status||x.hall!==old.hall||x.check!==old.check||x.city!==old.city||x.must!==old.must)
       result[x.id]={status:x.status,hall:x.hall,must:x.must,...(x.city&&x.city!==old.city?{city:x.city}:{})};
   }
   return result;
 }
 function edits(){
   if(portrait){
     const scope=visible.length===data.items.length?"共 "+data.items.length+" 张":"找到 "+visible.length+" / "+data.items.length+" 张";
     text("summary",offline?"仅展出照片 · 用本机服务打开可选全部照片":"本地相册 · "+scope+"　换护照照片不改变展出清单");
     text("changed",selected?[selected.place,selected.date].filter(Boolean).join(" · "):"请先选一张照片");
     text("saveChanges","用这张做护照照片");
     el("saveChanges").disabled=!selected||saving;
     return;
   }
   const list=data.items.filter(changedStatus),add=list.filter(x=>x.status==="on").length,remove=list.length-add;
   const count=data.items.filter(x=>!x.video&&x.status==="on").length;
   dirty=Object.keys(changes()).length>0||JSON.stringify(treasure)!==JSON.stringify(data.treasure);
   const summary=[add&&"加入 "+add+" 件",remove&&"移出 "+remove+" 件"].filter(Boolean).join(" · ");
   const resetAvatar=!D.passportPhotoId&&list.some(x=>x.id===currentAvatar()&&x.status==="off");
   const resetStar=!!(data.treasure&&!treasure);
   text("summary",cluster?"点想保留的那张，自动替换同组照片。":addingCity?"勾选备选素材或从电脑添加，应用后回到该城市。":"点图预览，勾选可多选。应用后只更新本地展馆，保留原件。");
   text("pickHint",({on:"勾选移出",pool:"勾选加入",off:"勾选恢复"})[tab]+(list.length?" · 已选 "+list.length+" 件":""));
   text("changed",!count?"至少保留一张展出照片":(summary||(dirty?"已修改展品信息":"展出 "+count+" 张照片"))+(resetAvatar?" · 护照将换图":"")+(resetStar?" · 取消镇馆之宝":""));
   text("saveChanges","应用到展馆");
   el("saveChanges").disabled=!count||!dirty||saving;
   const all=visible.length>0&&visible.every(changedStatus);
   text("pickAll",all?"取消本组":"全选 "+visible.length+" 件");
   el("pickAll").disabled=!visible.length;
   el("clearPicks").disabled=!list.length;
 }
 function resetClose(){
   closeEditor.textContent="×";closeEditor.style.fontSize="";
 }
 closeEditor.onclick=()=>{
   if(saving)return;
   if(dirty&&closeEditor.textContent!=="放弃修改"){
     closeEditor.textContent="放弃修改";closeEditor.style.fontSize="14px";text("changed","还有修改未应用");return;
   }
   editor.close();
 };
 editor.onclose=()=>{clearPreview();el("videoPreview")?.remove();resetClose();dirty=false;portrait=false};
 editor.addEventListener("cancel",e=>{if(dirty||saving){e.preventDefault();closeEditor.click()}});
 function renderGrid(reset=true){
   if(!portrait)el("tabs").innerHTML=Object.keys(tabs).map(k=>'<button data-tab="'+k+'" class="'+(tab===k?'chosen':'')+'">'+tabs[k]+' <sup>'+data.items.filter(x=>source.get(x.id).status===k).length+'</sup></button>').join("");
   const q=el("search").value.trim().toLowerCase(),h=el("hallFilter").value;
   el("burstBack").hidden=!cluster; el("pickAll").hidden=!!cluster;
   if(cluster)visible=data.items.filter(x=>x.cluster===cluster);
   else visible=data.items.filter(x=>(portrait||source.get(x.id).status===tab)&&(!h||x.hall===h)&&[x.place,x.date,x.label,x.id,x.filename].join(" ").toLowerCase().includes(q));
   if(!visible.includes(selected))selected=visible[0];
   if(addingCity&&tab==="pool")visible.sort((a,b)=>Number(b.city===addingCity||b.place===data.cities[addingCity])-Number(a.city===addingCity||a.place===data.cities[addingCity]));
   const grid=el("grid");
   grid.innerHTML=visible.map(x=>{
     const label=portrait?(x.id===currentAvatar()?"当前护照":""):cluster?(x.status==="on"?"已选 · 点图替换":"点图替换"):x.must?"★ 必入电影":x.video?"▶ 视频":x.id===currentAvatar()?"护照照片":x.id===treasure?.id?"镇馆之宝":x.check?"待确认":x.duplicates?"连拍 +"+x.duplicates:"";
     const tile='<button data-photo="'+esc(x.id)+'" title="'+esc([x.place,x.label,x.date].filter(Boolean).join(" · "))+'"><img loading="lazy" alt="'+esc(x.label)+'" src="'+esc(x.thumb)+'">'+(label?'<span>'+label+'</span>':"")+'</button>';
     if(portrait||cluster)return tile;
     const verb={on:"移出",off:"恢复",pool:"加入"}[tab];
     return '<div class="pickTile">'+tile+'<label title="'+verb+'"><input type="checkbox" data-check="'+esc(x.id)+'" aria-label="'+verb+' '+esc(x.label)+'"><i></i></label></div>';
   }).join("")||'<p>没有匹配的照片。试试清空搜索或更换分类。</p>';
   if(reset)grid.scrollTop=0;
   update();
 }
 function update(){
   resetClose();
   for(const b of el("grid").querySelectorAll("button")){
     const x=index.get(b.dataset.photo);
     b.classList.toggle("picked",x===selected);
     if(portrait||cluster)b.setAttribute("aria-pressed",String(x===selected));
     else{
       b.nextElementSibling.firstElementChild.checked=changedStatus(x);
       b.classList.toggle("marked",changedStatus(x));
     }
   }
   renderDetails();edits();
   
 }
 function stage(x,checked){
   const prev=source.get(x.id).status;
   x.status=checked?(prev==="on"?"off":"on"):prev;
   if(prev!=="on"){
     x.city=checked?(el("targetCity").value||x.city):source.get(x.id).city;
   }
   if(x.status!=="on"&&treasure?.id===x.id){x.oldStar=treasure;treasure=null}
   if(x.status==="on"&&x.oldStar&&!treasure){treasure=x.oldStar;delete x.oldStar}
 }
 on("pickAll",()=>{
   const checked=!visible.every(changedStatus);
   for(const x of visible)stage(x,checked);
   update();
 });
 on("clearPicks",()=>{for(const x of data.items)if(changedStatus(x))stage(x,false);renderGrid(false)});
 function mark(x){
   if(treasure?.id===x.id)treasure=null;
   else{
     if(x.status!=="on")stage(x,source.get(x.id).status!=="on");
     treasure={id:x.id,title:x.label,note:"",stamp:""};
   }
   renderGrid(false);
 }
 let previewJob;
 function clearPreview(){
   if(!previewJob)return;
   clearTimeout(previewJob.delay);
   previewJob.request.abort();
   if(previewJob.url)URL.revokeObjectURL(previewJob.url);
   previewJob=null;
 }
 function showPreview(x){
   const img=el("bigPreview"),caption=el("previewCaption");
   if(previewJob?.item===x)return;
   clearPreview();
   const avatar=x.id===currentAvatar()?D.avatars[0]:null;
   const saved=avatar?.src?.startsWith("assets/")?avatar.src:null;
   const fallback=saved||M.photoById[x.id]?.photo||x.photo||x.thumb;
   img.src=fallback;
   img.alt=x.label||"旅行照片";
   if(x.video||offline)return;
   const job=previewJob={item:x,request:new AbortController()};
   job.delay=setTimeout(async()=>{
     try{
       const response=await fetch("/api/photo-preview?id="+encodeURIComponent(x.id),{
          signal:job.request.signal,headers:{"X-Collection":data.token},cache:"no-store"});
       if(!response.ok)throw Error();
       const file=await response.blob();
       if(job!==previewJob)return;
       const decoded=new Image();
       decoded.src=job.url=URL.createObjectURL(file);
       await decoded.decode();
       if(job===previewJob)img.src=job.url;
     }catch{
       if(job===previewJob&&fallback===x.thumb&&fallback?.startsWith("/previews/"))
         caption.textContent+="　·　原图不可用，当前为缩略图";
     }
   },95);
 }
 function renderDetails(){
   const x=selected,box=el("details");
   if(!x){clearPreview();el("videoPreview")?.remove();box.innerHTML="";el("bigPreview").removeAttribute("src");text("previewCaption","");return}
   el("videoPreview")?.remove();
   el("bigPreview").hidden=false;
   if(x.video&&(M.videoById[x.id]||x.src)){
      el("bigPreview").hidden=true;
      const vid=document.createElement("video");vid.id="videoPreview";vid.src=M.videoById[x.id]?.src||x.src;vid.controls=true;vid.muted=true;
      el("bigPreview").after(vid)
   }
   showPreview(x);
   text("previewCaption",[x.label,x.place,x.date].filter(Boolean).join("   /   "));
   if(portrait){box.innerHTML="";return}
   const isStar=treasure?.id===x.id;
   box.innerHTML='<div><b>'+esc(x.label)+'</b><select id="moveHall" aria-label="修改分类">'+hallOptions+'</select><button id="pin">'+(isStar?"取消镇馆之宝":"设为镇馆之宝")+'</button></div>'+
    (isStar?'<div class="labelFields"><input id="sTitle" aria-label="展品名" maxlength="22" placeholder="展品名"><input id="sStamp" aria-label="印章" maxlength="6" placeholder="印章（选填）"></div><textarea id="sNote" aria-label="展签" rows="2" maxlength="64" placeholder="写一句这张照片背后的故事"></textarea>':"");
   el("moveHall").value=x.hall;
   el("moveHall").onchange=e=>{x.hall=e.target.value;x.check=false;renderGrid(false)};
   if(x.check){
     const ok=document.createElement("button");ok.textContent="确认分类";ok.style.color="var(--red)";
     ok.onclick=()=>{x.check=false;renderGrid(false)};box.firstElementChild.append(ok)
   }
   el("pin").hidden=x.video;
   on("pin",()=>mark(x));
   const tools=document.createElement("div"); tools.className="itemTools";
   const city=el("targetCity").cloneNode(true);city.removeAttribute("id");city.setAttribute("aria-label","修改拍摄城市");city.options[0].textContent=x.place||"补拍摄城市";
   city.value=x.city||"";city.onchange=()=>{x.city=city.value||source.get(x.id).city;x.check=false;edits()};tools.append(city);
   const action=(name,f)=>{const b=document.createElement("button");b.textContent=name;b.onclick=f;tools.append(b)};
   action(x.must?"★ 已必选":"☆ 必入电影",()=>{
     if(!x.must&&data.items.filter(v=>v.must&&v.status==="on").length>=8){text("changed","最多选 8 件，更多请用「每件都出现」");return}
     x.must=!x.must;
     if(x.must&&x.status!=="on")stage(x,source.get(x.id).status!=="on");
     renderGrid(false)
   });
   if(x.cluster&&!cluster)action("看连拍",()=>{cluster=x.cluster;renderGrid()});
   box.append(tools);
   if(isStar)for(const [id,k] of [["sTitle","title"],["sNote","note"],["sStamp","stamp"]]){
     el(id).value=treasure[k];el(id).oninput=e=>{treasure[k]=e.target.value;resetClose();edits()}
   }
 }
 el("search").oninput=el("hallFilter").onchange=()=>renderGrid();
 on("tabs",e=>{const k=e.target.closest("button")?.dataset.tab;if(k){tab=k;cluster="";renderGrid()}});
 on("grid",e=>{
   const b=e.target.closest("[data-photo]");if(!b||saving)return;
   selected=index.get(b.dataset.photo);
   if(cluster){
     for(const x of visible)stage(x,(x===selected)!==(source.get(x.id).status==="on"));
     cluster="";tab=source.get(selected.id).status;renderGrid();return
   }

   update();
 });
 el("grid").onchange=e=>{
   if(!e.target.matches("[data-check]")||saving||portrait)return;
   selected=index.get(e.target.dataset.check);
   stage(selected,e.target.checked);update();
 };
 let pending=false;
 function portraitFilters(){
   const counts=new Map(),extra={screen_doc:"截图与文档",daily_misc:"日常",low_quality:"画质较低",other:"其他"};
   for(const x of data.items)counts.set(x.hall,(counts.get(x.hall)||0)+1);
   const select=el("hallFilter");
   select.replaceChildren(new Option("所有分类 · "+data.items.length,""));
   for(const hall of new Set(["portrait",...M.HALL_ORDER,...counts.keys()])){
     if(!counts.has(hall))continue;
     const name=M.HALL_ORDER.includes(hall)?M.hallMeta(hall).cn:extra[hall]||"其他";
     select.add(new Option(name+" · "+counts.get(hall),hall));
   }
 }
 async function openEditor(id,pin=false,asPortrait=false,add=false,city=null){
   if(pending||editor.open||(!asPortrait&&offline)||M.state.touring)return;
   pending=true;
   try{
     if(offline)data={items:M.photos.map(p=>({...p,thumb:p.thumb||p.photo,status:"on",hall:M.hallKeyOf(p)}))};
     else{
       const r=await fetch(asPortrait?"/api/portraits":"/api/collection",{cache:"no-store"});
       if(!r.ok)throw Error();
       data=await r.json();
       if(data.revision!==D.revision){M.toast("展馆已更新，刷新后即可继续选片");return}
     }
     cluster="";addingCity=city;
     if(asPortrait){
       const pos=data.items.findIndex(x=>x.id===id);
       if(pos>0)data.items.unshift(data.items.splice(pos,1)[0]);
     }
     el("tabs").innerHTML="";
     el("fileBox").multiple=!asPortrait;
     el("fileBox").accept=asPortrait?".jpg,.jpeg,.png,.webp,.heic,.heif":"image/*,video/*";
     el("search").placeholder=asPortrait?"搜索地点、日期或文件名":"搜索地点、日期或展品";
     el("addFiles").textContent=asPortrait?"＋ 从电脑添加照片":"＋ 从电脑添加";
     el("importRow").classList.toggle("canImportPhoto",asPortrait&&!offline);
     el("hallFilter").innerHTML='<option value="">所有分类</option>'+hallOptions;
     el("targetCity").innerHTML='<option value="">加入时沿用原地点</option>'+Object.entries(data.cities||{}).map(([id,n])=>'<option value="'+esc(id)+'">'+esc(n)+'</option>').join("");
     el("targetCity").value=city||"";
     portrait=asPortrait;editor.classList.toggle("portraitMode",portrait);
     if(portrait)portraitFilters();
     text("editorTitle",portrait?"选护照照片":city?"添加到"+data.cities[city]:"选照片和视频");
     editor.setAttribute("aria-label",el("editorTitle").textContent);
     index=new Map(data.items.map(x=>[x.id,x]));
     source=new Map(data.items.map(x=>[x.id,{...x}]));
     selected=index.get(id)||data.items[0];
     dirty=saving=false;treasure=data.treasure?{...data.treasure}:null;
     tab=add?"pool":portrait?"on":selected.status;el("search").value=el("hallFilter").value="";
     editor.showModal();
     if(pin&&!treasure&&!selected.video)mark(selected);else renderGrid();
     el("grid").querySelector(".picked")?.scrollIntoView({block:"center"});
   }catch(e){M.toast("无法打开选片，请从本机启动脚本打开展馆")}finally{pending=false}
 }
 M.selectMedia=openEditor;
 on("burstBack",()=>{cluster="";renderGrid()});
 el("targetCity").onchange=()=>{
    addingCity=el("targetCity").value; text("editorTitle",addingCity?"添加到"+data.cities[addingCity]:"选照片和视频");
    for(const x of data.items)if(changedStatus(x)&&x.status==="on")x.city=el("targetCity").value||source.get(x.id).city;
    renderGrid(false)
 };
 on("addFiles",()=>el("fileBox").click());
 el("fileBox").onchange=async e=>{
    const files=[...e.target.files];e.target.value="";
    if(!files.length||saving)return;
    if(portrait&&!/\.(?:jpg|jpeg|png|webp|heic|heif)$/i.test(files[0].name)){text("changed","请选择 JPG、PNG、WebP 或 HEIC 照片");return}
    saving=true;editor.querySelector("aside").inert=true;
    let failure=0;
    try{
      for(const [i,f] of files.entries()){
       text("changed","导入本地备选 "+(i+1)+" / "+files.length);
       try{
         const r=await fetch("/api/import",{method:"POST",headers:{"X-Collection":data.token,"X-Type":f.name.split(".").pop().toLowerCase()},body:f});
         const {item:x}=await r.json();
         if(!x)throw Error();
         data.items.unshift(x);index.set(x.id,x);source.set(x.id,{...x});
         if(portrait){x.filename=f.name;portraitFilters()}else stage(x,true);
         selected=x;
       }catch{failure++}
      }
    }finally{
      saving=false;editor.querySelector("aside").inert=false;cluster="";tab="pool";
      el("search").value=el("hallFilter").value="";renderGrid();
      if(portrait&&!failure)text("summary","已添加到本地备选 · 确认后才更换护照照片");
      if(failure)text("summary",failure+" 件导入失败。请检查格式、视频工具和大小（最多 512 MB）。")
    }
 };
 M.backToMuseum=(notice,city,drawer)=>{
   sessionStorage.setItem(focusKey,drawer||M.currentItem?.id||"");
   sessionStorage.setItem("tmBack",JSON.stringify({act:city?0:M.state.act,privacy:M.state.privacy,city,drawer,hall:M.gallery?.hall()||"all",form:M.gallery?.form()||"cover",name:el("holderName").value,pp:M.passport?.opened(),notice}));
   location.replace(location.pathname);
 };
 M.choosePortrait=()=>openEditor(currentAvatar(),false,true);
 on("pickPortrait",M.choosePortrait);
 on("editOpen",()=>openEditor(M.state.act===1?M.currentItem?.id:M.currentCity?M.drawerPhoto:star?.id));
 on("saveChanges",async()=>{
   if(saving||(!dirty&&!portrait))return;
   saving=true;editor.querySelector("aside").inert=true;
   text("changed","正在更新本地展馆…");
   try{
     let res;
     if(offline){
       localStorage.setItem("portrait:"+location.pathname,selected.id);
       res={portrait:{...selected,src:selected.photo,data:selected.thumb}};
     }else{
       const payload=portrait?{action:"passport",photoId:selected.id}:{changes:changes(),treasure};
       const r=await fetch("/api/collection",{method:"POST",headers:{"Content-Type":"application/json","X-Collection":data.token},body:JSON.stringify({revision:data.revision,...payload})});
       res=await r.json();
       if(!res.ok)throw Error(res.error);
     }
     if(portrait){
       if(res.revision)D.revision=res.revision;
       M.passport.changePortrait(res.portrait);editor.close();
       M.toast(offline?"已在本浏览器记住护照照片":"护照照片已更新到本地展馆");return;
     }
     const added=data.items.find(x=>changedStatus(x)&&x.status==="on");
     M.backToMuseum("已更新本地展馆 · 原件保留",added?.city||addingCity||(M.state.act===0?M.currentCity:null),added?.id||(M.state.act===0?M.drawerPhoto:null));
   }catch(e){text("changed",e.message)}
   finally{saving=false;editor.querySelector("aside").inert=false}
 });
 const entry=new URLSearchParams(location.search);
 if(entry.has("portrait")){
    M.setAct(4,true);M.initPassport();M.choosePortrait();
    history.replaceState(null,"",location.pathname);
 }else if(entry.has("edit"))openEditor(star?.id);
});


"use strict";
document.addEventListener("DOMContentLoaded",()=>{
 const M=window.MUSEUM,D=M.D,$=id=>document.getElementById(id),dlg=$("sharing");
 const key="moviePrefs:"+location.pathname;
 dlg.innerHTML='<button id="closeShare" aria-label="关闭保存">×</button><small>旅行电影　 /　 MP4</small><h2>带走一份回忆</h2>'+
 '<section id="setupMovie"><div id="miniLayout"><div><i>◉</i><img alt=""></div></div>'+
 '<div id="movieOptions"><select id="aspect" aria-label="画幅"><option value="wide">横屏 16:9</option><option value="tall">手机竖屏 9:16</option></select><select id="movieLength" aria-label="视频时长"><option value="30">30 秒预告</option><option value="38">38 秒精华</option><option value="90">90 秒电影</option><option value="180">3 分钟长版</option><option value="all">每件都出现</option></select></div>'+
 '<div class="switches"><label><input id="withIntro" type="checkbox" checked> 从分类开始</label><label><input id="withAvatar" type="checkbox" checked> 护照照片</label><label><input id="withCities" type="checkbox"> 显示足迹与城市</label></div>'+
 '<details><summary id="estimate"></summary><div id="shotList"></div></details><p id="privacyTip"></p><button class="jPrime" id="encode">生成 MP4</button></section>'+
 '<section id="making" hidden><progress max="100" value="0"></progress><p id="statusMovie" role="status"></p><button id="retryMovie" hidden>检查设置并重试</button></section>'+
 '<section id="finished" hidden><video id="movieResult" controls playsinline></video><a class="jPrime" id="downloadFilm" download="我的旅行.mp4">下载 MP4</a><button id="toPhone">开启扫码 · 5 分钟</button><div id="scanOut"></div><button id="adjustMovie">更改设置</button></section>';
 M.score.panel($("setupMovie").querySelector(".switches"),"shareScore");
 let busy=false,token,id,plan,lastVersion;
 const pref=(name,value)=>{try{if(value===undefined)return localStorage.getItem(key+name);localStorage.setItem(key+name,value)}catch{}};
 const all=[...M.photos,...M.videos],find=i=>M.photoById[i]||M.videoById[i];
 $("aspect").value=pref("aspect")||"wide";
 $("withIntro").checked=pref("intro")!=="false";
 function summarize(){
    const full=$("movieLength").value==="all",dur=full?M.tour.mode():Number($("movieLength").value);
    const intro=$("withIntro").checked,tall=$("aspect").value==="tall",names=$("withCities").checked,avatar=$("withAvatar").checked;
    const beats=M.tour.schedule(dur).plan.flatMap(x=>x.beats.map(b=>b.item.id));
    const quick=dur<=38&&!full, orbit=quick?(dur===30?85:100):114;
    const fixed=(intro?110:0)+orbit+(quick?181:265),budget=dur*30-fixed;
    const cost=i=>M.videoById[i]?Math.min(Math.round(M.videoById[i].duration*30),full?Infinity:dur===30?35:quick?44:dur===90?68:90):full?75:quick?21:dur===90?30:46;
    const order=[...new Set([...beats,...D.galleryIds,...all.map(x=>x.id)])].filter(find);
    const pins=new Set(D.must||[]);
    const keep=new Set(pins);
    if(![...keep].some(i=>M.photoById[i]))keep.add(order.find(i=>M.photoById[i]));
    if(M.videos.length&&!order.some(i=>keep.has(i)&&M.videoById[i]))keep.add(order.find(i=>M.videoById[i]));
    let used=Array.from(keep).reduce((n,i)=>n+cost(i),0);
    for(const i of order){if(keep.has(i)||used+cost(i)>budget+6)continue;keep.add(i);used+=cost(i)}
    let ids=full?order:order.filter(i=>keep.has(i));
    if(!ids.some(i=>M.photoById[i]))ids.push(M.photos[0].id);
    if(!full&&!ids.some(i=>M.videoById[i])&&M.videos.length)ids.push(M.videos[0].id);
    plan={score:M.score.selected(),ids,all:full,dur,tall,intro,names,avatar,revision:D.revision};
    const pics=ids.map(find),videos=pics.filter(p=>M.videoById[p.id]);
    const weight=ids.reduce((n,i)=>n+cost(i),0);
    const frames=fixed+(full?weight:Math.min(budget,Math.round(weight*1.16)));
    const places=[...new Set(pics.map(p=>p.place).filter(Boolean))];
    $("estimate").textContent=(full||frames<dur*30?"约 "+Math.ceil(frames/30):dur)+" 秒 · "+(ids.length-videos.length)+" 张照片 · "+videos.length+" 段视频 · 查看清单";
    $("shotList").innerHTML=(names?M.esc(places.join(" / "))+"<br>":"")+[...pics,...(avatar?[D.avatars[0]]:[])].map(p=>'<img loading="lazy" alt="'+M.esc(p.label||"护照")+'" src="'+M.esc(p.poster||p.thumb||p.src||p.photo||p.data)+'">').join("");
    $("miniLayout").classList.toggle("tall",tall);
    $("miniLayout").querySelector("img").src=pics[0].poster||pics[0].thumb||pics[0].photo;
    $("privacyTip").textContent=(M.state.privacy?"注意：视频使用清晰原画。":"")+"分享版 360p · "+M.score.label()+"。原视频声音关闭。"+(full?"逐件播放入馆片段。":"按城市镜头和必选素材剪辑。")+"不显示姓名、日期或坐标。"+(avatar?"片尾含护照照片。":"");
 }
 function screen(which){for(const k of ["setupMovie","making","finished"])$(k).hidden=which!==k}
 function open(){
   if(!busy&&(!id||lastVersion!==D.revision||plan?.score!==M.score.selected()||(!plan?.all&&plan?.dur!==M.tour.mode()))){
     $("movieLength").value=String(M.tour.mode());screen("setupMovie");summarize();
   }
   dlg.showModal()
 }
 $("setupMovie").onchange=summarize;
 $("shareTrip").onclick=$("savePaused").onclick=open;
 $("endSave").onclick=()=>{$("ending").close();open()};
 $("closeShare").onclick=()=>dlg.close();dlg.onclose=()=>$("movieResult").pause();
 const sync=()=>{$("savePaused").hidden=location.protocol==="file:"||!M.tour.paused()};
 new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:["class"]});
 async function post(path,data){
   const out=await (await fetch("/api/"+path,{method:"POST",headers:{"Content-Type":"application/json","X-Collection":token},body:JSON.stringify(data)})).json();
   if(!out.ok)throw Error(out.error||"无法生成，请检查本地服务");return out
 }
 $("adjustMovie").onclick=$("retryMovie").onclick=()=>{id=null;screen("setupMovie");summarize()};
 $("encode").onclick=async()=>{
   if(busy)return;
   summarize();pref("aspect",$("aspect").value);pref("intro",plan.intro);busy=true;lastVersion=D.revision;
   screen("making");$("statusMovie").textContent="正在检查素材和视频工具…";$("retryMovie").hidden=true;
   const progress=dlg.querySelector("progress");progress.value=0;
   try{
     token=(await (await fetch("/api/collection",{cache:"no-store"})).json()).token;
     id=(await post("movie",plan)).id;
     for(;;){
       const link="/api/movie/"+id;
       const state=await (await fetch(link,{cache:"no-store"})).json();
       if(state.stage==="error")throw Error(state.error);
       if(state.stage==="done"){
         $("movieResult").src=$("downloadFilm").href=link+"?file=1";
         $("scanOut").replaceChildren();screen("finished");break;
       }
       progress.value=state.stage==="joining"?99:Math.floor((state.frame||0)*99/(state.total||1));
       $("statusMovie").textContent="正在本机生成 · "+progress.value+"% · 可关闭窗口，稍后点存视频查看";
       await new Promise(r=>setTimeout(r,850));
     }
   }catch(e){$("statusMovie").textContent=e.message;$("retryMovie").hidden=false}
   finally{busy=false}
 };
 $("toPhone").title="开启 5 分钟局域网下载，仅提供本条视频";
 $("toPhone").onclick=async()=>{
   const out=$("scanOut");out.textContent="正在生成二维码…";
   try{
     const qr=await post("phone",{id});
     out.innerHTML='<img alt="视频下载二维码" src="'+qr.qr+'"><p>手机连同一 Wi-Fi 扫码下载。持码者 5 分钟内可获取这条视频。连接失败可用左侧下载。</p>';
   }catch(e){out.textContent=e.message}
 };
});

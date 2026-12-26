"use strict";
document.addEventListener("DOMContentLoaded",()=>{
 const M=window.MUSEUM, $=id=>document.getElementById(id);
 const key="score:"+(M.D.museumId||location.pathname);
 const labels={orbit:"星球来信",coast:"沿海慢车",mute:"关闭配乐"};
 let selected="orbit",last="orbit",dur=38,until=38,clock=0,live=false,hold=false,preview=false,timer,serial=0;
 try{const v=localStorage.getItem(key);if(Object.hasOwn(labels,v))selected=v}catch{}
 const player=new Audio();player.preload="auto";player.id="filmScore";player.hidden=true;document.body.append(player);
 const panels=[];
 const source=()=> "music/"+selected+(dur===30||dur===38?"-"+dur:"")+".mp3?v=6";
 function prepare(){
   if(selected==="mute"||live||preview)return;
   dur=M.tour.mode();
   if(player.getAttribute("src")!==source())player.src=source();
 }
 function sync(){
   for(const p of panels){
     p.querySelector("select").value=selected;
     const b=p.querySelector("button");
     if(b){b.disabled=selected==="mute";b.textContent=preview?"停止":"试听"}
   }
   if(selected!=="mute")last=selected;
 }
 function stop(){
   serial++;clearTimeout(timer);player.pause();player.currentTime=0;live=preview=hold=false;clock=0;sync()
 }
 function play(){
   if(selected==="mute"||hold||(!live&&!preview))return;
   const id=++serial;
   if(player.getAttribute("src")!==source())player.src=source();
   player.loop=live&&dur===180;
   player.currentTime=preview?0:clock%Math.min(dur,90);
   player.volume=.91;
   player.play().catch(e=>{
     if(id===serial&&e.name!=="AbortError"){M.toast("配乐未播放，请重新选择曲目");if(preview)stop()}
   })
 }
 function choose(value){
    if(!Object.hasOwn(labels,value))return;
    const audition=preview;
    if(preview)stop();
    selected=value;
    try{localStorage.setItem(key,value)}catch{}
    serial++;player.pause();sync();
    if(live)play();else if(audition&&selected!=="mute")listen();else prepare();
 }
 function listen(){
    if(preview){stop();return}
    if(selected==="mute"||live)return;
    preview=true;dur=M.tour.mode();play();sync();timer=setTimeout(stop,12000)
 }
 function panel(parent,id,canListen=false){
    const p=document.createElement("div");p.className="scorePick";p.id=id;
    p.innerHTML='<label><span>♫ </span><select aria-label="背景音乐"><option value="orbit">星球来信</option><option value="coast">沿海慢车</option><option value="mute">关闭配乐</option></select></label>'+(canListen?'<button type="button">试听</button>':'');
    p.querySelector("select").onchange=e=>choose(e.target.value);
    if(canListen)p.querySelector("button").onclick=listen;
    panels.push(p);parent.before(p);sync();
    return p;
 }
 M.score={
   panel,selected:()=>selected,label:()=>labels[selected],
   toggle:()=>choose(selected==="mute"?last:"mute"),
   begin(length){stop();dur=until=length;live=true;play()},
   until(value){until=value},
   pause(paused){if(!live)return;hold=paused;if(hold)player.pause();else play()},
   tick(t){
     if(!live)return;
     clock=t;
     if(hold||selected==="mute"||player.readyState<2)return;
     const at=t%Math.min(dur,90);
     if(!player.seeking&&Math.abs(player.currentTime-at)>.35&&until-t>.18)player.currentTime=at;
     player.volume=.91*Math.min(1,Math.max(0,(until-t)/.75));
   },stop
 };
 prepare();
 $("tourModes").addEventListener("click",prepare);
 panel($("beginTrip"),"startScore",true);
 panel($("tourExit"),"tourScore");
 panel($("options").lastElementChild,"settingsScore",true);
 $("opening").addEventListener("close",()=>{if(preview)stop()});
 new MutationObserver(()=>{if($("options").hidden&&preview&&!$("opening").open)stop()}).observe($("options"),{attributes:true,attributeFilter:["hidden"]});
});

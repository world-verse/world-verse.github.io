'use strict';
const targetKeys = ['T04','T01','T06','T05'];
const priors = ['optimized_gs','colmap','vggt_omega','splatanything'];
const scenesByPath = [
  ['c04','Midnight Drive',101],['a02','Moon Gate',101],['a05','Oculus',101],
  ['a03','Colonnade',45],['c03','Neon Gate',81],['c05','Violet Arcade',101],
  ['c02','Skyway at Dusk',101],['a04','Coastal Terrace',33]
];
function stripButton(list,src,label,action) {
  const b=document.createElement('button');
  const img=document.createElement('img');
  img.loading='lazy';
  img.alt=label;
  img.src='posters/'+src+(list==='paths'?'-thumb':'')+'.jpg';
  b.append(img);
  b.onclick=action;
  $(list).append(b);
  return b;
}
function bindTabs(id,select) {
  all('button',$(id)).forEach((b,i)=>b.onclick=()=>{pressed($(id),i);select(i,b)});
}
for(const [name,n] of Object.entries({path:101,routes:50,garden:81,flight:flightClips[0].frames,drive:60,action:frozenClips[0].frames,prior:39,ar:1203,memory:401,travel:88})) timeline(name+'-video',n);
// Keep all seeks, tile updates and loop boundaries on the original 16 fps clock.
for(const video of [$('ar-video'),$('memory-video')]){
  video.defaultPlaybackRate=video.playbackRate=2;
}
// Each tiger comparison contains the same 39 poses over four seconds.
timelines['prior-video'].fps=39/4;
for(const slider of all('.split-range')){
  slider.oninput=()=>slider.parentElement.style.setProperty('--split',slider.value+'%');
  slider.oninput();
  if(!slider.closest('#priors'))continue;
  // A tap toggles the clip. Dragging still wipes between the two images.
  let start=null;
  slider.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    start={x:e.clientX,y:e.clientY,value:slider.value,drag:false};
    slider.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  slider.addEventListener('pointermove',e=>{
    if(!start)return;
    start.drag ||= Math.hypot(e.clientX-start.x,e.clientY-start.y)>5;
    if(start.drag){
      const r=slider.getBoundingClientRect();
      slider.value=(e.clientX-r.left)/r.width*100;
      slider.oninput();
    }
  });
  slider.addEventListener('pointerup',()=>{
    if(start&&!start.drag){
      slider.value=start.value;
      slider.oninput();
      document.querySelector('#priors .play').click();
    }
    start=null;
  });
  slider.addEventListener('pointercancel',()=>{start=null});
}
const chapterLinks=all('.chapter-list a');
const panels=chapterLinks.map(a=>$(a.hash.slice(1)));
function chapterTitle(id,film=false){
  const heading=$(id).querySelector('h2');
  const input=heading.querySelector('.demo-input');
  // The film groups all four priors and uses the same short title for both sparse chapters.
  const first=film ? (id==='priors'?'3D Priors':input.firstChild.textContent.trim()) : input.textContent.trim();
  return [first,heading.querySelector('.demo-output').textContent.trim()];
}
function titleRailLink(link){
  const [input,output]=chapterTitle(link.hash.slice(1));
  link.setAttribute('aria-label',input+' → '+output);
  const name=link.querySelector('span'),result=document.createElement('strong');
  name.textContent=input;
  result.innerHTML=icon('result-turn');
  result.append(output);
  name.append(result);
}
chapterLinks.forEach(titleRailLink);
let highlighted,activeDemo=-1;
function chapter(){
  const anchor=Math.min(325,innerHeight*.4);
  const index=panels.findLastIndex(section=>section.getBoundingClientRect().top<=anchor);
  const active=index>=0&&panels[index].getBoundingClientRect().bottom>anchor?index:-1;
  if(active!==activeDemo){
    activeDemo=active;
    document.dispatchEvent(new Event('demochange'));
  }
  const current=chapterLinks[Math.max(index,0)];
  if(current===highlighted)return;
  highlighted?.removeAttribute('aria-current');
  highlighted=current;
  current.setAttribute('aria-current','location');
  const list=current.parentElement;
  if(list.scrollHeight>list.clientHeight){
    list.scrollTop=current.offsetTop-(list.clientHeight-current.offsetHeight)/2;
  }
}
for(const [i,link] of chapterLinks.entries()){
  link.onclick=e=>{
    if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return;
    e.preventDefault();
    // Jump directly so intermediate videos and 3D assets stay unloaded.
    const section=panels[i];
    if(location.hash!==link.hash)history.pushState(null,'',link.hash);
    if(!e.detail){
      const heading=section.querySelector('h2');
      heading.tabIndex=-1;
      heading.focus({preventScroll:true});
    }
    section.scrollIntoView({block:'start',behavior:'instant'});
    chapter();
  };
}
addEventListener('scroll',chapter,{passive:true});
addEventListener('resize',chapter);
chapter();

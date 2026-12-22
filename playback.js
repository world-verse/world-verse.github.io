'use strict';
const $ = (id) => document.getElementById(id);
const all = (selector, el = document) => [...el.querySelectorAll(selector)];
const icon = (id) => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
const pressed = (box, index) =>
  all('button', box).forEach((b, i) => b.setAttribute('aria-pressed', i === index));
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
function chapterTitle(id,film=false){
  const heading=$(id).querySelector('h2');
  const input=heading.querySelector('.demo-input');
  // The film groups all four priors and uses the same short title for both sparse chapters.
  const first=film ? (id==='priors'?'3D Priors':input.firstChild.textContent.trim()) : input.textContent.trim();
  return [first,heading.querySelector('.demo-output').textContent.trim()];
}
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
// Loading a clip is deferred until the corresponding section is visible.
const visibleVideos = new Set();
const suspended = new Set();
const automatic = new WeakSet();
function playInline(video) {
  if (!video.dataset.src) return;
  if (!video.src) setVideoSource(video, video.dataset.src);
  if (video.dataset.poster && !video.poster) video.poster = video.dataset.poster;
  if (reduced.matches || suspended.has(video) || document.hidden) return;
  video.play().catch(() => {
    /* The native play control remains available. */
  });
}
function pauseInline(video) {
  if (!video.paused) {
    automatic.add(video);
    video.pause();
  }
}
const observer = new IntersectionObserver(
  (entries) => {
    for (const { target: video, intersectionRatio } of entries) {
      if (intersectionRatio >= 0.35) {
        visibleVideos.add(video);
        playInline(video);
      } else {
        visibleVideos.delete(video);
        pauseInline(video);
      }
    }
  },
  { threshold: [0, 0.35] },
);
const timelines = {};
const pad = (i,n=3) => String(i).padStart(n,'0');
function timeline(id,count) {
  const video=$(id), section=video.closest('section');
  const bar=document.querySelector('[data-player="'+id+'"]');
  const slider=bar.querySelector('input'), output=bar.querySelector('output'), play=bar.querySelector('.play');
  const cells=all('[data-cell]',section), columns=cells.length===2?2:3;
  let pending, spans;
  const api=timelines[id]={ index:0,count,fps:16,seek,setClip,setTiming,update:()=>{} };
  // The kitchen video uses the original capture clock between the two orbits.
  // Convert both directions from the same boundaries, including fractional frames.
  function setTiming(segments){
    let startTime=0;
    spans=segments.map(segment=>{
      const span={...segment,startTime};
      startTime+=(span.end-span.start+1)/span.fps;
      return span;
    });
    api.fps=spans[0].fps;
  }
  function frameAt(time){
    if(!spans)return time*api.fps;
    const span=spans.findLast(s=>s.startTime<=time+1e-6)||spans[0];
    return span.start+(time-span.startTime)*span.fps;
  }
  function timeAt(frame){
    if(!spans)return frame/api.fps;
    const span=spans.findLast(s=>s.start<=frame);
    return span.startTime+(frame-span.start)/span.fps;
  }
  let animation=0;
  slider.step='any';
  function setProgress(value){
    const position=Math.max(0,Math.min(api.count-1,value));
    slider.value=position;
    slider.style.setProperty('--progress',(100*position/(api.count-1))+'%');
  }
  // Interpolate only the scrubber. Video frames drive the 3D map and counters.
  function tick(){
    animation=0;
    if(video.paused)return;
    if(!video.seeking&&pending==null&&video.readyState>=2)setProgress(frameAt(video.currentTime));
    animation=requestAnimationFrame(tick);
  }
  function renderTiles(media) {
    if(!cells.length) return;
    const w=(media.videoWidth||media.naturalWidth)/columns,h=(media.videoHeight||media.naturalHeight)/(cells.length/columns);
    if(!w || !h) return;
    cells.forEach((b,i)=>{
      const c=b.querySelector('canvas')||b;
      if(c.width!==w||c.height!==h){ c.width=w; c.height=h; }
      c.getContext('2d').drawImage(media,i%columns*w,Math.floor(i/columns)*h,w,h,0,0,w,h);
    });
  }
  function showPoster() {
    video.poster=video.dataset.poster;
    if(!cells.length)return;
    const img=new Image();
    img.onload=()=>{
      if(video.poster===img.src && (video.readyState<2 || video.currentSrc!==video.src))renderTiles(img);
    };
    img.src=video.poster;
  }
  for(const cell of cells){
    if(cell.tagName==='BUTTON')cell.onclick=()=>play.click();
  }
  function sync(t,force=false) {
    if(!Number.isFinite(video.duration) || video.readyState<2 || video.seeking || pending!=null) return;
    const i=Math.max(0,Math.min(api.count-1,Math.floor(frameAt(t)+.001)));
    if(!force&&i===api.index) return;
    renderTiles(video);
    update(i,force);
  }
  function update(i,force=true) {
    api.index=i;
    if(spans)api.fps=spans.findLast(s=>s.start<=i).fps;
    if(+slider.max!==api.count-1)slider.max=api.count-1;
    if(!animation||video.paused||pending!=null)setProgress(i);
    output.value=pad(i+1,api.count>999?4:3)+' / '+api.count;
    api.update(i,force);
  }
  function playState() {
    cancelAnimationFrame(animation);animation=0;
    if(video.paused)setProgress(api.index);
    else animation=requestAnimationFrame(tick);
    play.innerHTML=icon(video.paused?'play':'pause');
    play.setAttribute('aria-label',video.paused?'Play':'Pause');
  }
  function go() {
    if(pending==null||!Number.isFinite(video.duration)) return;
    const i=pending; pending=null;
    video.currentTime=timeAt(i+.1);
  }
  function seek(i) {
    i=Math.max(0,Math.min(api.count-1,Math.round(i)));
    // Seeking preserves the browser's playback state, including repeated scrubs.
    if(video.paused)suspended.add(video);
    if(!video.src) setVideoSource(video, video.dataset.src);
    video.preload='auto';
    pending=i;
    update(i);
    go();
  }
  function setClip(key,poster,n=api.count,keep=false) {
    const index=keep?api.index:0,paused=keep&&video.paused;
    api.count=n;
    pending=keep?index:null;
    if(keep)video.preload='auto';
    video.dataset.poster=poster;
    video.dataset.src='media/'+key+'.mp4';
    if(paused) suspended.add(video); else suspended.delete(video);
    if(id==='routes-video'){
      // Replace all three stale frames together while the new clip buffers.
      for(const b of cells){
        const tile=b.querySelector('canvas');
        tile.getContext('2d').clearRect(0,0,tile.width,tile.height);
      }
      showPoster();
    }else video.poster=poster;
    if(visibleVideos.has(video)||video.src||keep) {
      setVideoSource(video, video.dataset.src);
      if(!paused && visibleVideos.has(video)) playInline(video);
    }
    update(index); playState();
  }
  play.onclick=()=>{
    if(!video.src) setVideoSource(video, video.dataset.src);
    if(video.paused){suspended.delete(video);video.play().catch(()=>{});}
    else {suspended.add(video);video.pause()}
  };
  slider.oninput=()=>seek(+slider.value);
  slider.onkeydown=e=>{
    const delta={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1}[e.key];
    if(delta){e.preventDefault();seek(api.index+delta)}
  };
  bar.addEventListener('click',e=>{
    const cue=e.target.closest('[data-frame]');
    if(cue)seek(+cue.dataset.frame);
  });
  video.addEventListener('loadedmetadata',go);
  video.addEventListener('loadeddata',()=>sync(video.currentTime,true));
  video.addEventListener('seeked',()=>sync(video.currentTime,true));
  for(const event of ['play','pause','emptied'])video.addEventListener(event,playState);
  if(video.requestVideoFrameCallback) {
    const frame=(_,m)=>{sync(m.mediaTime); video.requestVideoFrameCallback(frame)};
    video.requestVideoFrameCallback(frame);
  } else video.addEventListener('timeupdate',()=>sync(video.currentTime));
  if(!cells.length){
    video.onclick=play.onclick;
    video.tabIndex=0;
    video.onkeydown=e=>{
      if(e.key===' '||e.key==='Enter'){e.preventDefault();play.click()}
    };
  }
  const prepare=new IntersectionObserver(([e])=>{
    if(!e.isIntersecting) return;
    prepare.disconnect();
    if(!video.dataset.poster) return;
    showPoster();
  },{rootMargin:id==='path-video'||id==='routes-video'?'115px':'350px'});
  prepare.observe(video);
  update(0);
  return api;
}

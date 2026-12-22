'use strict';
// OpenCV camera-to-world matrices are stored as three rows, followed by fx, fy, cx, cy.
const amber = '#ff9d56',
  green = '#5ee6ad';
const point = (p) => [p[3], p[7], p[11]];
const range = (vals) => [Math.min(...vals), Math.max(...vals)];
const dot3 = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
// Film observers use absolute yaw and pitch in radians. Zoom accounts for the
// responsive panel. Room and tiger also supply their own horizontal basis.
const sceneZoom={c04:1.29,a02:1.4,a05:1.32,a03:1.34,c03:1.27,c05:1.42,c02:1.4,
  a04:1.18,c06:1.2,c07:1.24,c01:1.24,garden:1.42,bt6:.74,bt3:.73,drive1:.83,
  tiger:.9,room:.83,portal:.86};
function originalPose(key){
  const [yaw,pitch]=filmViews[key];
  return [yaw,pitch,sceneZoom[key]??1,0,0];
}
// Store the translation as fractions of the panel, so one setting fits both
// desktop and mobile. Only the observer moves. Scene cameras stay unchanged.
function filmView(key){
  if(key==='bt7')key='bt6';
  const [yaw,pitch,zoom,x,y]=initialViews[key]??originalPose(key);
  return [yaw,pitch,zoom,filmViews[key][3],x,y];
}
function line(ctx, pts, color, width = 1, close = false) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  if (close) ctx.closePath();
  ctx.stroke();
}
function dot(ctx, [x, y], r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fill();
}
function createMap(id,reset,initial,paint,select) {
  const canvas=$(id), ctx=canvas.getContext('2d');
  let [yaw,pitch,zoom=1,,panX=0,panY=0]=initial;
  let drag=null, pinch=null, hotspots=[],cache,scheduled=0,settle=0,quick=false;
  const pointers=new Map();
  let locked=false;
  function lock(value){
    locked=value;
    canvas.inert=controls.inert=value;
    canvas.tabIndex=value?-1:0;
    for(const control of controls.querySelectorAll('button'))control.disabled=value;
    if(!value)return;
    for(const id of pointers.keys())if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
    pointers.clear();
    drag=pinch=null;
    clearTimeout(settle);
    cancelAnimationFrame(scheduled);
    scheduled=0;quick=false;cache=null;
  }
  function draw(){
    const width=canvas.clientWidth,height=canvas.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
    if(!width||!height)return;
    if(canvas.width!==Math.round(width*dpr)||canvas.height!==Math.round(height*dpr)){
      canvas.width=Math.round(width*dpr);
      canvas.height=Math.round(height*dpr);
    }
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,width,height);
    const c=Math.cos(yaw),s=Math.sin(yaw),b=Math.cos(pitch),a=Math.sin(pitch);
    const basis=initial[3];
    const rotate=p=>{
      const [x,y,z]=basis?[dot3(basis[0],p),dot3(basis[1],p),dot3(basis[2],p)]:p;
      return [c*x+s*z,s*a*x+b*y-c*a*z,-s*b*x+a*y+c*b*z];
    };
    const key=[yaw,pitch,zoom,panX,panY,width,height,dpr,quick].join('/');
    if(cache?.viewKey!==key)cache={viewKey:key};
    ctx.save();
    hotspots=paint({ctx,width,height,rotate,cache,zoom,quick,yaw,pitch,panX:panX*width,panY:panY*height});
    ctx.restore();
  }
  function motion(){
    quick=true;
    if(!scheduled)scheduled=requestAnimationFrame(()=>{scheduled=0;draw()});
    clearTimeout(settle);
    settle=setTimeout(()=>{quick=false;draw()},115);
  }
  function resetView(saved){
    if(saved)[yaw,pitch,zoom,panX,panY]=saved;
    else [yaw,pitch,zoom=1,,panX=0,panY=0]=initial;
    quick=false;cache=null;
    draw();
  }
  function magnify(next,x=0,y=0){
    const old=zoom;
    zoom=clamp(next,.55,3.25);
    x/=canvas.clientWidth||1;y/=canvas.clientHeight||1;
    panX=x+(panX-x)*zoom/old;panY=y+(panY-y)*zoom/old;
    motion();
  }
  const button=$(reset);
  const controls=document.createElement('div');
  controls.className='view-tools';
  button.before(controls);
  for(const direction of [-1,1]){
    const scale=document.createElement('button');
    scale.textContent=direction<0?'−':'+';
    scale.title=direction<0?'Zoom Out':'Zoom In';
    scale.setAttribute('aria-label',scale.title);
    scale.onclick=()=>magnify(zoom*1.24**direction);
    controls.append(scale);
  }
  controls.append(button);
  button.innerHTML=icon('reset');
  button.setAttribute('aria-label','Reset View');
  button.onclick=()=>resetView();
  canvas.tabIndex=0;
  if (!canvas.hasAttribute('aria-label')) canvas.setAttribute('aria-label','3D Camera Positions');
  canvas.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight ArrowUp ArrowDown Plus - 0');
  const distance=()=>{
    const [a,b]=pointers.values();
    return Math.hypot(a.x-b.x,a.y-b.y);
  };
  function nearest(e){
    if(!select)return;
    const rect=canvas.getBoundingClientRect();
    const x=e.clientX-rect.left,y=e.clientY-rect.top;
    let best=Infinity,index=-1;
    hotspots.forEach(([a,b,hit],i)=>{
      if(typeof hit==='function'&&!hit(x,y))return;
      const d=(a-x)**2+(b-y)**2;
      if(d<best){best=d;index=i}
    });
    if(index>=0)select(index);
  }
  canvas.onpointerdown=e=>{
    if(locked||e.button!==0)return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointers.size===1){
      drag={x:e.clientX,y:e.clientY,yaw,pitch,panX,panY,shift:e.shiftKey,moved:false};
    }else if(pointers.size===2){
      drag=null;pinch={distance:Math.max(1,distance()),zoom};
    }
  };
  canvas.onpointermove=e=>{
    if(locked)return;
    if(!pointers.has(e.pointerId)){
      if(!pointers.size&&e.pointerType!=='touch'&&!e.buttons)nearest(e);
      return;
    }
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pinch&&pointers.size>=2){magnify(pinch.zoom*distance()/pinch.distance);return}
    if(!drag)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!drag.moved&&Math.hypot(dx,dy)<4)return;
    drag.moved=true;
    if(drag.shift){
      panX=drag.panX+dx/canvas.clientWidth;panY=drag.panY+dy/canvas.clientHeight;
    }else{
      yaw=drag.yaw+dx*.012;
      pitch=clamp(drag.pitch+dy*.01,-1.53,1.53);
    }
    motion();
  };
  function release(e){
    if(!pointers.delete(e.pointerId))return;
    if(e.type==='pointerup'&&drag&&!drag.moved)nearest(e);
    if(pointers.size<2)pinch=null;
    drag=null;
  }
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=release;
  canvas.addEventListener('wheel',e=>{
    // Allow ordinary page scrolling even when a large scene fills the phone.
    if(locked||!e.ctrlKey&&!e.metaKey&&!e.shiftKey)return;
    e.preventDefault();
    const rect=canvas.getBoundingClientRect();
    magnify(zoom*Math.exp(-e.deltaY*.004),e.clientX-rect.left-rect.width/2,e.clientY-rect.top-rect.height/2);
  },{passive:false});
  canvas.onkeydown=e=>{
    if(locked)return;
    if(e.key==='0')return resetView();
    if(['+','=','-'].includes(e.key))return magnify(zoom*(e.key==='-'?1/1.24:1.24));
    const turn={ArrowLeft:[-.15,0],ArrowRight:[.15,0],ArrowUp:[0,-.12],ArrowDown:[0,.12]}[e.key];
    if(turn){
      e.preventDefault();
      yaw+=turn[0];pitch=clamp(pitch+turn[1],-1.53,1.53);
      motion();
    }
  };
  new ResizeObserver(draw).observe(canvas);
  return {draw,lock,
    pose:()=>[yaw,pitch,zoom,panX,panY],
    reset(view=initial,saved){initial=view;resetView(saved)},refresh(){cache=null;draw()}};
}
// FPV uses the supplied camera poses only. Cache projected frustums for
// each observer angle, then advance the texture and line with the video.
const flightVideo=$('flight-video'), flightTime=timelines['flight-video'];
let flight,flightVisible=false;
// Same endpoint-inclusive nearest-neighbour sampling as the 4 s film shot.
// Keep the path and reference indices in their original camera coordinates.
function flightSourceIndex(frame){
  const progress=frame/(flightTime.count-1);
  return Math.round(progress*(flight.poses.length-1));
}
function drawFlight({ctx,width,height,rotate,zoom,cache,panX,panY}){
  if(!flight)return [];
  const {poses,refs,images}=flight;
  if(!cache.path){
    const positions=poses.map(p=>rotate(point(p)));
    const [x0,x1]=range(positions.map(p=>p[0]));
    const [y0,y1]=range(positions.map(p=>p[1]));
    const radius=Math.min(width*.11,height*.18)*Math.sqrt(3/refs.length);
    const margin=radius*1.22+8;
    const h=height-34;
    const scale=zoom*Math.min((width-2*margin)/Math.max(x1-x0,1e-8),
                              (h-2*margin)/Math.max(y1-y0,1e-8));
    const project=xyz=>{
      const [x,y]=rotate(xyz);
      return [width/2+panX+scale*(x-(x0+x1)/2),h/2+panY+scale*(y-(y0+y1)/2)];
    };
    const shape=(p,factor)=>{
      const extent=Math.hypot(1,Math.max(p[14],832-p[14])/p[12],Math.max(p[15],480-p[15])/p[13]);
      return frustum(project,p,radius*factor*zoom/(extent*scale));
    };
    cache.fixed=refs.map(i=>shape(poses[i],1));
    cache.targets=poses.map(p=>shape(p,1.22));
    cache.path=cache.targets.map(f=>f[0]);
  }
  const frame=flight.sourceIndex;
  line(ctx,cache.path,'#e1e8edb8',1.8);
  line(ctx,cache.path.slice(0,frame+1),amber,2.5);
  cache.fixed.forEach((shape,i)=>cone(ctx,shape,green,1.4,images?.[i]));
  cone(ctx,cache.targets[frame],amber,2.2,flightVideo);
  return [];
}
const flightMap=createMap('flight-map','flight-reset',flightClips[0].view,drawFlight);
flightTime.update=(i,force)=>{
  // The counter advances at 60 Hz. The frustum only moves on a new source view.
  const index=flightSourceIndex(i);
  if(!force&&flight.sourceIndex===index)return;
  flight.sourceIndex=index;
  flightMap.draw();
};
function loadFlightRefs(){
  flight.images??=flight.refs.map((_,j)=>pic('posters/'+flight.id+'-'+j+'.webp',flightMap.draw));
}
function chooseFlight(i) {
  const {id, title, shot, fps, frames, view}=flightClips[i];
  flight=flights.find(f=>f.id===id);
  if(flightVisible)loadFlightRefs();
  pressed($('flight-options'),i);
  flightVideo.setAttribute('aria-label',title+' · '+shot);
  flightTime.fps=fps[0]/fps[1];
  flightTime.setClip(id,'posters/'+id+'.webp',frames);
  flightMap.reset(view);
  flightVideo.dispatchEvent(new CustomEvent('flightchange',{detail:{id,index:i}}));
}
$('flight-options').style.setProperty('--count',flightClips.length);
for(const [i,{id,title,shot}] of flightClips.entries()){
  const b=document.createElement('button');
  b.innerHTML='<img loading="lazy" src="posters/'+id+'.webp" alt="">';
  b.setAttribute('aria-label',title+' · '+shot);
  b.onclick=()=>chooseFlight(i);
  $('flight-options').append(b);
}
chooseFlight(0);
nearby($('flight-map'),()=>{flightVisible=true;loadFlightRefs()});

function nearby(element,callback,margin=350,threshold=0){
  const observer=new IntersectionObserver(([e])=>{
    if(e.isIntersecting && e.intersectionRatio>=threshold){observer.disconnect();callback()}
  },{rootMargin:margin+'px',threshold});
  observer.observe(element);
}
const warmPictures=new Map();
function warmPicture(src){
  if(warmPictures.has(src))return;
  const img=new Image();
  img.fetchPriority='low';
  img.onerror=()=>warmPictures.delete(src);
  warmPictures.set(src,img);
  img.src=src;
}
function pic(src,done){
  const warm=warmPictures.get(src);
  if(warm){
    if(done&&!warm.complete)warm.addEventListener('load',done,{once:true});
    return warm;
  }
  const img=new Image();
  if(done) img.onload=done;
  img.src=src;
  return img;
}
function cone(ctx,points,color,width,texture,tileIndex){
  const [origin,...corners]=points;
  const [a,b,,d]=corners;
  const w=texture?.videoWidth||texture?.naturalWidth||texture?.width;
  const h=texture?.videoHeight||texture?.naturalHeight||texture?.height;
  if(w && h && (!(texture instanceof HTMLVideoElement)||texture.readyState>=2)){
    ctx.save();
    ctx.transform((b[0]-a[0])/w,(b[1]-a[1])/w,(d[0]-a[0])/h,(d[1]-a[1])/h,...a);
    if(tileIndex == null) ctx.drawImage(texture,0,0,w,h);
    else {
      const col=orbitData.columns;
      ctx.globalAlpha=.76;
      ctx.drawImage(texture,tileIndex%col*208,Math.floor(tileIndex/col)*120,208,120,0,0,w,h);
    }
    ctx.restore();
  }
  line(ctx,corners,color,width,true);
  corners.forEach(c=>line(ctx,[origin,c],color,width*.8));
  dot(ctx,origin,width*1.8,color);
}
function frustum(project,p,size,square=false){
  const base=point(p);
  return [project(base),...[[0,0],[1,0],[1,1],[0,1]].map(([x,y])=>{
    const u=(x*(square?512:832)-p[14])/p[12],v=(y*(square?512:480)-p[15])/p[13];
    return project(base.map((c,i)=>c+size*(p[i*4]*u+p[i*4+1]*v+p[i*4+2])));
  })];
}

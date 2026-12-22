'use strict';
// Camera data is loaded on demand, including when the site is opened directly from disk.
const spaceRequests=new Map();
window.wvSpace=(key,data)=>spaceRequests.get(key).resolve(data);
function loadSpace(key,url=key+'-space.js'){
  if(!spaceRequests.has(key)){
    const script=document.createElement('script');
    let resolve;
    const promise=new Promise(done=>{resolve=done});
    spaceRequests.set(key,{promise,resolve});
    script.src='assets/'+url;
    script.onerror=()=>{spaceRequests.delete(key);resolve(null)};
    document.head.append(script);
  }
  return spaceRequests.get(key).promise;
}
// Reproject geometry only when the observer moves. Video playback redraws the
// textured frustum and trajectory on the cached image of the scene.
function baseLayer({ctx,width,height,rotate,cache,zoom,quick,panX,panY},data,viewer,framing,inset=1){
  if(cache.scene===data)return viewer.show(cache);
  const {poses,angles,refs=[]}=data;
  const points=(framing||poses.concat(refs).map(point)).map(rotate);
  const [x1,x2]=range(points.map(p=>p[0]));
  const [y1,y2]=range(points.map(p=>p[1]));
  const scale=zoom*Math.min((width-76*inset)/Math.max(.8,x2-x1),(height-104*inset)/Math.max(angles ? .98 : .68,y2-y1));
  const project=v=>{
    const [x,y,z]=rotate(v);
    return [width/2+panX+scale*(x-(x1+x2)/2),height/2+panY+scale*(y-(y1+y2)/2),z];
  };
  const xy=poses.map(p=>project(point(p)));
  const cols=[[1,0,0],[0,1,0],[0,0,1]].map(rotate);
  const [ex,ey,ez]=[0,1,2].map(i=>cols.map(v=>v[i]));
  const [px,py]=project([0,0,0]);
  const view={ex,ey,ez,x:px,y:py,units:scale,width,height,dpr:devicePixelRatio,quick};
  const pose=[...ex,...ey,px,py,scale,width,height,view.dpr].join('/');
  return viewer.show(Object.assign(cache,{view,scale,project,xy,scene:data,pose}));
}

const orbitKeys=['orb1','orb4','orb3'];
let chosen=0,objectKey='',orbitData,angleSheet,reference,orbitViewer,orbitRevision=0;
const preview=$('angle-preview');
const fullViews=new Map();
function paintOrbit(args){
  if(!orbitData)return [];
  const layer=baseLayer(args,orbitData,orbitViewer);
  if(!layer)return [];
  const {ctx}=args,{xy,project,scale}=layer;
  const poses=orbitData.poses,unit=Math.min(1,args.width/485);
  // Only the small frustum textures use the contact sheet.
  const size=Math.min(13,args.width*.024)/scale;
  for(let i=1;i<poses.length;i++){
    if(i!==chosen)cone(ctx,frustum(project,poses[i],size),'#d6e4edaa',.77,angleSheet,i-1);
  }
  cone(ctx,frustum(project,poses[0],unit*38/scale),green,1.6,reference);
  if(chosen>0){
    cone(ctx,frustum(project,poses[chosen],unit*31/scale),amber,2.2,preview);
    const [x,y]=xy[chosen];
    ctx.beginPath();ctx.arc(x,y,8,0,Math.PI*2);ctx.lineWidth=2;ctx.strokeStyle=amber;ctx.stroke();
  }
  return xy.slice(1);
}
const orbitMap=createMap('orbit','orbit-reset',filmView(orbitKeys[0]),paintOrbit,i=>chooseAngle(i+1));
function fullAngle(i,low=false){
  const url='posters/'+objectKey+'/'+i+'.jpg';
  let entry=fullViews.get(url);
  if(!entry){
    const img=new Image();
    img.decoding='async';img.fetchPriority=low?'low':'high';
    img.src=url;
    entry={img,ready:img.decode().then(()=>img).catch(()=>{fullViews.delete(url);return null})};
  }else if(!low)entry.img.fetchPriority='high';
  fullViews.delete(url);fullViews.set(url,entry);
  if(fullViews.size>14)fullViews.delete(fullViews.keys().next().value);
  return entry.ready;
}
let angleRequest=0,angleTask=0,warmTimer=0;
function chooseAngle(i){
  if(!orbitData||i===angleRequest)return;
  angleRequest=i;
  const rev=orbitRevision;
  cancelAnimationFrame(angleTask);clearTimeout(warmTimer);
  angleTask=requestAnimationFrame(async()=>{
    const img=await fullAngle(i);
    if(i!==angleRequest||rev!==orbitRevision)return;
    if(!img){angleRequest=0;return}
    const [elev,az]=orbitData.angles[i-1];
    preview.getContext('2d').drawImage(img,0,0,preview.width,preview.height);
    preview.setAttribute('aria-label',elev+'° elevation, '+az+'° azimuth');
    preview.dataset.view=objectKey+'/'+i;
    chosen=i;
    orbitMap.draw();
    warmTimer=setTimeout(()=>{
      if(rev!==orbitRevision||i!==angleRequest)return;
      const center=point(orbitData.poses[i]);
      const distance=p=>Math.hypot(...point(p).map((x,j)=>x-center[j]));
      const nearby=orbitData.poses.slice(1).map((p,j)=>[distance(p),j+1]).sort((a,b)=>a[0]-b[0]);
      for(const [,k] of nearby.slice(1,5))fullAngle(k,true);
    },90);
  });
}
async function chooseObject(i){
  const rev=++orbitRevision,key=objectKey=orbitKeys[i];
  clearTimeout(warmTimer);cancelAnimationFrame(angleTask);
  angleRequest=chosen=0;orbitData=null;
  orbitViewer??=createWorldViewer($('orbit'),orbitMap);
  const loading=orbitViewer.load(key,()=>chooseObject(i));
  orbitMap.reset();
  reference=pic('posters/'+key+'/0.jpg',orbitMap.draw);
  angleSheet=pic('posters/'+key+'/sheet.jpg',orbitMap.draw);
  const first=[17,18,29][i];
  const image=fullAngle(first);
  const img=await image;
  if(rev!==orbitRevision)return;
  if(img){
    preview.getContext('2d').drawImage(img,0,0,preview.width,preview.height);
    preview.dataset.view=key+'/'+first;
  }
  const model=await loading;
  if(!model||rev!==orbitRevision)return;
  orbitData=model;
  chooseAngle(first);
  orbitMap.reset(filmView(key));
}
bindTabs('objects',chooseObject);
nearby($('orbit'),()=>{if(!objectKey)chooseObject(0)},0,.25);

function movingMap(id,playerId,initial){
  const timeline=timelines[playerId], video=$(playerId);
  const multi=id==='multi-map';
  // The video drives the frustum. Map gestures only move the view.
  const routeTiles=multi?all('#routes-demo [data-cell] canvas'):[];
  let data,key,refs,viewer,framing,request=0;
  function paint(args){
    if(!data)return [];
    // Scale the gutters and frustums down together on small screens.
    const layer=baseLayer(args,data,viewer,framing,Math.min(1,args.height/335));
    if(!layer)return [];
    const {ctx}=args,{xy,project,scale}=layer;
    const images=data.refs||[data.poses[0]];
    const unit=Math.min(1,args.width/485)/scale;
    images.forEach((p,i)=>cone(ctx,frustum(project,p,28*unit,multi),green,1.65,refs[i]));
    const n=timeline.count, frame=timeline.index;

    for(let track=0;track<(multi?3:1);track++){
      const order=key==='c07'?[1,2,0]:[0,1,2];
      const start=multi?1+order[track]*n:0;
      const path=xy.slice(start,start+n),color=[amber,'#79c5ff','#c39bff'][track];

      line(ctx,path,'#020408aa',4.5);
      line(ctx,path,'#ffffffaa',1.6);
      line(ctx,path.slice(0,frame+1),color,2.6);
      for(let i=0;i<n;i+=5)dot(ctx,path[i],1.65,color);
      const p=data.poses[start+frame];
      if(!p)continue;
      const shape=frustum(project,p,33*unit,multi);
      const texture=multi?routeTiles[track]:video;
      cone(ctx,shape,color,2,texture);
    }
    return [];
  }
  const map=createMap(id,id+'-reset',filmView(initial),paint);
  timeline.update=map.draw;
  async function change(name){
    const token=++request;
    key=name;data=null;
    viewer??=createWorldViewer($(id),map);
    const loading=viewer.load(name,()=>change(name));
    map.reset();
    const loaded=await loading;
    if(token!==request||!loaded)return;
    data=loaded;
    refs=loaded.refs?loaded.refs.map((_,i)=>pic('posters/garden-'+i+'.jpg',map.draw)):[pic('posters/'+name+'-input.jpg',map.draw)];
    // Include the bulk of the reconstruction as well as all camera positions.
    // The eight corners are cheap to reproject while the observer rotates.
    framing=data.poses.concat(data.refs||[]).map(point);
    const [xs,ys,zs]=gsPreviews[key].bounds;
    for(const x of xs)for(const y of ys)for(const z of zs)framing.push([x,y,z]);
    map.reset(filmView(key));
  }
  // Don't fetch the first model just because the film is visible on a phone.
  nearby($(id),()=>{if(!key)change(initial)},0,.30);
  return change;
}
const singleScene=movingMap('path-map','path-video','c04');
const multiScene=movingMap('multi-map','routes-video','c06');
movingMap('garden-map','garden-video','garden');
scenesByPath.forEach(([key,name,n],i)=>stripButton('paths',key+'-input',name,()=>{
  pressed($('paths'),i);
  singleScene(key);
  timelines['path-video'].setClip(key,'posters/'+key+'-input.jpg',n);
}));
pressed($('paths'),0);
const initialScene=viewerOptions.get('case');
const initialIndex=scenesByPath.findIndex(([key])=>key===initialScene);
if(initialIndex>0&&(!location.hash||location.hash==='#continuous'))$('paths').children[initialIndex].click();
bindTabs('routes',(_,button)=>{
  const key=button.dataset.route;
  multiScene(key);
  const clip=key==='c07'?'dock':key;
  timelines['routes-video'].setClip(clip,'posters/'+clip+'.jpg');
});

// These views use the original camera centres and their four world-space rays.
// The live splats and the interactive camera layer share one orthographic view.
// A projected camera is the union of its four triangular sides. Use the
// actual projected size so that empty space never selects a distant camera.
function cameraHit([ox,oy],corners){
  return (x,y)=>{
    if(Math.hypot(x-ox,y-oy)<=5)return true;
    const side=([a,b],[c,d])=>(c-a)*(y-b)-(d-b)*(x-a);
    return corners.some((a,i)=>{
      const b=corners[(i+1)%corners.length];
      const u=side([ox,oy],a),v=side(a,b),w=side(b,[ox,oy]);
      return Math.abs(u+v+w)>.01&&((u>=0&&v>=0&&w>=0)||(u<=0&&v<=0&&w<=0));
    });
  };
}
function stageMap(id,data,refs,videoId,select){
  const area=$(id), canvas=area.querySelector('canvas'),poster=area.querySelector('img');
  const timeline=timelines[videoId],anchor=id==='anchor-space',prior=id==='prior-space';
  // Keep shared cameras in the same place even when the route is hidden.
  const framingCameras=data.ref.concat(data.route);
  const keyForView=()=>prior?priors[all('#methods button').findIndex(b=>b.getAttribute('aria-pressed')==='true')]:
    id==='travel-space'?'portal':'room';
  const backing=document.createElement('canvas');
  backing.className='geometry';
  backing.setAttribute('aria-hidden','true');
  canvas.before(backing);
  canvas.id=id+'-map';

  const footer=document.createElement('div');
  footer.className='map-foot';
  footer.innerHTML='<button id="'+id+'-reset" aria-label="Reset View"></button>';
  area.append(footer);
  let current=0,active='',source=null,viewer;
  function showOriginal(cache){
    const {view:v,key,scene}=cache;
    if(!cache.painted){
      const detail=key==='colmap'?1:v.quick ? .78:Math.min(v.dpr*1.35,2);
      const w=Math.min(v.quick?455:1120,Math.round(v.width*detail));
      const factor=w/v.width;
      backing.width=w;backing.height=Math.round(factor*v.height);
      paintGaussians(backing,scene,{...v,key,scale:v.units*factor,px:v.x*factor,py:v.y*factor});
      cache.painted=true;
      backing.hidden=false;
      area.dataset.renderer=key==='colmap'?'COLMAP':'canvas';
      area.dataset.quality=v.quick?'moving':'full';
    }
    return cache;
  }
  function paint({ctx,width,height,rotate,cache,zoom,quick,panX,panY}){
    const key=keyForView();
    if(!cache.project||cache.scene!==source||cache.key!==key){
      const columns=[[1,0,0],[0,1,0],[0,0,1]].map(rotate);
      const [ex,ey,ez]=[0,1,2].map(j=>columns.map(col=>col[j]));
      // Fit the active route as the scene turns. Intentional user zoom is applied last.
      const [x1,x2]=range(framingCameras.map(([v])=>dot3(v,ex)));
      const [y1,y2]=range(framingCameras.map(([v])=>dot3(v,ey)));
      const margin=Math.min(width*.07,40);
      const fit=Math.min(width*data.scale*(prior ? .88 : 1),(width-2*margin)/(x2-x1),(height-2*margin-31)/(y2-y1));
      const scale=fit*zoom;
      const ox=clamp(width/2-fit*dot3(ex,data.pivot),margin-fit*x1,width-margin-fit*x2);
      const oy=clamp(height/2-fit*dot3(ey,data.pivot),margin-fit*y1,height-margin-31-fit*y2);
      const px=width/2+panX+(ox-width/2)*zoom,py=height/2+panY+(oy-height/2)*zoom;
      const project=p=>[px+scale*dot3(p,ex),py+scale*dot3(p,ey)];
      const shape=([origin,...rays])=>{
        const corners=rays.map(r=>[dot3(r,ex),dot3(r,ey)]);
        const extent=Math.max(...corners.map(r=>Math.hypot(...r)),.001);
        return [project(origin),...corners.map(([u,v])=>[u/extent,v/extent])];
      };
      const references=data.ref.map(shape), route=data.route.map(shape);
      const path=route.map(c=>c[0]);
      const view={ex,ey,ez,x:px,y:py,units:scale,width,height,dpr:devicePixelRatio,quick};
      const pose=[...ex,...ey,px,py,scale,width,height,view.dpr].join('/');
      Object.assign(cache,{references,route,path,project,scene:source,key,view,pose,painted:false});
    }
    let shown=cache;
    if(source&&key===active){
      shown=viewer.show(cache)||cache;
      if(area.dataset.quality)poster.hidden=true;
    }
    const {route,path,references}=shown;
    const hot=[];
    const pose=([origin,...rays],size,color,texture,stroke,targetIndex)=>{
      const corners=rays.map(([x,y])=>[origin[0]+x*size,origin[1]+y*size]);
      cone(ctx,[origin,...corners],color,stroke,texture);
      if(targetIndex>=0)hot[targetIndex]=[...origin,cameraHit(origin,corners)];
    };
    const base=Math.min(51,Math.max(29,width*.085))*(data===stages.room ? .8 : 1);
    if(!anchor){
      line(ctx,path,'#02040891',4);
      line(ctx,path,'#f7f5e2d0',1.7);
      line(ctx,path.slice(0,current+1),amber,2.35);
    }
    references.forEach((cam,j)=>{
      const target=anchor&&j>=4;
      if(!target||j-4!==current)pose(cam,base*.8,target?'#ffc490d9':green,refs[j],1.3,target?j-4:-1);
    });
    const activeCamera=anchor?references[4+current]:route[current];
    const texture=anchor?refs[4+current]:prior||videoId==='memory-video'
      ?area.closest('section').querySelector(prior?'canvas[data-cell="1"]':'[data-cell="0"] canvas'):$(videoId);
    pose(activeCamera,base*1.2,amber,texture,2.05,anchor?current:-1);
    return anchor?hot:path;
  }
  const initial=filmView(prior?'tiger':data===stages.room?'room':'portal');
  const map=createMap(canvas.id,id+'-reset',initial,paint,select);
  async function load(){
    const key=keyForView();
    if(active===key)return;
    active=key;source=null;
    for(const img of refs){
      if(img.dataset.src&&!img.src)img.src=img.dataset.src;
      img.loading='eager';
    }
    viewer??=createWorldViewer(canvas,map,{clear(){backing.hidden=true},show:showOriginal});
    poster.hidden=false;backing.hidden=true;
    const result=await viewer.load(key,()=>{active='';load()});
    if(active!==key||!result)return;
    source=result;
    map.refresh();
  }
  nearby(area,load,0,.25);
  canvas.addEventListener('pointerenter',load);
  for(const r of refs)r.addEventListener('load',map.draw);
  function draw(i=current){
    current=i;
    if(active&&keyForView()!==active)load();
    map.draw();
  }
  draw();
  return draw;
}
// Reference images are still projected into their original camera frustums.
function sceneReferences(names){
  return names.map(name=>{
    const img=new Image();
    img.decoding='async';
    img.dataset.src='posters/'+name+'.jpg';
    return img;
  });
}
const referenceKeys=['R00','R10','R13','R08'];
const roomRefs=sceneReferences(referenceKeys);
for(const [row,names] of [['reference-views',referenceKeys],['anchors',targetKeys]]){
  for(const [index,name] of names.entries()){
    const image=new Image();
    image.loading='lazy';
    image.src='posters/'+name+'.jpg';
    image.alt=(row==='anchors'?'Generated Anchor ':'Reference View ')+(index+1);
    $(row).append(image);
  }
}
targetKeys.forEach((name,i)=>{
  const button=stripButton('targets',name,name,()=>selectTarget(i));
  button.onpointerenter=e=>{if(e.pointerType!=='touch'&&!e.buttons)selectTarget(i)};
});
const roomPictures=roomRefs.concat(all('#targets img'));
const drawTarget=stageMap('anchor-space',stages.room,roomPictures,null,selectTarget);
const comparison=$('target-pair'),wipe=comparison.parentNode.querySelector('.split-range');
const targetPairs=new Map();
let requestedTarget=-1,visiblePair=null;
function loadTargetPair(i){
  if(!targetPairs.has(i)){
    const pair=Promise.all(['-gs',''].map(async suffix=>{
      const src='posters/'+targetKeys[i]+suffix+'.jpg';
      warmPicture(src);
      const img=pic(src);
      await img.decode();
      return img;
    }));
    targetPairs.set(i,pair);
    pair.catch(()=>targetPairs.delete(i));
  }
  return targetPairs.get(i);
}
function paintComparison(){
  if(!visiblePair)return;
  const [raw,generated]=visiblePair,ctx=comparison.getContext('2d');
  const {width,height}=comparison,edge=Math.round(width*wipe.value/100);
  ctx.drawImage(generated,0,0,width,height);
  if(edge)ctx.drawImage(raw,0,0,edge,height,0,0,edge,height);
}
async function selectTarget(i){
  if(requestedTarget===i)return;
  requestedTarget=i;
  // Keep the last complete comparison visible until both new images decode.
  // An older request finishing late must never change either half of the wipe.
  try{
    const pair=await loadTargetPair(i);
    if(requestedTarget!==i)return;
    visiblePair=pair;
    paintComparison();
    comparison.dataset.target=targetKeys[i];
    pressed($('targets'),i);
    drawTarget(i);
  }catch(error){
    if(requestedTarget===i)requestedTarget=-1;
    console.warn('Could not display target',targetKeys[i],error);
  }
}
wipe.addEventListener('input',paintComparison);
nearby(comparison,()=>{
  if(requestedTarget<0)selectTarget(0);
  targetKeys.forEach((_,i)=>loadTargetPair(i));
});
const drawAR=stageMap('ar-space',stages.room,roomPictures,'ar-video');
const loopSegments=all('#long .loop-segments button');
let currentLoop=0;
timelines['ar-video'].update=i=>{
  const loop=Math.floor(i/401);
  if(currentLoop!==loop){
    loopSegments[currentLoop].removeAttribute('aria-current');
    loopSegments[loop].setAttribute('aria-current','step');
    currentLoop=loop;
  }
  drawAR(i%401);
};
const tigerRefs=sceneReferences(['tiger-0','tiger-1','tiger-2']);
timelines['prior-video'].update=stageMap('prior-space',stages.tiger,tigerRefs,'prior-video');
bindTabs('methods',i=>{
  document.querySelector('#priors .demo-input').textContent=i?'Diverse 3D Priors':'Sparse-View 3DGS';
  titleRailLink(document.querySelector('.chapter-list a[href="#priors"]'));
  const key=priors[i];
  $('prior-space').firstChild.src='posters/'+key+'.webp';
  timelines['prior-video'].setClip('prior-'+key,'posters/prior-'+key+'.jpg',39,true);
});
const landmarks=[0,20,39,51];
['Suzhou','Kyoto','Oculus','Solar Ring'].forEach((name,i)=>stripButton('landmarks','portals-'+i,name,()=>timelines['travel-video'].seek(landmarks[i])));
const traversal={...stages.portals,route:stages.portals.route.slice(0,timelines['travel-video'].count)};
const drawTravel=stageMap('travel-space',traversal,all('#landmarks img'),'travel-video');
timelines['travel-video'].update=i=>{drawTravel(i);pressed($('landmarks'),landmarks.filter(n=>n<=i).length-1)};
timelines['travel-video'].update(0);

// Keep the hidden reconstruction ready at the same user-adjusted view.
let kitchenPose;
function syncKitchen(map){
  const pose=map.pose();
  if(kitchenPose&&pose.every((v,i)=>v===kitchenPose[i]))return;
  kitchenPose=pose;
  for(const orbit of activeClip.orbits){
    if(orbit.map!==map)orbit.map.reset(undefined,pose);
  }
}
// Use one real camera pose per generated frame and hold the end poses during live action.
function motionView(id,key,offset){
  const drive=key==='drive1', video=$(drive?'drive-video':'action-video');
  const timeline=timelines[video.id],canvas=$(id);
  const cells=drive?all('#drive [data-cell] canvas'):[];
  const kitchen=key==='bt6'||key==='bt7';
  let scene,viewer,images,framing;
  function paint(args){
    if(!scene)return [];
    if(kitchen&&!args.quick&&activeOrbit?.map===map)syncKitchen(map);
    const layer=baseLayer(args,scene,viewer,framing);
    if(!layer)return [];
    const {ctx,width}=args, {project,xy,scale}=layer;
    const poseList=scene.poses,idx=timeline.index;
    const step=drive?idx:clamp(idx-offset,0,poseList.length-1);
    const path=drive?xy.filter((_,i)=>i%6===2):xy;
    line(ctx,path,'#020408aa',4.5);
    line(ctx,path,'#ffffffad',1.8);
    line(ctx,path.slice(0,step+1),amber,2.5);
    const size=Math.min(32,width*.065)/scale;
    scene.refs.forEach((cam,i)=>cone(ctx,frustum(project,cam,size*.72),green,1.3,images[i]));
    if(drive){
      [1,2,3,0,5,4].forEach((slot,i)=>{
        cone(ctx,frustum(project,poseList[step*6+slot],size*1.12),amber,1.35,cells[i]);
      });
    }else cone(ctx,frustum(project,poseList[step],size),amber,1.8,video);
    return [];
  }
  const map=createMap(id,id+'-reset',filmView(key),paint);
  async function load(){
    viewer??=createWorldViewer(canvas,map);
    const result=await viewer.load(key,load);
    if(!result)return;
    scene=result;
    images=scene.refs.map((_,i)=>pic('posters/camera-'+key+'-'+i+'.jpg',map.draw));
    if(kitchen){
      // Only cam01 moves. Neither its motion nor the new orbit should reframe the rig.
      framing=[0,2,3].map(i=>point(scene.refs[i]));
      map.reset(filmView(key),kitchenPose);
    }else map.reset(filmView(key));
  }
  // Both kitchen orbits belong to one clip. Do not fetch the hidden Paint
  // reconstruction until that clip is selected (and vice versa).
  if(drive)nearby(canvas,load,0,.25);
  else map.start=()=>{if(!viewer)load()};
  return map;
}
const driveView=motionView('rig-map','drive1',0);
timelines['drive-video'].update=driveView.draw;
const actionTime=timelines['action-video'];
const freezeScrub=document.querySelector('#bullet .scrub');
const freezeIds={bt6:'freeze-map',bt7:'freeze-map-late',bt3:'paint-map'};
const freezeCases=frozenClips.map(clip=>({
  ...clip,
  orbits:clip.segments.filter(s=>s.model).map(segment=>{
    const id=freezeIds[segment.model];
    return {...segment,area:$(id).parentElement,map:motionView(id,segment.model,segment.start)};
  })
}));
let activeClip,activeOrbit,freezeVisible=false;
function loadActiveOrbits(){
  if(freezeVisible)for(const orbit of activeClip.orbits)orbit.map.start();
}
nearby($('action-video'),()=>{freezeVisible=true;loadActiveOrbits()},0,.25);
function markFreezes(clip){
  for(const element of all('.freeze-range,.cue',freezeScrub))element.remove();
  const fraction=i=>i/(clip.frames-1);
  for(const [j,orbit] of clip.orbits.entries()){
    const range=document.createElement('span');
    range.className='freeze-range';
    range.textContent='Frozen Moment';
    range.style.setProperty('--start',fraction(orbit.start));
    range.style.setProperty('--length',fraction(orbit.end-orbit.start));
    freezeScrub.append(range);
    orbit.label=range;
    for(const side of ['start','end']){
      const frame=orbit[side],cue=document.createElement('button');
      cue.type='button';
      cue.className='cue';
      cue.dataset.frame=frame;
      cue.style.setProperty('--position',fraction(frame));
      cue.setAttribute('aria-label','Frozen Moment '+(j+1)+' '+side+', frame '+(frame+1));
      freezeScrub.append(cue);
    }
  }
}
actionTime.update=i=>{
  const {orbits}=activeClip;
  // During live footage between freezes, switch reconstructions at the midpoint.
  const next=orbits.find((orbit,j)=>!orbits[j+1]||2*i<orbit.end+orbits[j+1].start);
  if(activeOrbit!==next){
    if(activeOrbit){
      if(orbits.includes(activeOrbit)&&kitchenPose)syncKitchen(activeOrbit.map);
      activeOrbit.area.inert=true;
    }
    next.area.inert=false;
    activeOrbit=next;
  }
  for(const orbit of orbits)orbit.label.classList.toggle('active',i>=orbit.start&&i<=orbit.end);
  next.map.draw();
};
function chooseAction(i){
  if(activeClip===freezeCases[i])return;
  activeClip=freezeCases[i];
  const {key,frames,segments}=activeClip;
  markFreezes(activeClip);
  loadActiveOrbits();
  actionTime.setTiming(segments);
  actionTime.setClip(key,'posters/'+key+'.jpg',frames);
  $('action-video').setAttribute('aria-label',i?'Paint, Frozen Moment':'Kitchen, Two Frozen Moments');
}
bindTabs('actions',chooseAction);
chooseAction(0);
const drawMemory=stageMap('memory-context',stages.room,roomPictures,'memory-video');
const loopFrames=all('#memory .loop-labels small');
timelines['memory-video'].update=i=>{
  drawMemory(i);
  loopFrames.forEach((label,j)=>label.textContent='Frame '+pad(i+1+401*j,4));
};

// Preload compressed data and frustum textures. Only the active viewers allocate
// GPU buffers. Background jobs share the interactive loader and its retry path.
// The visible viewer owns the foreground request. Limit speculative work to one
// scene, and let fetchModel share it with a subsequent click on the same case.
const tabModels={
  paths:scenesByPath.map(([key])=>key),
  routes:all('#routes [data-route]').map(button=>button.dataset.route),
  objects:orbitKeys, methods:priors, actions:['bt6','bt3']
};
const firstModels={
  'routes-demo':'c06', sparse:'garden', angles:orbitKeys[0], drive:'drive1',
  bullet:'bt6', priors:priors[0], classroom:'room', long:'room', memory:'room', traverse:'portal'
};
const pointerCanHover=matchMedia('(hover: hover) and (pointer: fine)');
function allowPrefetch(){
  const network=navigator.connection;
  return !document.hidden && !network?.saveData && !['slow-2g','2g','3g'].includes(network?.effectiveType);
}

function warmTextures(key,model){
  const jpg=name=>warmPicture('posters/'+name+'.jpg');
  if(orbitKeys.includes(key)){
    jpg(key+'/0');jpg(key+'/sheet');
  }else if(key==='garden'||key==='drive1'||key in freezeIds){
    model.refs.forEach((_,j)=>jpg((key==='garden'?'garden':'camera-'+key)+'-'+j));
  }else if(priors.includes(key)){
    tigerRefs.forEach(img=>warmPicture(img.dataset.src));
  }else if(key==='room'){
    referenceKeys.forEach(jpg);
    targetKeys.forEach((_,i)=>loadTargetPair(i));
  }else if(key==='portal'){
    all('#landmarks img').forEach(img=>img.loading='eager');
  }else jpg(key+'-input');
}
let speculative, hoverTimer, idleTimer, idleRequest;
function cancelWarmup(){
  clearTimeout(hoverTimer);
  clearTimeout(idleTimer);
  if(idleRequest!=null)window.cancelIdleCallback(idleRequest);
  speculative?.abort();
  speculative=null;
}
async function warmScene(key,priority){
  if(!allowPrefetch()||!key||gsDownloads.has(key))return;
  const task=speculative=new AbortController();
  try{
    const model=await fetchModel(key,task.signal,()=>{},priority);
    if(!task.signal.aborted)warmTextures(key,model);
  }catch(error){
    if(!task.signal.aborted)console.warn('Could not preload',key,error);
  }finally{
    if(task===speculative)speculative=null;
  }
}
for(const [id,keys] of Object.entries(tabModels)){
  for(const [index,button] of all('button',$(id)).entries()){
    button.addEventListener('pointerenter',event=>{
      if(event.pointerType==='touch'||!allowPrefetch())return;
      cancelWarmup();
      if(button.getAttribute('aria-pressed')!=='true'){
        hoverTimer=setTimeout(()=>warmScene(keys[index],'auto'),160);
      }
    });
    button.addEventListener('pointerleave',cancelWarmup);
    // The real viewer has subscribed by the time the click bubbles.
    button.addEventListener('click',cancelWarmup);
  }
}

// Only anticipate the next chapter after moving through the current one.
// A direct link or a pause at the start of a chapter should load just that case.
function considerNext(){
  clearTimeout(idleTimer);
  if(idleRequest!=null)window.cancelIdleCallback(idleRequest);
  if(activeDemo<0||!pointerCanHover.matches||!allowPrefetch()||speculative)return;
  const current=panels[activeDemo], next=panels[activeDemo+1];
  if(!next||!firstModels[next.id])return;
  idleTimer=setTimeout(()=>{
    const run=()=>{
      idleRequest=null;
      if(panels[activeDemo]!==current||speculative||current.getBoundingClientRect().top>-60)return;
      const top=next.getBoundingClientRect().top;
      if(top>innerHeight+220||top<innerHeight*.6||current.querySelector('[aria-busy="true"]'))return;
      const video=current.querySelector('video');
      if(video&&!video.paused&&video.readyState<3)return;
      warmScene(firstModels[next.id],'low');
    };
    if(window.requestIdleCallback)idleRequest=requestIdleCallback(run);
    else run();
  },650);
}
document.addEventListener('demochange',cancelWarmup);
document.addEventListener('visibilitychange',cancelWarmup);
window.addEventListener('scroll',considerNext,{passive:true});

// Direct links to the same case work for the remaining chapter tabs too.
const linkedCase={
  '#routes-demo':['routes',tabModels.routes],
  '#angles':['objects',orbitKeys],
  '#bullet':['actions',['bt6','bt3']],
  '#priors':['methods',priors]
}[location.hash];
if(linkedCase&&initialScene){
  const [id,keys]=linkedCase;
  const index=keys.indexOf(initialScene);
  if(index>0)$(id).children[index].click();
}

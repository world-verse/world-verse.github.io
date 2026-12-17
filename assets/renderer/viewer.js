'use strict';
const viewerOptions=new URLSearchParams(location.search);
let webSplatterPool;
async function openWebSplatter(){
  if(!isSecureContext||!navigator.gpu||location.protocol==='file:'||viewerOptions.get('webgpu')==='0')return null;
  const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
  const info=adapter?.info;
  const software=info?.isFallbackAdapter||adapter?.isFallbackAdapter||
    /swiftshader|llvmpipe|software rasterizer/i.test([info?.architecture,info?.description].join(' '));
  if(!adapter||software&&viewerOptions.get('webgpu')!=='1')return null;
  const {createPool}=await import('./renderer.js');
  return createPool(adapter);
}

// The decoder uses the same SPZ-v3 / covariance routines as the CPU fallback.
// Include the routines in the worker so cancelling a switch never aborts a
// network request for code. The decoded arrays are transferred only once.
function decodeWorker(){
  function decode({data}){
    const {xyz,cov,rgba,n}=unpackScene(data);
    if(!Number.isInteger(n)||!n)throw Error('Invalid Gaussian data');
    self.postMessage({xyz,cov,rgba,n,unit:data.unit,ratio:data.ratio},[xyz.buffer,cov.buffer,rgba.buffer]);
  }
  const code=['"use strict";const decodedScenes=new WeakMap();',spzCovariance,unpackScene,decode,
    'self.onmessage=decode;'].join('\n');
  const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
  try{return new Worker(url)}finally{URL.revokeObjectURL(url)}
}

function watchRenderer(area,surface){
  if(viewerOptions.get('stats')!=='1')return;
  const label=document.createElement('span');
  label.className='renderer-note';
  area.append(label);
  function status(){
    const {renderer,quality,splats}=area.dataset;
    label.textContent=renderer==='websplatter'
      ?'WebSplatter · WebGPU · '+Number(splats).toLocaleString('en-US')+' · '+surface.width+' × '+surface.height
      :renderer==='COLMAP'?'COLMAP · 3 × 3 px':quality==='preview'?'Preview':quality?'Fallback · '+renderer:'Loading';
  }
  new MutationObserver(status).observe(area,{attributes:true,attributeFilter:['data-quality','data-renderer','data-splats']});
  status();
}

function createWorldViewer(canvas,map,card=null){
  const redraw=map.draw;
  const loading=createSceneLoading(canvas,map.lock);
  const area=canvas.parentElement;
  const fallback=card||createSplatView(canvas,redraw);
  const surface=document.createElement('canvas');
  surface.className='geometry';
  surface.style.pointerEvents='none';
  surface.setAttribute('aria-hidden','true');
  surface.hidden=true;
  canvas.before(surface);
  watchRenderer(area,surface);
  let renderer,opening,worker,displayed,latest,requested,ready;
  let busy=false,revision=0,deadline,disabled=false;
  function clear(){
    revision++;
    clearTimeout(deadline);deadline=null;
    worker?.terminate();
    worker=null;
    busy=false;
    displayed=latest=requested=ready=null;
    renderer?.clear();
    surface.hidden=true;
    fallback.clear();
    for(const tag of ['renderer','splats','quality'])delete area.dataset[tag];
  }
  function fail(error){
    if(disabled)return;
    disabled=true;
    if(error)console.warn('WebSplatter fallback',error);
    clear();
    renderer?.dispose();
    renderer=null;
    redraw();
  }
  async function open(){
    const pool=await (webSplatterPool??=openWebSplatter());
    if(disabled)return;
    if(!pool){fail();return}
    renderer=pool(surface,fail);
    redraw();
  }
  function prepare(scene,room){
    requested=scene;
    loading.update(89);
    const id=revision;
    worker=decodeWorker();
    worker.onmessage=({data})=>{
      if(id!==revision)return;
      worker.terminate();worker=null;
      ready=data;
      loading.update(93);
      redraw();
    };
    worker.onerror=e=>{if(id===revision)fail(Error(e.message||'Scene decode failed'))};
    worker.postMessage({cloud:scene.cloud,unit:scene.unit,radius:scene.radius,
      spzVersion:scene.spzVersion,spread:scene.spread,ratio:room?-scene.ratio:scene.ratio});
  }
  function draw(cache){
    if(!displayed){
      area.dataset.splats=renderer.load(cache.scene,ready);
      ready=null;
      loading.update(96);
      fallback.clear();
    }
    // Keep only the most recent pending projection. A video tick or a change
    // in interaction state alone requires no additional WebGPU render pass.
    if(cache.pose!==displayed?.pose){
      const id=revision;
      busy=true;
      renderer.draw(cache.view).then(()=>{
        if(id!==revision)return;
        busy=false;
        clearTimeout(deadline);deadline=null;
        if(latest!==displayed)redraw();
        if(!busy&&displayed)loading.finish();
      },e=>{if(id===revision)fail(e)});
    }
    displayed=cache;
    surface.hidden=false;
    area.dataset.renderer='websplatter';
    area.dataset.quality=cache.view.quick?'moving':'full';
    return displayed;
  }
  function show(cache){
    if(disabled||cache.key==='colmap'){
      const frame=fallback.show(cache);
      if(frame&&area.dataset.quality==='full')loading.finish();
      return frame;
    }
    try{
      latest=cache;
      if(displayed===cache||busy)return displayed;
      if(!displayed){
        deadline??=setTimeout(()=>fail(Error('Scene initialization timed out')),25000);
        if(!renderer)return null;
        if(!ready&&!renderer.has(cache.scene)){
          if(!requested)prepare(cache.scene,cache.key==='room');
          return null;
        }
      }
      return draw(cache);
    }catch(e){
      queueMicrotask(()=>fail(e));
      return displayed;
    }
  }
  function load(key,retry){
    clear();
    if(key!=='colmap'&&!disabled)opening??=open().catch(fail);
    return loading.start(key,retry);
  }
  return {load,show};
}

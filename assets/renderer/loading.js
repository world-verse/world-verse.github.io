'use strict';
// Fetch the same data used by offline script tags. The manifest counts bytes
// after HTTP decompression, so gzip on Pages does not skew progress.
const gsDownloads=new Map();
async function readModelPart(name,url,signal,received,priority){
  if(location.protocol==='file:' && !assetRoot){
    const data=await loadSpace(name,url);
    if(!data)throw Error('Missing '+name);
    return data;
  }
  const response=await fetch(assetRoot+'assets/'+url,{signal,priority,credentials:'omit'});
  if(!response.ok)throw Error('Model download failed ('+response.status+')');
  let text;
  if(response.body?.getReader){
    const reader=response.body.getReader(),decoder=new TextDecoder(),parts=[];
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      parts.push(decoder.decode(value,{stream:true}));
      received(value.byteLength);
    }
    text=parts.join('')+decoder.decode();
  }else text=await response.text();
  const prefix='window.wvSpace('+JSON.stringify(name)+',';
  text=text.trimEnd();
  if(!text.startsWith(prefix)||!text.endsWith(');'))throw Error('Unexpected scene data');
  return JSON.parse(text.slice(prefix.length,-2));
}

// The three classroom panels share an in-flight request and the completed
// model. Switching a thumbnail cancels only requests that nobody still needs.
function fetchModel(key,signal,progress,priority='high'){
  let entry=gsDownloads.get(key);
  if(!entry){
    const {parts,sizes}=gsPreviews[key];
    const total=sizes.reduce((a,b)=>a+b,0);
    const controller=new AbortController();
    entry={controller,subscribers:new Set(),bytes:0,total,done:false};
    gsDownloads.set(key,entry);
    function received(n){
      entry.bytes+=n;
      for(const notify of entry.subscribers)notify(entry.bytes/total);
    }
    entry.promise=Promise.all(parts.map((url,i)=>readModelPart(
      i?key+'-detail':key,url,controller.signal,received,priority
    ))).then(([model,extra])=>{
      if(!model.cloud||parts.length>1&&!extra?.cloud)throw Error('Incomplete scene');
      entry.done=true;
      return extra?{...model,cloud:model.cloud+extra.cloud,detail:null}:model;
    }).catch(error=>{
      if(gsDownloads.get(key)===entry)gsDownloads.delete(key);
      controller.abort();
      throw error;
    });
  }
  if(entry.done)return entry.promise;
  entry.subscribers.add(progress);
  progress(entry.bytes/entry.total);
  function detach(){
    entry.subscribers.delete(progress);
    if(!entry.done&&!entry.subscribers.size&&gsDownloads.get(key)===entry){
      gsDownloads.delete(key);
      entry.controller.abort();
    }
  }
  signal.addEventListener('abort',detach,{once:true});
  return entry.promise.finally(()=>{signal.removeEventListener('abort',detach);detach()});
}

function createSceneLoading(canvas,lock){
  const area=canvas.parentElement;
  const overlay=document.createElement('div');
  overlay.className='gs-loading';
  overlay.hidden=true;
  overlay.innerHTML='<div class="gs-veil" aria-hidden="true"></div><div class="gs-meter"><div><span>Loading 3D</span><output aria-hidden="true"></output></div>'+
    '<div class="gs-track" role="progressbar" aria-label="Loading 3D Scene" aria-valuemin="0" aria-valuemax="100"><i></i></div>'+
    '<button type="button" hidden>Retry</button></div>';
  area.append(overlay);
  const veil=overlay.querySelector('.gs-veil');
  const label=overlay.querySelector('span'),number=overlay.querySelector('output');
  const track=overlay.querySelector('.gs-track'),retry=overlay.querySelector('button');
  let request,percent,settling,timeout,hide;
  function update(value){
    if(!request||value<=percent)return;
    percent=value;
    number.textContent=value+'%';
    track.setAttribute('aria-valuenow',value);
    track.firstChild.style.transform='scaleX('+value/100+')';
  }
  function error(){
    clearTimeout(timeout);
    request?.abort();request=null;
    area.removeAttribute('aria-busy');
    label.textContent='Could not load 3D scene';
    number.hidden=track.hidden=true;
    retry.hidden=false;
  }
  async function start(key,again){
    clearTimeout(hide);clearTimeout(timeout);
    request?.abort();
    const current=request=new AbortController();
    percent=-1;settling=false;
    overlay.classList.remove('gs-clear');
    label.textContent=key==='colmap'||key==='vggt_omega'?'Loading 3D':'Loading 3DGS';
    retry.onclick=again;
    retry.hidden=true;
    number.hidden=track.hidden=overlay.hidden=false;
    const preview=gsPreviews[key];
    const desktop=area.id==='memory-context'&&preview.memory||preview.background;
    overlay.style.setProperty('--gs-image','url("'+desktop+'")');
    overlay.style.setProperty('--gs-mobile','url("'+(preview.mobile||desktop)+'")');
    area.classList.add('gs-pending');
    area.setAttribute('aria-busy','true');
    lock(true);
    update(0);
    // Network transfer occupies the first 85%. Stop advancing if it stalls.
    // Decoding, buffer upload and the first rendered frame fill the rest.
    const arm=()=>{clearTimeout(timeout);timeout=setTimeout(error,90000)};
    arm();
    try{
      const data=await fetchModel(key,current.signal,fraction=>{
        if(request!==current)return;
        arm();
        update(Math.min(85,Math.floor(fraction*85)));
      });
      if(request!==current)return null;
      clearTimeout(timeout);
      update(86);
      return data;
    }catch(e){
      if(request===current){console.warn('3D load failed',key,e);error()}
      return null;
    }
  }
  async function finish(){
    if(!request||settling)return;
    const current=request;
    settling=true;
    // The worker bitmap or the complete GPU queue is ready. Let the browser
    // composite the sharp frame behind the mask before we start the reveal.
    update(98);
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    if(current!==request)return;
    overlay.classList.add('gs-clear');
    await Promise.allSettled(veil.getAnimations().map(animation=>animation.finished));
    if(current!==request)return;
    update(100);
    request=null;
    area.removeAttribute('aria-busy');
    area.classList.remove('gs-pending');
    lock(false);
    hide=setTimeout(()=>{
      overlay.hidden=true;
      overlay.style.removeProperty('--gs-image');
      overlay.style.removeProperty('--gs-mobile');
    },180);
  }
  return {start,update,finish};
}

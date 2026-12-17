'use strict';
// The continuous trajectory uses the film's orthographic camera, so each
// splat projects to an ellipse defined by two rows of the view matrix.
// One instanced quad per Gaussian. Only the depth order changes during orbit.
function gaussianGL(target) {
  const gl=target.getContext('webgl2',{
    antialias:false,depth:false,stencil:false,failIfMajorPerformanceCaveat:true
  });
  if(!gl)return null;
  const info=gl.getExtension('WEBGL_debug_renderer_info');
  if(info&&/swiftshader|llvmpipe|software rasterizer/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)))return null;
  const program=gl.createProgram();
  function shader(type,src){
    const handle=gl.createShader(type);
    gl.shaderSource(handle,src);
    gl.compileShader(handle);
    gl.attachShader(program,handle);
    gl.deleteShader(handle);
  }
  shader(gl.VERTEX_SHADER,`#version 300 es
    precision highp float;
    layout(location=0) in uint index;
    uniform highp sampler2D splats;
    uniform vec3 ex,ey;
    uniform vec2 size,center;
    uniform float scale,variance,minVar;
    out vec2 delta;
    flat out vec3 inverseCov;
    flat out vec4 color;

    vec4 readTexel(int i) {
      return texelFetch(splats,ivec2(i & 1023,i >> 10),0);
    }
    void main() {
      int t=int(index)*3;
      vec4 a=readTexel(t), b=readTexel(t+1), c=readTexel(t+2);
      mat3 cov=mat3(a.w,b.xy, b.x,b.zw, b.y,b.w,c.x);
      float x=minVar+variance*dot(ex,cov*ex);
      float y=minVar+variance*dot(ey,cov*ey);
      float xy=variance*dot(ex,cov*ey);
      float det=x*y-xy*xy;
      if(det<=0.0001) { gl_Position=vec4(2.,2.,0.,1.); return; }
      inverseCov=vec3(y,-2.*xy,x)/det;
      color=vec4(mod(c.y,256.),floor(c.y/256.),c.z,c.w)/255.;
      vec2 corner=vec2(gl_VertexID & 1,gl_VertexID >> 1)*2.-1.;
      delta=corner*min(vec2(26.),2.8*sqrt(vec2(x,y)));
      vec2 pos=center+scale*vec2(dot(a.xyz,ex),dot(a.xyz,ey))+delta+0.5;
      gl_Position=vec4((pos*2./size-1.)*vec2(1.,-1.),0.,1.);
    }`);
  shader(gl.FRAGMENT_SHADER,`#version 300 es
    precision highp float;
    in vec2 delta;
    flat in vec3 inverseCov;
    flat in vec4 color;
    out vec4 pixel;
    void main() {
      float d=dot(inverseCov,delta.xxy*delta.xyy);
      if(d>=8.)discard;
      float alpha=color.a*exp(-0.5*max(0.,d));
      pixel=vec4(color.rgb*alpha,alpha);
    }`);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
  for(const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D,param,gl.NEAREST);
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.vertexAttribIPointer(0,1,gl.UNSIGNED_INT,0,0);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribDivisor(0,1);
  const uniforms={};
  for(const name of ['ex','ey','center','size','scale','variance','minVar'])
    uniforms[name]=gl.getUniformLocation(program,name);
  const sort=createDepthSorter();
  let loaded=null;
  function upload(scene){
    const {xyz,cov,rgba,n}=scene;
    const rows=Math.ceil(n*3/1024);
    const texels=new Float32Array(4*1024*rows);
    for(let i=0;i<n;i++){
      const t=i*12;
      for(let j=0;j<3;j++)texels[t+j]=xyz[i*3+j];
      for(let j=0;j<6;j++)texels[t+3+j]=cov[i*6+j];
      texels[t+9]=rgba[4*i]+256*rgba[4*i+1];
      texels[t+10]=rgba[4*i+2];
      texels[t+11]=rgba[4*i+3];
    }
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,1024,rows,0,gl.RGBA,gl.FLOAT,texels);
    loaded=scene;
  }
  return (source,m)=>{
    const scene=unpackScene(source);
    if(loaded!==scene)upload(scene);
    const {ex,ey,ez,scale,px,py,quick}=m;
    const count=quick?Math.min(scene.n,112000):scene.n;
    gl.bufferData(gl.ARRAY_BUFFER,sort(scene,count,ez.map(n=>-n)),gl.STREAM_DRAW);
    gl.viewport(0,0,target.width,target.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(uniforms.size,target.width,target.height);
    gl.uniform2f(uniforms.center,px,py);
    gl.uniform3fv(uniforms.ex,ex);
    gl.uniform3fv(uniforms.ey,ey);
    gl.uniform1f(uniforms.scale,scale);
    const spread=source.detail?2.1:quick?Math.min(2.1,Math.sqrt(scene.n/count)):1;
    gl.uniform1f(uniforms.variance,scale*scale*spread);
    gl.uniform1f(uniforms.minVar,source.detail ? .87 : quick ? .65 : .32);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,count);
    if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('3D scene unavailable');
  };
}

// Share the same covariance decoding and CPU projection with the other demos.
// A Blob worker also works when the project is opened directly from disk.
function splatWorker(){
  const cpu=createGaussianPainter();
  let source,target=new OffscreenCanvas(1,1),gpu;
  try{gpu=gaussianGL(target)}catch{}
  if(!gpu)target=new OffscreenCanvas(1,1);
  self.onmessage=({data})=>{
    if(data.source)source=data.source;
    const m=data.view;
    sizeSplatView(target,m,!!gpu&&!source.detail);
    if(gpu){
      try{gpu(source,m)}
      catch{
        gpu=null;
        target=new OffscreenCanvas(1,1);
        sizeSplatView(target,m,false);
      }
    }
    if(!gpu)cpu(target,source,m);
    const frame=target.transferToImageBitmap();
    self.postMessage({frame,mode:gpu?'webgl2':'worker'},[frame]);
  };
}

function sizeSplatView(target,m,gpu){
  const {width,height,quick}=m;
  const detail=quick?(gpu?1.1:.72):Math.min(m.dpr*1.35,2);
  const w=Math.min(quick?(gpu?640:380):1120,Math.round(width*detail));
  const factor=w/width,h=Math.max(1,Math.round(height*factor));
  if(target.width!==w)target.width=w;
  if(target.height!==h)target.height=h;
  m.scale=m.units*factor;
  m.px=m.x*factor;m.py=m.y*factor;
  m.limit=20000;
}

function createSplatView(canvas,redraw){
  const surface=document.createElement('canvas'),area=canvas.parentElement;
  surface.className='geometry';
  surface.style.pointerEvents='none';
  surface.setAttribute('aria-hidden','true');
  surface.hidden=true;
  canvas.before(surface);
  const ctx=surface.getContext('2d');
  let worker=null,source,active,waiting,displayed,generation=0;
  function start(){
    if(typeof OffscreenCanvas==='undefined'||!OffscreenCanvas.prototype.transferToImageBitmap)return;
    const functions=[spzCovariance,unpackScene,createDepthSorter,createGaussianPainter,
                     gaussianGL,sizeSplatView,splatWorker];
    const code="'use strict';\nconst decodedScenes=new WeakMap();\n"+functions.join('\n')+'\nsplatWorker();';
    const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
    try{
      worker=new Worker(url);
      worker.onmessage=({data:{frame,mode}})=>{
        const job=active;
        active=null;
        // Resizes can briefly produce a very narrow canvas. A completed old
        // bitmap and its projection must never replace the new aspect ratio.
        const current=job.generation===generation&&job.view.width===canvas.clientWidth&&job.view.height===canvas.clientHeight;
        if(current){
          if(surface.width!==frame.width)surface.width=frame.width;
          if(surface.height!==frame.height)surface.height=frame.height;
          ctx.clearRect(0,0,frame.width,frame.height);
          ctx.drawImage(frame,0,0);
          present(job,mode);
        }
        frame.close();
        if(waiting)submit(waiting);
        if(current)redraw();
      };
      worker.onerror=()=>{
        const job=waiting||active;
        worker.terminate();worker=null;active=null;source=null;
        if(job?.generation===generation){submit(job);redraw()}
      };
    }catch{worker=null}
    finally{URL.revokeObjectURL(url)}
  }
  function present(job,mode){
    displayed=job;
    surface.hidden=false;
    area.dataset.renderer=mode;
    area.dataset.quality=job.scene.detail?'preview':job.view.quick?'moving':'full';
    if(!area.classList.contains('gs-pending'))area.removeAttribute('aria-busy');
  }
  // Keep at most one pending view. A long drag must never build up a backlog.
  function submit(job){
    if(active){waiting=job;return}
    waiting=null;
    const {scene,view}=job;
    if(worker){
      active=job;
      worker.postMessage({source:source===scene?null:scene,view});
      source=scene;
    }else{
      sizeSplatView(surface,view,false);
      paintGaussians(surface,scene,view);
      present(job,'canvas');
    }
  }
  start();
  return {
    clear(){
      generation++;
      if(displayed)decodedScenes.delete(displayed.scene);
      waiting=displayed=source=null;
      surface.hidden=true;
      delete area.dataset.quality;
    },
    show(cache){
      if(cache.generation!==generation){
        cache.generation=generation;
        submit(cache);
      }
      // Keep the moving frustum registered to the last completed view even
      // when the user rotates the observer faster than we can render it.
      return displayed;
    }
  };
}

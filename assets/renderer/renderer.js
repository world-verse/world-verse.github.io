// WebSplatter GPU pass ordering, sort and conic rasterization. See shaders.js
// for the upstream revision and MIT license. No readback of depths or pixels.
import * as wgsl from './shaders.js';
import {project} from './projection.js';

async function pipelines(device,format){
  const module=(label,code)=>device.createShaderModule({label,code});
  const compute=(module,entryPoint,constants={},layout='auto')=>
    device.createComputePipelineAsync({label:entryPoint,layout,compute:{module,entryPoint,constants}});
  const prefix=module('WebSplatter prefix',wgsl.sort_blelloch);
  const hist=module('WebSplatter histogram',wgsl.sort_local_histogram);
  const scatter=module('WebSplatter scatter',wgsl.sort_scatter);
  const conic=module('WebSplatter conic',wgsl.render_conic);
  // Prefix kernels each use a different subset of the same eight bindings.
  const scanGroup=device.createBindGroupLayout({entries:Array.from({length:8},(_,binding)=>({
    binding,visibility:GPUShaderStage.COMPUTE,
    buffer:{type:binding<2?'read-only-storage':'storage'}
  }))});
  const layout=device.createPipelineLayout({bindGroupLayouts:[scanGroup]});
  const scanSteps=[
    'prefix_l0_tile_scan','prefix_l1_tile_scan_on_l0_sums','prefix_scan_l1_sums',
    'prefix_add_l1_to_l0_offsets','prefix_add_l0_to_elements','compute_digit_base'
  ];
  const blend={operation:'add',srcFactor:'one',dstFactor:'one-minus-src-alpha'};
  const [cull,dispatch,scan,passes,render]=await Promise.all([
    compute(module('WorldVerse orthographic projection',project),'project'),
    compute(module('WebSplatter indirect counts',wgsl.calculate_indirect_dispatch),'write_dispatch_triples'),
    Promise.all(scanSteps.map(name=>compute(prefix,name,{},layout))),
    Promise.all([0,1,2,3].map(PASS_ID=>Promise.all([
      compute(hist,'local_histogram_pass',{PASS_ID}),
      compute(scatter,'scatter_elements',{PASS_ID})
    ]))),
    device.createRenderPipelineAsync({
      layout:'auto',vertex:{module:conic,entryPoint:'vs_main'},
      primitive:{topology:'triangle-strip'},
      fragment:{module:conic,entryPoint:'fs_main',targets:[{format,blend:{color:blend,alpha:blend}}]}
    })
  ]);
  return {cull,dispatch,scan,passes,render};
}

function sceneBuffers(device,p,data,buffers){
  const {xyz,cov,rgba,n,unit,ratio}=data;
  const U=GPUBufferUsage;
  function buffer(label,size,usage=U.STORAGE,initial){
    const buf=device.createBuffer({label,size,usage:usage|(initial?U.COPY_DST:0)});
    buffers.push(buf);
    if(initial)device.queue.writeBuffer(buf,0,initial);
    return buf;
  }
  function group(pipeline,...resources){
    return device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
      entries:resources.map((buffer,binding)=>({binding,resource:{buffer}}))});
  }
  const upload=(name,src)=>buffer(name,src.byteLength,U.STORAGE,src);
  const groups=Math.ceil(n/256), tiles=Math.ceil(groups/256), blocks=Math.ceil(tiles/256);
  const camera=buffer('camera',64,U.UNIFORM|U.COPY_DST);
  const info=buffer('visible count and dispatches',48,U.STORAGE|U.INDIRECT|U.COPY_DST);
  const draw=buffer('indirect draw',16,U.STORAGE|U.INDIRECT,new Uint32Array([4,0,0,0]));
  const points=buffer('ellipses',n*12),colors=buffer('color',n*8);
  const keys=[buffer('depth A',n*4),buffer('depth B',n*4)];
  const ids=[buffer('index A',n*4),buffer('index B',n*4)];
  const hist=buffer('histograms',groups*1024), prefixes=buffer('prefixes',groups*1024);
  const digits=buffer('digit bases',1024);
  const cull=group(p.cull,camera,upload('xyz',xyz),upload('cov',cov),upload('rgba',rgba),
    points,colors,keys[0],ids[0],info);
  const counts=group(p.dispatch,info,draw);
  const scan=group(p.scan[0],info,hist,prefixes,buffer('tile totals',tiles*1024),
    buffer('tile offsets',tiles*1024),buffer('block totals',blocks*1024),
    buffer('block offsets',blocks*1024),digits);
  const rounds=p.passes.map(([histogram,scatter],i)=>{
    const a=i&1,b=1-a;
    return [group(histogram,info,keys[a],hist),group(scatter,info,digits,keys[a],keys[b],ids[a],ids[b],prefixes)];
  });
  const conics=group(p.render,points,colors,ids[0]);
  return function submit(context,v,w,h){
    const scale=w/v.width;
    device.queue.writeBuffer(camera,0,new Float32Array([
      ...v.ex,v.x*scale,...v.ey,v.y*scale,...v.ez,2*unit+1, w,h,v.units*scale,ratio||0
    ]));
    const cmd=device.createCommandEncoder();
    cmd.clearBuffer(info);
    // WebSplatter keeps all pass sizes on the GPU. Byte offsets 4, 16 and 32
    // select the visible, tile and block dispatch triples respectively.
    function dispatch(pipeline,bindings,offset,x=1,y=1){
      const pass=cmd.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0,bindings);
      if(offset)pass.dispatchWorkgroupsIndirect(info,offset);
      else pass.dispatchWorkgroups(x,y);
      pass.end();
    }
    dispatch(p.cull,cull,0,groups);
    dispatch(p.dispatch,counts,0);
    for(let i=0;i<4;++i){
      dispatch(p.passes[i][0],rounds[i][0],4);
      dispatch(p.scan[0],scan,16);
      dispatch(p.scan[1],scan,32);
      dispatch(p.scan[2],scan,0,1,256);
      dispatch(p.scan[3],scan,32);
      dispatch(p.scan[4],scan,16);
      dispatch(p.scan[5],scan,0);
      dispatch(p.passes[i][1],rounds[i][1],4);
    }
    const pass=cmd.beginRenderPass({colorAttachments:[{
      view:context.getCurrentTexture().createView(),loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]
    }]});
    pass.setPipeline(p.render);
    pass.setBindGroup(0,conics);
    pass.drawIndirect(draw,0);
    pass.end();
    device.queue.submit([cmd.finish()]);
    return device.queue.onSubmittedWorkDone();
  };
}

// One device and one set of compiled kernels for the whole project page.
// Each canvas presents its own texture. Classroom views share GPU storage.
// The writes of each camera and its dispatches are ordered on one GPU queue.
export async function createPool(adapter){
  const device=await adapter.requestDevice();
  const format=navigator.gpu.getPreferredCanvasFormat();
  const models=new Map(),listeners=new Set();
  let lost;
  function stop(error){
    if(lost)return;
    lost=error;
    for(const listener of [...listeners])listener(error);
    device.destroy();
  }
  device.lost.then(info=>stop(Error(info.message||'GPU device lost')));
  device.addEventListener('uncapturederror',e=>stop(e.error));
  let pipeline;
  try{pipeline=await pipelines(device,format)}
  catch(e){stop(e);throw e}
  return (canvas,fail)=>{
    if(lost)throw lost;
    const context=canvas.getContext('webgpu');
    context.configure({device,format,alphaMode:'premultiplied'});
    listeners.add(fail);
    let model;
    function clear(){
      if(!model)return;
      if(!--model.users){
        models.delete(model.source);
        for(const b of model.buffers)b.destroy();
      }
      model=null;
    }
    return {
      clear,
      dispose(){listeners.delete(fail);clear();context.unconfigure()},
      has:source=>models.has(source),
      load(source,data){
        clear();
        if(!models.has(source)){
          const buffers=[];
          try{
            const submit=sceneBuffers(device,pipeline,data,buffers);
            models.set(source,{source,buffers,n:data.n,submit,users:0});
          }catch(e){
            for(const b of buffers)b.destroy();
            throw e;
          }
        }
        model=models.get(source);
        model.users++;
        return model.n;
      },
      draw(v){
        // Drag and rest always use the same pixel grid and the full model.
        const w=Math.min(1120,Math.round(v.width*Math.min(2,v.dpr*1.35)));
        const h=Math.round(v.height*w/v.width);
        if(canvas.width!==w)canvas.width=w;
        if(canvas.height!==h)canvas.height=h;
        return model.submit(context,v,w,h);
      }
    };
  };
}

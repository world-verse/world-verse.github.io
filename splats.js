'use strict';
// Both encodings store position and RGBA. The single-view models retain SPZ v3
// log scales and rotation, while the other stages store precomputed covariances.
const decodedScenes = new WeakMap();
function spzCovariance(bits, sx, sy, sz, q, cov, offset) {
  // SPZ omits the largest quaternion component, whose sign is always positive.
  const major=bits>>>30;
  let remaining=1;
  for(let k=3;k>=0;k--)if(k!==major){
    const v=(bits&511)*(Math.SQRT1_2/511)*(bits&512?-1:1);
    q[k]=v;
    remaining-=v*v;
    bits>>>=10;
  }
  q[major]=Math.sqrt(Math.max(0,remaining));
  const x=q[0],y=q[1],z=q[2],w=q[3];
  const a=1-2*(y*y+z*z), b=2*(x*y-z*w), c=2*(x*z+y*w);
  const d=2*(x*y+z*w), e=1-2*(x*x+z*z), f=2*(y*z-x*w);
  const g=2*(x*z-y*w), h=2*(y*z+x*w), k=1-2*(x*x+y*y);
  // Upper triangle of R diag(scale²) Rᵀ.
  cov[offset]   =a*a*sx+b*b*sy+c*c*sz;
  cov[offset+1] =a*d*sx+b*e*sy+c*f*sz;
  cov[offset+2] =a*g*sx+b*h*sy+c*k*sz;
  cov[offset+3] =d*d*sx+e*e*sy+f*f*sz;
  cov[offset+4] =d*g*sx+e*h*sy+f*k*sz;
  cov[offset+5] =g*g*sx+h*h*sy+k*k*sz;
}
function unpackScene(source) {
  if (decodedScenes.has(source)) return decodedScenes.get(source);
  const spz=source.spzVersion===3, stride=spz?17:16;
  const text = atob(source.cloud), n = text.length / stride;
  const bytes = new Uint8Array(text.length);
  for (let i=0;i<bytes.length;i++) bytes[i] = text.charCodeAt(i);
  const view = new DataView(bytes.buffer), q=new Float64Array(4);
  const variance = spz && Float32Array.from({length:256},(_,i)=>Math.exp(i/8-20)/source.radius**2);
  const xyz = new Float32Array(n*3), cov = new Float32Array(n*6), rgba = new Uint8Array(n*4);
  for (let i=0;i<n;i++){
    const p=stride*i;
    for (let j=0;j<3;j++) xyz[3*i+j]=view.getInt16(p+2*j,true)*source.unit/32767;
    for (let j=0;j<4;j++) rgba[4*i+j]=bytes[p+6+j];
    if(spz){
      spzCovariance(view.getUint32(p+13,true),variance[bytes[p+10]],variance[bytes[p+11]],variance[bytes[p+12]],q,cov,6*i);
    }else for (let j=0;j<6;j++){
      const x=(bytes[p+10+j]-128)*source.spread/126;
      cov[6*i+j]=x*Math.abs(x);
    }
  }
  const result={n,xyz,cov,rgba,ratio:source.ratio,unit:source.unit};
  decodedScenes.set(source,result);
  return result;
}

// Reuse the counting sort buffers for this renderer's lifetime. WebGL uses
// the opposite viewing direction for back-to-front source-over blending.
function createDepthSorter(){
  const bins=new Uint32Array(65537);
  let depth=new Int32Array(0), order=new Uint32Array(0);
  return ({xyz,unit},count,[g,h,k],room=false)=>{
    if(depth.length<count){depth=new Int32Array(count);order=new Uint32Array(count)}
    bins.fill(0);
    let kept=0;
    const nearX=g<0?1:-1,nearY=h<0?1:-1,depthScale=18000/unit;
    for(let i=0;i<count;i++){
      const x=xyz[3*i],y=xyz[3*i+1],z=xyz[3*i+2];
      // Cut away the near wall as the viewer moves around the classroom.
      if(room&&z>-.32&&((Math.abs(g)>.09&&(x+.176)*nearX>1.32)||(Math.abs(h)>.09&&(y-.4)*nearY>1.64))){
        depth[i]=-1;continue;
      }
      const q=32768+((x*g+y*h+z*k)*depthScale|0);
      depth[i]=q;bins[q+1]++;kept++;
    }
    for(let i=1;i<bins.length;i++)bins[i]+=bins[i-1];
    for(let i=0;i<count;i++)if(depth[i]>=0)order[bins[depth[i]]++]=i;
    return order.subarray(0,kept);
  };
}

function createGaussianPainter(){
  const sort=createDepthSorter();
  const falloff=Float32Array.from({length:1024},(_,i)=>Math.exp(-i/256));
  let color=new Float32Array(0);
  return (target,source,m)=>{
    const scene=unpackScene(source);
    const {n,xyz,cov,rgba,ratio}=scene;
    const {key,quick,scale,px,py,ex,ey,ez}=m;
    const [a,b,c]=ex,[d,e,f]=ey;
    const isPoints=key==='colmap';
    const count=quick&&!isPoints?Math.min(m.limit||32500,n):n;
    const order=sort(scene,count,ez,key==='room');
    const w=target.width,height=target.height,size=w*height;
    const ctx=target.getContext('2d'), output=ctx.createImageData(w,height),pixels=output.data;
    if(color.length<size*4)color=new Float32Array(size*4);
    else color.fill(0,0,size*4);
    const spz=source.spzVersion===3;
    const variance=scale*scale*(spz?(quick?2.1:1):Math.min(5,Math.sqrt(ratio))*(quick?2.1:1.16));
    const opacityScale=(spz?1:quick?1.8:1.22)/255;
    const minVar=quick ? .87 : .32;
    for(let it=0;it<order.length;it++){
      const i=order[it],p=i*3,t=i*6,r=i*4;
      const x=xyz[p],y=xyz[p+1],z=xyz[p+2];
      const sx=px+scale*(x*a+y*b+z*c),sy=py+scale*(x*d+y*e+z*f);
      if(sx<-24||sy<-24||sx>w+24||sy>height+24)continue;
      if(isPoints){
        const left=Math.round(sx)-1,top=Math.round(sy)-1;
        for(let row=Math.max(0,top);row<Math.min(height,top+3);row++)
          for(let col=Math.max(0,left);col<Math.min(w,left+3);col++){
            const dest=4*(row*w+col);
            if(!pixels[dest+3]){
              pixels[dest]=rgba[r];pixels[dest+1]=rgba[r+1];pixels[dest+2]=rgba[r+2];pixels[dest+3]=255;
            }
          }
        continue;
      }
      const u=cov[t],v=cov[t+1],l=cov[t+2],o=cov[t+3],q=cov[t+4],zv=cov[t+5];
      const t1=a*u+b*v+c*l,t2=a*v+b*o+c*q,t3=a*l+b*q+c*zv;
      const X=minVar+variance*(a*t1+b*t2+c*t3);
      const Y=minVar+variance*(d*d*u+2*d*e*v+2*d*f*l+e*e*o+2*e*f*q+f*f*zv);
      const B=variance*(d*t1+e*t2+f*t3),det=X*Y-B*B;
      if(det<=.0001)continue;
      const A=Y/det,C=X/det,D=-2*B/det;
      const rx=Math.min(26,2.8*Math.sqrt(X)),ry=Math.min(26,2.8*Math.sqrt(Y));
      const lft=Math.max(0,Math.ceil(sx-rx)),rt=Math.min(w-1,Math.floor(sx+rx));
      const top=Math.max(0,Math.ceil(sy-ry)),bottom=Math.min(height-1,Math.floor(sy+ry));
      const alpha=Math.min(1,rgba[r+3]*opacityScale);
      for(let row=top;row<=bottom;row++){
        const dy=row-sy,dd=C*dy*dy,bc=D*dy;
        for(let col=lft;col<=rt;col++){
          const dest=4*(row*w+col),left=1-color[dest+3];
          if(left<.012)continue;
          const dx=col-sx,sq=(A*dx+bc)*dx+dd;
          if(sq>=8)continue;
          const amount=left*alpha*falloff[Math.max(0,(sq*128)|0)];
          if(amount<.002)continue;
          color[dest]+=amount*rgba[r];color[dest+1]+=amount*rgba[r+1];color[dest+2]+=amount*rgba[r+2];
          color[dest+3]+=amount;
        }
      }
    }
    if(!isPoints)for(let i=0;i<size*4;i+=4){
      const opacity=color[i+3];
      if(opacity>.006){
        pixels[i]=color[i]/opacity;pixels[i+1]=color[i+1]/opacity;
        pixels[i+2]=color[i+2]/opacity;pixels[i+3]=255*opacity;
      }
    }
    ctx.putImageData(output,0,0);
  };
}
const paintGaussians=createGaussianPainter();

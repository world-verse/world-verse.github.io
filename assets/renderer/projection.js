// Adapted from WebSplatter gaussian_cull.wgsl (MIT notice in shaders.js).
// The film uses an orthographic observer, predecoded covariance and baked RGB.
// Its camera rays and the overlay share the same row vectors and pixel origin.
export const project = `
struct Camera {
  x: vec4f, y: vec4f, z: vec4f, screen: vec4f,
}
struct Splat {
  axis0: u32, axis1: u32, center: u32,
}
@group(0) @binding(0) var<uniform> camera: Camera;
@group(0) @binding(1) var<storage,read> xyz: array<f32>;
@group(0) @binding(2) var<storage,read> cov: array<f32>;
@group(0) @binding(3) var<storage,read> rgba: array<u32>;
@group(0) @binding(4) var<storage,read_write> points: array<Splat>;
@group(0) @binding(5) var<storage,read_write> colors: array<vec2u>;
@group(0) @binding(6) var<storage,read_write> keys: array<u32>;
@group(0) @binding(7) var<storage,read_write> ids: array<u32>;
@group(0) @binding(8) var<storage,read_write> count: atomic<u32>;

var<workgroup> scan: array<u32,256>;
var<workgroup> base: u32;

@compute @workgroup_size(256)
fn project(@builtin(global_invocation_id) gid: vec3u, @builtin(local_invocation_index) lane: u32) {
  let i=gid.x;
  var alive=0u;
  var center: vec2f;
  var axis0: vec2f;
  var axis1: vec2f;
  var color: vec4f;
  var depth: f32;
  if(i<arrayLength(&rgba)){
    color=unpack4x8unorm(rgba[i]);
    let p=i*3u;
    let q=i*6u;
    let pos=vec3f(xyz[p],xyz[p+1u],xyz[p+2u]);
    let sigma=mat3x3f(
      vec3f(cov[q],cov[q+1u],cov[q+2u]),
      vec3f(cov[q+1u],cov[q+3u],cov[q+4u]),
      vec3f(cov[q+2u],cov[q+4u],cov[q+5u]));
    let x=camera.x.xyz;
    let y=camera.y.xyz;
    let scale=camera.screen.z;
    let ndc=vec2f(2.0,-2.0)/camera.screen.xy;
    let origin=vec2f(camera.x.w,camera.y.w);
    center=(origin + scale*vec2f(dot(pos,x),dot(pos,y)))*ndc + vec2f(-1.0,1.0);
    // Smaller camera-space Z is nearer. Positive float bits sort back to front.
    depth=camera.z.w-dot(pos,camera.z.xyz);
    // The classroom and later cards carry precomputed world covariance.
    // Keep the previous compensation for their offline subsampling.
    let factor=abs(camera.screen.w);
    let variance=scale*scale*select(1.0,min(5.0,sqrt(factor))*1.16,factor>0.0);
    if(factor>0.0){color.a=min(1.0,color.a*1.22);}
    let xx=dot(x,sigma*x)*variance+0.32;
    let xy=dot(x,sigma*y)*variance;
    let yy=dot(y,sigma*y)*variance+0.32;
    let mid=0.5*(xx+yy);
    let radius=length(vec2f(0.5*(xx-yy),xy));
    let major=mid+radius;
    let minor=max(0.1,mid-radius);
    // Pick the more stable eigenvector for horizontal and vertical ellipses.
    var axis=vec2f(1,0);
    if(radius>1e-7){
      axis=normalize(select(vec2f(xy,major-xx),vec2f(major-yy,xy),xx>=yy));
    }
    axis0=sqrt(2.0*major)*axis*ndc;
    axis1=sqrt(2.0*minor)*vec2f(axis.y,-axis.x)*ndc;
    let bound=(abs(axis0)+abs(axis1))*sqrt(log(max(1.0,255.0*color.a)));
    // In the classroom remove only the two walls nearest the observer.
    let wallX=abs(camera.z.x)>0.09 && (pos.x+0.176)*-sign(camera.z.x)>1.32;
    let wallY=abs(camera.z.y)>0.09 && (pos.y-0.4)*-sign(camera.z.y)>1.64;
    let cut=camera.screen.w<0.0 && pos.z> -0.32 && (wallX||wallY);
    if(!cut && color.a>1.0/255.0 && xx*yy-xy*xy>0.0001 && all(abs(center)<vec2f(1.0)+bound)){alive=1u;}
  }

  // One allocation per workgroup. All lanes participate, including the tail.
  scan[lane]=alive;
  workgroupBarrier();
  for(var step=1u;step<256u;step*=2u){
    let add=select(0u,scan[lane-min(lane,step)],lane>=step);
    workgroupBarrier();
    scan[lane]+=add;
    workgroupBarrier();
  }
  if(lane==0u && scan[255]>0u){base=atomicAdd(&count,scan[255]);}
  workgroupBarrier();
  if(alive==1u){
    let j=base+scan[lane]-1u;
    points[j]=Splat(pack2x16float(axis0),pack2x16float(axis1),pack2x16float(center));
    colors[j]=vec2u(pack2x16float(color.rg),pack2x16float(color.ba));
    keys[j]=bitcast<u32>(depth);
    ids[j]=j;
  }
}`;

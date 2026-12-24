// Local-only, best-effort browser capabilities; no hardware fingerprint is sent anywhere.
export function inspectGL(canvas,kind){
 let gl;
 try{
  gl=canvas.getContext(kind,{failIfMajorPerformanceCaveat:false});
  if(!gl)return {available:false};
  const ext=gl.getExtension('WEBGL_debug_renderer_info');
  const renderer=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null;
  return {available:true,vendor:gl.getParameter(gl.VENDOR),renderer:gl.getParameter(gl.RENDERER),
   unmaskedVendor:ext?gl.getParameter(ext.UNMASKED_VENDOR_WEBGL):null,unmaskedRenderer:renderer,
   version:gl.getParameter(gl.VERSION),maxTextureSize:gl.getParameter(gl.MAX_TEXTURE_SIZE),
   softwareHint:renderer? /swiftshader|llvmpipe|softpipe|software rasterizer/i.test(renderer):null};
 }catch(e){return {available:false,error:String(e.message||e)};}
 finally{try{gl?.getExtension('WEBGL_lose_context')?.loseContext();}catch{}}
}
export async function inspectGPU(nav){
 if(!nav.gpu)return {api:false,adapter:false};
 try{
  const adapter=await nav.gpu.requestAdapter();
  if(!adapter)return {api:true,adapter:false};
  const info=adapter.info??(adapter.requestAdapterInfo?await adapter.requestAdapterInfo():{});
  const identity={};for(const k of ['vendor','architecture','device','description','isFallbackAdapter'])identity[k]=info?.[k]??null;
  return {api:true,adapter:true,identity,features:[...adapter.features].sort(),
   maxBufferSize:adapter.limits.maxBufferSize,maxStorageBufferBindingSize:adapter.limits.maxStorageBufferBindingSize};
 }catch(e){return {api:true,adapter:false,error:String(e.message||e)};}
}
export async function collectContext(makeCanvas,nav=navigator){
 const webgl=inspectGL(makeCanvas(),'webgl'),webgl2=inspectGL(makeCanvas(),'webgl2');
 return {webgl,webgl2,webgpu:await inspectGPU(nav)};
}
function withTimeout(p,ms){let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Probe timed out')),ms)})]).finally(()=>clearTimeout(timer));}
async function probeWorker(){
 if(typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined')return {available:false,reason:'Worker or OffscreenCanvas missing'};
 let worker;
 try{
  worker=new Worker(new URL('./hardware-worker.js?v=1',import.meta.url),{type:'module'});
  return await withTimeout(new Promise((resolve,reject)=>{
   worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(Error(e.message||'Worker probe failed'));worker.onmessageerror=()=>reject(Error('Invalid worker reply'));
  }),10000);
 }catch(e){return {available:false,reason:e.message};}finally{worker?.terminate();}
}
export async function collectHardware(){
 const makeCanvas=()=>document.createElement('canvas');
 let main;
 try{main=await withTimeout(collectContext(makeCanvas),10000);}catch(e){main={error:e.message};}
 const worker=await probeWorker();
 return {schema:'cvmodellab-hardware-v1',capturedAt:new Date().toISOString(),
  browser:{userAgent:navigator.userAgent,secureContext:isSecureContext,logicalThreads:navigator.hardwareConcurrency??null,approxMemoryGB:navigator.deviceMemory??null,crossOriginIsolated:globalThis.crossOriginIsolated??false},
  capabilities:{worker:typeof Worker!=='undefined',offscreenCanvas:typeof OffscreenCanvas!=='undefined',imageBitmap:typeof createImageBitmap==='function',videoFrameCallback:typeof HTMLVideoElement.prototype.requestVideoFrameCallback==='function',wasm:typeof WebAssembly!=='undefined',webnn:!!navigator.ml},
  main,worker};
}

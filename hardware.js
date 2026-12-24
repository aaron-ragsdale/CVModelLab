import {collectHardware} from './hardware-probe.mjs';
const $=id=>document.getElementById(id);let profile=null;
const val=v=>v===null||v===undefined?'Not exposed':typeof v==='boolean'?v?'Yes':'No':String(v);
function rows(id,entries){const table=$(id);table.replaceChildren();for(const [k,v] of entries){const tr=table.insertRow(),th=document.createElement('th');th.scope='row';th.textContent=k;tr.append(th);tr.insertCell().textContent=val(v);}}
function renderer(ctx){const gl=ctx?.webgl2?.available?ctx.webgl2:ctx?.webgl;return gl?.available?gl.unmaskedRenderer||gl.renderer||'Not exposed':null;}
function gpu(ctx){const g=ctx?.webgpu;if(!g)return 'Not tested';return g.adapter?'Adapter available'+(g.identity?.description?' · '+g.identity.description:''):g.api?'API exposed, no adapter':'API unavailable';}
$('probe').onclick=async()=>{
 $('probe').disabled=true;$('save').disabled=true;$('state').textContent='Checking main thread and dedicated worker…';
 try{
  profile=await collectHardware();
  const b=profile.browser,c=profile.capabilities,m=profile.main,w=profile.worker;
  rows('device',[['Logical CPU threads (browser estimate)',b.logicalThreads],['Approximate RAM (GB)',b.approxMemoryGB],['Browser',b.userAgent],['Secure context',b.secureContext],['WebAssembly API',c.wasm],['WebNN API',c.webnn],['ImageBitmap',c.imageBitmap],['Video frame callback',c.videoFrameCallback],['OffscreenCanvas',c.offscreenCanvas]]);
  rows('graphics',[['Main WebGL / WebGL2',val(m.webgl?.available)+' / '+val(m.webgl2?.available)],['Main renderer',renderer(m)],['Main WebGPU',gpu(m)],['Worker started',w.available],['Worker WebGL / WebGL2',val(w.webgl?.available)+' / '+val(w.webgl2?.available)],['Worker renderer',renderer(w)],['Worker WebGPU',gpu(w)],['Worker probe note',w.reason||'Completed']]);
  $('raw').textContent=JSON.stringify(profile,null,2);$('results').hidden=false;$('save').disabled=false;
  $('state').textContent='Profile complete. Treat renderer strings as browser-reported, not proof of GPU-only execution.';
 }catch(e){$('state').textContent='Profile failed: '+e.message;}finally{$('probe').disabled=false;}
};
$('save').onclick=()=>{if(!profile)return;const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(profile,null,2)],{type:'application/json'}));a.href=url;a.download='hardware-profile.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};

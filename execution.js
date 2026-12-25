import {MODES,latestDue,summarizeExecution,percentile,repeatTimeline} from './execution-metrics.mjs';
import {collectHardware} from './hardware-probe.mjs';
const $=id=>document.getElementById(id),video=$('exec-video'),view=$('exec-view'),ctx=view.getContext('2d');
const VERSION='0.10.36-rc.20260613',CDN='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@'+VERSION;
let stream=null,frames=[],captures=[],results=[],mode='off',epoch=0,clipInfo=null,libraryPromise,activeWorker=null,nextRun=1;
const checked=()=>[...document.querySelectorAll('#exec-mode-list input:checked')].map(x=>x.value);
const message=text=>$('exec-status').textContent=text;
function controls(){
 const busy=mode==='running'||mode==='capturing'||mode==='opening';
 $('camera-start').disabled=busy||mode==='live';
 $('capture').disabled=mode!=='live';
 $('camera-stop').disabled=mode==='off'||mode==='running';
 $('run').disabled=mode!=='ready'||!checked().length;
 $('model').disabled=busy;$('repeats').disabled=busy;document.querySelectorAll('#exec-mode-list input').forEach(x=>x.disabled=busy);
 $('save-json').disabled=mode==='running'||!results.length;$('save-csv').disabled=mode==='running'||!results.length;
 $('empty').hidden=mode!=='off'&&mode!=='opening';video.hidden=!['live','capturing'].includes(mode);
 view.hidden=!['ready','running'].includes(mode);$('exec-prompt').hidden=mode!=='capturing';
}
document.querySelectorAll('#exec-mode-list input').forEach(x=>x.onchange=controls);
function stopCamera(){stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;}
function clearCapture(){epoch++;stopCamera();frames=[];clipInfo=null;mode='off';$('capture-status').textContent='No recording yet.';controls();}
$('camera-stop').onclick=clearCapture;
window.addEventListener('pagehide',()=>{epoch++;stopCamera();activeWorker?.terminate();});
$('camera-start').onclick=async()=>{
 const token=++epoch;mode='opening';controls();
 try{
  let s=await navigator.mediaDevices.getUserMedia({audio:false,video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30},facingMode:'user'}});
  if(token!==epoch){s.getTracks().forEach(t=>t.stop());return;}
  stream=s;video.srcObject=stream;await video.play();if(token!==epoch)return;
  if(!video.videoWidth||!video.videoHeight)throw Error('No decoded video dimensions');
  frames=[];clipInfo=null;mode='live';$('capture-status').textContent=video.videoWidth+' × '+video.videoHeight+' · ready';controls();
 }catch(e){if(token===epoch){clearCapture();$('capture-status').textContent='Camera error: '+e.message;}}
};
$('capture').onclick=()=>{
 if(mode!=='live')return;
 const token=++epoch,start=performance.now()+3000,cameraW=video.videoWidth,cameraH=video.videoHeight;
 const scale=Math.min(1,640/cameraW,480/cameraH),w=Math.round(cameraW*scale),h=Math.round(cameraH*scale);
 const useNative=typeof video.requestVideoFrameCallback==='function';
 let presented=null,last=-1,first=null,firstBrowser=null,handle=null,timer=null;
 frames=[];mode='capturing';controls();
 function finish(error){
  clearInterval(timer);if(handle!==null){if(useNative)video.cancelVideoFrameCallback(handle);else cancelAnimationFrame(handle);}
  stopCamera();if(error||frames.length<3){clearCapture();$('capture-status').textContent=error||'Capture incomplete; try again.';return;}
  const intervals=frames.slice(1).map((f,i)=>f.offset-frames[i].offset);
  const period=percentile(intervals,.5)||33.333,duration=frames.at(-1).offset+period;
  clipInfo={id:'clip-'+Date.now(),width:w,height:h,cameraW,cameraH,observation:useNative?'video callback clock':'playback time via rAF',frames:frames.length,durationMs:duration,sourceIntervalsMs:intervals,offsetsMs:frames.map(f=>f.offset)};
  captures.push(clipInfo);view.width=w;view.height=h;$('screen').style.aspectRatio=w+'/'+h;
  ctx.drawImage(frames[0].image,0,0);mode='ready';$('capture-status').textContent=frames.length+' captured frames · '+w+' × '+h+' · '+(duration/1000).toFixed(2)+' s';controls();
 }
 function tick(){
  if(token!==epoch){clearInterval(timer);return;}
  if(document.hidden){finish('Capture interrupted by hidden tab.');return;}
  const t=performance.now()-start;
  if(t>=4000){finish();return;}
  $('exec-prompt').textContent=t<0?'Get ready · '+Math.ceil(-t/1000):t<2000?'Hold still':'Reach quickly';
 }
 function collect(now,meta){
  if(token!==epoch||mode!=='capturing')return;
  handle=useNative?video.requestVideoFrameCallback(collect):requestAnimationFrame(collect);
  if(document.hidden||now<start||now>=start+4000||frames.length>=120||video.readyState<2)return;
  // Some iPad streams report mediaTime=0 for every presented frame.
  if(useNative && Number.isFinite(meta?.presentedFrames)){
   if(meta.presentedFrames===presented)return;
   presented=meta.presentedFrames;
  }
  const media=useNative?now:video.currentTime*1000;
  if(media<=last||media-last<23)return;
  if(video.videoWidth!==cameraW||video.videoHeight!==cameraH){finish('Camera dimensions changed.');return;}
  last=media;first??=media;firstBrowser??=now;
  const image=document.createElement('canvas');image.width=w;image.height=h;image.getContext('2d').drawImage(video,0,0,w,h);
  frames.push({image,offset:media-first,observedOffset:now-firstBrowser});
 }
 tick();timer=setInterval(tick,35);handle=useNative?video.requestVideoFrameCallback(collect):requestAnimationFrame(collect);
};
function getLibrary(){
 if(!libraryPromise)libraryPromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src=CDN+'/vision_bundle.js';
  script.onload=()=>{const api=typeof Vision!=='undefined'?Vision:globalThis.Vision;if(api)resolve(api);else reject(Error('MediaPipe classic bundle did not expose Vision'));};
  script.onerror=()=>{script.remove();reject(Error('Could not load pinned MediaPipe bundle'));};document.head.append(script);
 }).catch(e=>{libraryPromise=null;throw e;});
 return libraryPromise;
}
function modelURL(model){const n='pose_landmarker_'+model;return 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/'+n+'/float16/1/'+n+'.task';}
function wrists(result){const p=result.landmarks[0]||[];return [15,16].map(i=>{let q=p[i];return q&&q.visibility>=.55&&(q.presence??1)>=.5&&q.x>=0&&q.x<=1&&q.y>=0&&q.y<=1?{x:q.x,y:q.y}:null;});}
async function mainAdapter(model,delegate){
 const api=await getLibrary(),wasm=await api.FilesetResolver.forVisionTasks(CDN+'/wasm'),canvas=document.createElement('canvas');
 const d=await api.PoseLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:modelURL(model),delegate},canvas,runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:.5,minPosePresenceConfidence:.5,minTrackingConfidence:.5});
 return {async infer(bitmap,media){try{const t=performance.now(),r=d.detectForVideo(bitmap,media);return {inferenceMs:performance.now()-t,wrists:wrists(r)};}finally{bitmap.close();}},async close(){try{d.close();}finally{canvas.width=canvas.height=0;}}};
}
async function workerAdapter(model,delegate){
 if(typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined')throw Error('Worker or OffscreenCanvas unsupported');
 const worker=new Worker(new URL('./execution-worker.js?v=1',import.meta.url));activeWorker=worker;
 let id=0,pending=null,closed=false;
 function fail(error){if(pending){clearTimeout(pending.timer);pending.reject(error);pending=null;}}
 worker.onmessage=e=>{
  if(!pending||pending.id!==e.data.id)return;
  const p=pending;pending=null;clearTimeout(p.timer);
  if(e.data.ok)p.resolve(e.data);else p.reject(Error(e.data.error));
 };
 worker.onerror=e=>{fail(Error(e.message||'Worker failed'));};
 worker.onmessageerror=()=>fail(Error('Worker message could not be decoded'));
 function request(type,fields={},transfer=[],timeout=30000){
  return new Promise((resolve,reject)=>{
   if(closed||pending){reject(Error('Worker unavailable or busy'));return;}
   const current=++id;pending={id:current,resolve,reject,timer:setTimeout(()=>fail(Error(type+' timed out')),timeout)};
   try{worker.postMessage({id:current,type,...fields},transfer);}catch(e){fail(e);}
  });
 }
 async function close(){closed=true;fail(Error('Worker terminated'));worker.terminate();if(activeWorker===worker)activeWorker=null;}
 try{await request('init',{model,delegate},[],120000);}
 catch(e){await close();throw e;}
 return {async infer(bitmap,media){try{return await request('frame',{bitmap,media},[bitmap]);}catch(e){try{bitmap.close();}catch{}throw e;}},close};
}
function bounded(task,ms,label,dispose){
 return new Promise((resolve,reject)=>{
  let expired=false;
  const timer=setTimeout(()=>{expired=true;reject(Error(label+' timed out'));},ms);
  task.then(value=>{
   clearTimeout(timer);
   if(expired)Promise.resolve().then(()=>dispose?.(value)).catch(()=>{});
   else resolve(value);
  },err=>{clearTimeout(timer);reject(err);});
 });
}
const prepare=image=>bounded(createImageBitmap(image),5000,'Frame preparation',b=>b.close());
function render(frame,points){
 ctx.drawImage(frame.image,0,0);
 for(const p of points||[]){if(!p)continue;ctx.beginPath();ctx.arc(p.x*view.width,p.y*view.height,6,0,Math.PI*2);ctx.fillStyle='#63ffcf';ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#17201d';ctx.stroke();}
}
// The same bitmap-transfer preparation is used for both adapters. No queued work.
async function runPaced(adapter,clip,repeats){
 const duration=clip.durationMs*repeats,samples=[],gaps=[];
 const timeline=repeatTimeline(frames,clip.durationMs,repeats);
 let lastDraw=-1,lastSent=-1,previousTick=null,busy=false,latest=[],failure=null,pending=null,interrupted=false,done=false;
 const started=performance.now();
 const visibility=()=>{if(document.hidden)interrupted=true;};
 document.addEventListener('visibilitychange',visibility);
 async function submit(index){
  busy=true;lastSent=index;
  const nominal=started+timeline[index].offset,prepStart=performance.now();
  try{
   const bitmap=await prepare(timeline[index].image),prepared=performance.now();
   const r=await adapter.infer(bitmap,1000+timeline[index].offset),returned=performance.now();
   latest=r.wrists;
   samples.push({frame:index+1,sourceOffsetMs:timeline[index].offset,prepareMs:prepared-prepStart,inferenceMs:r.inferenceMs,roundTripMs:returned-prepared,ageMs:returned-nominal,wrists:r.wrists});
  }catch(e){failure=e;}finally{busy=false;}
 }
 try{
  await new Promise(resolve=>{
   function tick(now){
    if(done)return;
    if(previousTick!==null)gaps.push(now-previousTick);previousTick=now;
    const elapsed=Math.max(0,now-started);
    if(document.hidden||interrupted||failure||elapsed>=duration){done=true;resolve();return;}
    const i=latestDue(timeline,elapsed,lastDraw);
    if(i>=0){lastDraw=i;render(timeline[i],latest);}
    if(!busy&&i>lastSent){pending=submit(i);}
    requestAnimationFrame(tick);
   }
   // A hidden tab can stop rAF; polling only ensures an interrupted run terminates.
   const watchdog=setInterval(()=>{if(!done && performance.now()-started>duration+5000)failure=Error('Replay stalled');
   if(document.hidden||interrupted||failure){done=true;clearInterval(watchdog);resolve();}else if(done)clearInterval(watchdog);},100);
   requestAnimationFrame(tick);
  });
  if(pending)await pending;
  if(failure)throw failure;
  if(interrupted||document.hidden)throw Error('Tab became hidden; repeat while visible');
  if(!samples.length)throw Error('No inference result during replay');
  const windows=[];for(let start=0;start<duration;start+=10000){
   const end=Math.min(start+10000,duration),s=samples.filter(r=>r.sourceOffsetMs>=start&&r.sourceOffsetMs<end),available=timeline.filter(f=>f.offset>=start&&f.offset<end).length;
   windows.push({startMs:start,endMs:end,submitted:s.length,available,effectiveHz:s.length/((end-start)/1000),p95InferenceMs:percentile(s.map(r=>r.inferenceMs)),p95AgeMs:percentile(s.map(r=>r.ageMs))});
  }
  return {durationMs:duration,repeats,windows,samples,renderGapsMs:gaps,...summarizeExecution(samples,gaps,timeline.length,duration)};
 }finally{done=true;document.removeEventListener('visibilitychange',visibility);}
}
$('run').onclick=async()=>{
 if(mode!=='ready'||document.hidden)return;
 const selected=MODES.filter(c=>checked().includes(c.id)),model=$('model').value,clip=clipInfo,repeats=Number($('repeats').value);
 mode='running';controls();
 let completed=0;
 try{
 for(const [index,c] of selected.entries()){
  const progress=stage=>message((index+1)+'/'+selected.length+' · '+c.label+' · '+stage);
  progress('Initializing…');
  await new Promise(r=>setTimeout(r,100));
  let adapter;const row={run:nextRun++,clip:clip.id,model,mode:c.id,delegate:c.delegate,status:'pending'};
  results.push(row);
  try{
   const t=performance.now();
   adapter=await (c.worker?workerAdapter(model,c.delegate):bounded(mainAdapter(model,c.delegate),45000,"Main initialization",a=>a.close()));row.initMs=performance.now()-t;
   progress('Warming up…');
   for(let i=0;i<3;i++){const bitmap=await prepare(frames[0].image);await adapter.infer(bitmap,i*33);}
   if(document.hidden)throw Error('Tab hidden before playback');
   progress('Replaying '+repeats+' loop(s)…');
   Object.assign(row,await runPaced(adapter,clip,repeats),{status:'Completed (requested delegate)'});
  }catch(e){row.status='Failed: '+(e?.message||String(e));}
  finally{progress('Closing…');try{await adapter?.close();}catch(e){row.status+='; cleanup: '+e.message;}table();completed++;}
  if(document.hidden)break;
 }
 message((completed===selected.length?'Finished':'Interrupted because the tab was hidden')+' · '+completed+'/'+selected.length+' tested. Check results for failures.');
 }catch(e){message('Benchmark interrupted: '+e.message);}
 finally{mode='ready';controls();}
};
const fmt=n=>n==null?'—':Number(n).toFixed(1);
function table(){
 const body=$('results-table').querySelector('tbody');body.replaceChildren();
 for(const r of results){const tr=body.insertRow();for(const v of [r.run,MODES.find(c=>c.id===r.mode)?.label,r.model,fmt(r.durationMs==null?null:r.durationMs/1000),fmt(r.initMs),r.submitted==null?'—':r.submitted+' / '+(r.submitted+r.skipped),fmt(r.effectiveHz),fmt(r.medianInferenceMs),fmt(r.p95InferenceMs),fmt(r.p95AgeMs),fmt(r.p95PrepareMs),fmt(r.p95NonInferenceMs),fmt(r.renderHz),fmt(r.p95RenderGapMs),r.renderGapsOver50??'—',r.visibleWristFraction==null?'—':fmt(r.visibleWristFraction*100)+'%',r.status])tr.insertCell().textContent=v;}
 $('results-table').hidden=!results.length;
}
function download(name,content,mime){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([content],{type:mime}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('save-json').onclick=async()=>{ $('save-json').disabled=true;try{const hardware=await collectHardware();download('execution-benchmark.json',JSON.stringify({hardware,schema:'cvmodellab-execution-v1',sdkVersion:VERSION,userAgent:navigator.userAgent,logicalCores:navigator.hardwareConcurrency,deviceMemoryGB:navigator.deviceMemory??null,offscreenCanvas:typeof OffscreenCanvas!=='undefined',captures,results},null,2),'application/json');}catch(e){message('Export failed: '+e.message);}finally{$('save-json').disabled=false;}};
$('save-csv').onclick=()=>{
 const keys=['run','clip','model','mode','delegate','durationMs','repeats','initMs','submitted','skipped','effectiveHz','medianInferenceMs','p95InferenceMs','p95AgeMs','p95PrepareMs','p95RoundTripMs','p95NonInferenceMs','renderHz','p95RenderGapMs','renderGapsOver50','visibleWristFraction','status'];
 const q=v=>'"'+String(v??'').replaceAll('"','""')+'"';download('execution-benchmark.csv',[keys.join(','),...results.map(r=>keys.map(k=>q(r[k])).join(','))].join('\r\n'),'text/csv');
};
controls();

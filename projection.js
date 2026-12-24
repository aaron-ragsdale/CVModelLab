import {SIDES,DEFAULTS,summarize} from './temporal.mjs';
import {ANCHORS as POLICIES,PROJECTION_DEFAULTS,createAnchorStream} from './hand-projection.mjs';
const $=id=>document.getElementById(id),video=$('preview'),canvas=$('annotate'),ctx=canvas.getContext('2d');
const staging=document.createElement('canvas'),stage=staging.getContext('2d');
const taskText={stationary:'Hold both wrists as still as possible',rotation:'Rotate hands while holding wrists still',slow:'Reach slowly and horizontally',rapid:'Make quick lateral reaches',reverse:'Reach, then quickly reverse direction',edge:'Reach near the outer edges of the frame',face:'Cross one arm in front of your face repeatedly',cross:'Cross and uncross both arms',reentry:'Move hands out of frame, then return'};
const labels={fingers:'Fingertip average',wrist:'Raw wrist',wristEuro:'Wrist · One Euro',wristKalman:'Wrist · Kalman',wristHybrid:'Wrist · Hybrid',projected:'Projected raw',projectedGuarded:'Projected guarded',projectedEuro:'Projected guarded + One Euro'},colors={fingers:'#ec4899',wrist:'#f59e0b',wristEuro:'#06b6d4',wristKalman:'#8b5cf6',wristHybrid:'#16a34a',projected:'#ef4444',projectedGuarded:'#facc15',projectedEuro:'#38bdf8'};
function evaluate(samples,w,h,options){
 const start=performance.now(),stream=createAnchorStream(w,h,options),outputs=Object.fromEntries(POLICIES.map(p=>[p,{left:[],right:[]}])),geometry=[];
 for(const sample of samples){
  const frame=stream.step(sample);geometry.push(frame.geometry);
  for(const p of POLICIES)for(const side of Object.keys(SIDES))outputs[p][side].push(frame.anchors[p][side]);
 }
 return {outputs,geometry,sharedWorkMs:performance.now()-start,config:stream.config};
}
let mode='off',epoch=0,stream=null,worker=null,pending=null,requestId=0,session=null,result=null,annotations=[],snapshots=[],exported=false;
const status=s=>$('status').textContent=s;
function controls(){
 const active=mode==='live'||mode==='recording'||mode==='opening',busy=mode==='recording'||mode==='opening';
 $('start').disabled=active;$('record').disabled=mode!=='live';$('stop').disabled=!active;
 for(const id of ['model','delegate'])$(id).disabled=active;
 for(const id of ['duration','task'])$(id).disabled=busy;
 $('evaluate').disabled=busy||!session;$('export-csv').disabled=busy||!result;$('export-json').disabled=busy||!session;
 $('snapshot').disabled=busy||!snapshots.length;$('clear-label').disabled=busy||!snapshots.length;
 $('preview').hidden=!active;$('empty').hidden=active;$('cue').hidden=mode!=='recording';
 $('annotate').hidden=!snapshots.length;
}
function close(){
 if(pending){clearTimeout(pending.timer);pending.reject(Error('Capture stopped'));pending=null;}
 worker?.terminate();worker=null;stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;
}
function stop(message='Camera stopped.'){
 epoch++;close();mode='off';controls();status(message);
}
$('stop').onclick=()=>stop(mode==='recording'?'Capture cancelled. Previous completed clip, if any, is retained.':'Camera stopped.');
window.addEventListener('pagehide',()=>{epoch++;close();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&mode==='recording')stop('Capture interrupted: tab hidden. Repeat with this tab visible.');});
function rpc(type,fields={},transfer=[],timeout=10000){
 return new Promise((resolve,reject)=>{
  if(!worker||pending){reject(Error('Worker not available or busy'));return;}
  const id=++requestId;
  function fail(err){if(pending?.id===id){clearTimeout(pending.timer);pending=null;reject(err);}}
  pending={id,resolve,reject,timer:setTimeout(()=>fail(Error(type+' timed out')),timeout)};
  try{worker.postMessage({id,type,...fields},transfer);}catch(err){fail(err);}
 });
}
function setupWorker(){
 if(typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined'||typeof createImageBitmap!=='function')throw Error('Worker, OffscreenCanvas or ImageBitmap unsupported');
 worker=new Worker(new URL('./temporal-worker.js?v=1',import.meta.url));
 worker.onmessage=e=>{
  if(!pending||e.data.id!==pending.id)return;
  const p=pending;pending=null;clearTimeout(p.timer);if(e.data.ok)p.resolve(e.data);else p.reject(Error(e.data.error));
 };
 worker.onerror=e=>{if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(Error(e.message||'Worker failure'));}else stop('Worker stopped unexpectedly.');};
 worker.onmessageerror=()=>stop('Worker message could not be decoded.');
}
$('start').onclick=async()=>{
 if(mode!=='off')return;const token=++epoch;mode='opening';controls();status('Requesting camera and loading pinned worker model…');
 try{
  const s=await navigator.mediaDevices.getUserMedia({audio:false,video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30},facingMode:'user'}});
  if(token!==epoch){s.getTracks().forEach(t=>t.stop());return;}
  stream=s;video.srcObject=s;await video.play();if(token!==epoch)return;
  setupWorker();await rpc('init',{model:$('model').value,delegate:$('delegate').value},[],120000);if(token!==epoch)return;
  const scale=Math.min(1,640/video.videoWidth,480/video.videoHeight);staging.width=Math.round(video.videoWidth*scale);staging.height=Math.round(video.videoHeight*scale);
  if(!staging.width||!staging.height)throw Error('Camera dimensions unavailable');
  mode='live';controls();status('Ready. Select a task and record. Input is '+staging.width+' × '+staging.height+'.');
 }catch(e){if(token===epoch)stop('Setup failed: '+e.message+'. No automatic fallback; try CPU or another browser.');}
};
function sleep(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
function currentFrame(){stage.drawImage(video,0,0,staging.width,staging.height);}
async function bitmap(){currentFrame();return createImageBitmap(staging);}
$('record').onclick=async()=>{
 if(mode!=='live'||document.hidden)return;
 if(session&&!exported&&!confirm('The previous recording has not been exported. Replace it?'))return;
 const token=epoch,task=$('task').value,duration=Number($('duration').value)*1000,model=$('model').value,delegate=$('delegate').value,w=staging.width,h=staging.height,cameraW=video.videoWidth,cameraH=video.videoHeight;
 let samples=[],newSnapshots=[],seen=0,skipped=0,firstMedia=null,lastMedia=-1,lastSnapshot=-Infinity,inflight=null,frameHandle=null,earlyError=null;
 mode='recording';controls();status('Warming up on three camera images, then a 3-second countdown.');
 try{
  for(let i=0;i<3;i++){
   const b=await bitmap();if(token!==epoch){b.close();return;}
   try{await rpc('frame',{bitmap:b,t:i*33},[b]);}catch(e){try{b.close();}catch{}throw e;}if(token!==epoch)return;
  }
  for(let i=3;i>=1;i--){if(token!==epoch)return;$('cue').textContent='Get ready · '+i;await sleep(1000);}
  if(token!==epoch)return;
  const native=typeof video.requestVideoFrameCallback==='function',started=performance.now();
  const cancel=()=>{if(frameHandle!==null){if(native)video.cancelVideoFrameCallback(frameHandle);else cancelAnimationFrame(frameHandle);frameHandle=null;}};
  const schedule=fn=>native?video.requestVideoFrameCallback(fn):requestAnimationFrame(fn);
  async function submit(t,elapsed,snapshot){
   let b;
   try{
    b=await createImageBitmap(staging);if(token!==epoch){b.close();return;}
    const r=await rpc('frame',{bitmap:b,t:1000+t},[b]);if(token!==epoch)return;
    const index=samples.length;samples.push({t,elapsed,landmarks:r.landmarks,inferMs:r.inferMs});
    if(snapshot)newSnapshots.push({index,image:snapshot});
   }catch(e){try{b?.close();}catch{}if(token===epoch)earlyError=e;}
   finally{inflight=null;}
  }
  await new Promise(resolve=>{
   let finished=false;
   const finish=()=>{if(finished)return;finished=true;cancel();clearInterval(timer);resolve();};
   const timer=setInterval(()=>{if(token!==epoch||earlyError||document.hidden||performance.now()-started>=duration)finish();},40);
   const tick=(now,meta)=>{
    if(finished)return;
    if(token!==epoch||earlyError||document.hidden||now-started>=duration){finish();return;}
    frameHandle=schedule(tick);if(video.readyState<2)return;
    const media=(meta?.mediaTime??video.currentTime)*1000;
    if(media<=lastMedia)return;lastMedia=media;seen++;
    if(inflight){skipped++;return;}
    if(video.videoWidth!==cameraW||video.videoHeight!==cameraH){earlyError=Error('Camera resolution changed');return;}
    firstMedia??=media;const t=media-firstMedia;currentFrame();
    let shot=null;
    if(t-lastSnapshot>=500){shot=document.createElement('canvas');shot.width=w;shot.height=h;shot.getContext('2d').drawImage(staging,0,0);lastSnapshot=t;}
    inflight=submit(t,now-started,shot);
   };
   $('cue').textContent=taskText[task];frameHandle=schedule(tick);
  });
  if(inflight)await inflight;if(token!==epoch)return;
  if(earlyError)throw earlyError;
  if(samples.length<5)throw Error('Too few observations');
  // Stop and release worker; each new recording starts from a fresh VIDEO model.
  close();mode='off';session={schema:'cvmodellab-projected-hand-v1',task,model,delegate,version:'0.10.36-rc.20260613',capturedAt:new Date().toISOString(),cameraW,cameraH,w,h,durationMs:duration,observedFrames:seen,skippedWhileBusy:skipped,frameCallback:native?'video':'animation fallback',samples};
  snapshots=newSnapshots;annotations=[];result=null;exported=false;$('result-table').hidden=true;$('snapshot').max=String(Math.max(0,snapshots.length-1));$('snapshot').value='0';
  $('capture-meta').textContent=samples.length+' model results / '+seen+' observed frames · '+skipped+' busy skips · '+w+'×'+h;
  status('Capture complete. All eight anchors evaluate the exact same retained pose observations. Export before recording again.');
  controls();runEvaluation();
 }catch(e){if(token===epoch)stop('Capture failed: '+e.message);}
};
function config(){
 const v={};for(const k of ['extension','cutoff','beta','measurementNoise','accelerationNoise']){
  if(!$(k).checkValidity()||$(k).value==='')throw Error('Check '+k+' input');
  v[k]=Number($(k).value);
 }
 return v;
}
function fmt(v){return v==null?'—':Number(v).toFixed(2);}
function runEvaluation(){
 if(!session)return;
 try{
  result=null;$('result-table').hidden=true;
  result=evaluate(session.samples,session.w,session.h,config());exported=false;
  $('filter-note').textContent='Evaluated matched causal anchors using source timestamps. Shared calculation time covers every anchor and is not live latency. Unavailable measurements are not reconstructed except bounded hybrid wrist predictions.';
  renderResults();review();controls();
 }catch(e){$('filter-note').textContent='Evaluation failed: '+e.message+'. Captured observations are retained. Correct the settings and re-evaluate, or export JSON.';controls();}
}
$('evaluate').onclick=runEvaluation;
$('defaults').onclick=()=>{for(const k of ['extension','cutoff','beta','measurementNoise','accelerationNoise'])$(k).value=({...DEFAULTS,...PROJECTION_DEFAULTS})[k];if(session&&mode!=='recording'&&mode!=='opening')runEvaluation();};
function stats(){
 const common=[];
 for(const side of Object.keys(SIDES))for(let i=1;i<session.samples.length;i++){
  if(session.samples[i].t-session.samples[i-1].t<=100&&POLICIES.every(p=>result.outputs[p][side][i-1].point&&result.outputs[p][side][i].point))common.push({side,i});
 }
 return Object.fromEntries(POLICIES.map(p=>{
  const v=summarize(session.samples,result.outputs[p],result.outputs.wrist,annotations,session.task==='stationary');
  v.rejected+=Object.values(result.outputs[p]).flat().filter(r=>['forearm collapse','forearm stretch','degenerate forearm'].includes(r.reason)).length;
  v.commonStepPairs=common.length;v.commonOver60=common.filter(({side,i})=>{const a=result.outputs[p][side][i-1].point,b=result.outputs[p][side][i].point;return Math.hypot(b.x-a.x,b.y-a.y)>60;}).length;
  v.perSide=Object.fromEntries(Object.keys(SIDES).map(side=>[side,{valid:result.outputs[p][side].filter(r=>r.point).length,possible:session.samples.length,predicted:result.outputs[p][side].filter(r=>r.source==='predicted').length}]));
  return [p,v];
 }));
}
function renderResults(){
 const body=$('result-table').querySelector('tbody');body.replaceChildren();
 for(const [p,v] of Object.entries(stats())){
  const tr=body.insertRow();
  for(const x of [labels[p],fmt(v.coverage*100)+'%',v.predicted+' / '+v.rejected,fmt(v.stepMedian)+' / '+fmt(v.stepP95),v.stepOver60,v.commonOver60+' / '+v.commonStepPairs,fmt(v.stationaryRms),fmt(v.rawRms)+' / '+v.rawPairs,fmt(v.referenceRms)+' / '+v.referencePairs+' of '+v.referenceCount,fmt(result.sharedWorkMs)])tr.insertCell().textContent=x;
 }
 $('result-table').hidden=false;
}
function review(){
 if(!snapshots.length||!result)return;
 const shot=snapshots[Number($('snapshot').value)],side=$('side').value,idx=shot.index;
 canvas.width=session.w;canvas.height=session.h;ctx.drawImage(shot.image,0,0);
 if($('overlay').checked)for(const p of POLICIES){
  if($('anchorView').value!=='all'&&$('anchorView').value!==p)continue;
  const r=result.outputs[p][side][idx];if(!r.point)continue;
  ctx.beginPath();ctx.arc(r.point.x,r.point.y,p==='wrist'?7:4,0,Math.PI*2);ctx.strokeStyle=colors[p];ctx.fillStyle=colors[p];ctx.lineWidth=2;
  if(r.source==='predicted')ctx.setLineDash([3,3]);if(p==='wrist'||r.source==='predicted')ctx.stroke();else ctx.fill();ctx.setLineDash([]);
 }
 for(const a of annotations.filter(a=>a.index===idx)){
  ctx.beginPath();ctx.arc(a.x,a.y,9,0,Math.PI*2);ctx.strokeStyle='#000';ctx.lineWidth=4;ctx.stroke();ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke();
 }
 $('review-status').textContent='Snapshot '+(Number($('snapshot').value)+1)+' / '+snapshots.length+' · source '+(session.samples[idx].t/1000).toFixed(2)+' s · '+annotations.length+' reference labels. '+(annotations.some(a=>a.index===idx&&a.side===side)?'Selected palm center labeled.':'Selected palm center unlabeled.');
}
$('snapshot').oninput=review;$('side').onchange=review;$('overlay').onchange=review;$('anchorView').onchange=review;
canvas.onclick=e=>{
 if(!session||!result||!snapshots.length||mode==='recording')return;
 const rect=canvas.getBoundingClientRect(),idx=snapshots[Number($('snapshot').value)].index,side=$('side').value;
 const x=(e.clientX-rect.left)*canvas.width/rect.width,y=(e.clientY-rect.top)*canvas.height/rect.height;
 annotations=annotations.filter(a=>a.index!==idx||a.side!==side);annotations.push({index:idx,side,x,y});exported=false;review();renderResults();
};
$('clear-label').onclick=()=>{if(!snapshots.length)return;const idx=snapshots[Number($('snapshot').value)].index;annotations=annotations.filter(a=>a.index!==idx||a.side!==$('side').value);exported=false;review();renderResults();};
function download(name,content,mime){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([content],{type:mime}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
$('export-json').onclick=()=>{
 if(!session)return;
 const data={...session,...(result??{}),annotations,summary:result?stats():null,snapshotIndices:snapshots.map(s=>s.index),note:'Raw landmark coordinates and labels; no video/images. User-controlled private export. No ground truth for unlabeled frames.'};
 download('projected-hand-'+session.task+'-'+session.capturedAt.replaceAll(':','-')+'.json',JSON.stringify(data,null,2),'application/json');exported=true;
};
$('export-csv').onclick=()=>{
 if(!session||!result)return;const rows=[];
 for(let i=0;i<session.samples.length;i++)for(const side of Object.keys(SIDES))for(const p of POLICIES){
  const s=session.samples[i],v=result.outputs[p][side][i],raw=result.outputs.wrist[side][i].point,a=annotations.find(a=>a.index===i&&a.side===side);
  rows.push({task:session.task,model:session.model,delegate:session.delegate,frame:i+1,media_ms:s.t,side,policy:p,x:v.point?.x,y:v.point?.y,source:v.source,reason:v.reason,nis:v.nis,raw_x:raw?.x,raw_y:raw?.y,reference_x:a?.x,reference_y:a?.y,inference_ms:s.inferMs,image_w:session.w,image_h:session.h,extension:result.config.extension,cutoff:result.config.cutoff,beta:result.config.beta,measurement_noise:result.config.measurementNoise,acceleration_noise:result.config.accelerationNoise,forearm_px:result.geometry[i][side].forearmPx,reference_forearm_px:result.geometry[i][side].referenceForearmPx,guard_reason:result.geometry[i][side].guardReason});
 }
 const keys=Object.keys(rows[0]),q=v=>'"'+String(v??'').replaceAll('"','""')+'"';
 download('projected-hand-'+session.task+'-'+session.capturedAt.replaceAll(':','-')+'.csv',[keys.join(','),...rows.map(r=>keys.map(k=>q(r[k])).join(','))].join('\r\n'),'text/csv');
 // JSON is the complete record (all 33 landmarks, settings, summaries). Warn until saved.
 $('filter-note').textContent='CSV exported. Also export JSON to retain all raw pose landmarks and filter parameters.';
};
controls();

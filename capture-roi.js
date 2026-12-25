import './refinement-core.js?v=1';
const {SIDES,POLICIES,CONFIG,summarize}=globalThis.RefinementCore;
const $=id=>document.getElementById(id),video=$('preview'),review=$('review'),ctx=review.getContext('2d'),canvas=document.createElement('canvas'),cx=canvas.getContext('2d');
const names={native:'B · Native full frame',downsample:'C · Downsampled full frame',bodyROI:'D · Dynamic body ROI',hybrid:'E · Downsample + adaptive hand ROI'};
const cues={stationary:'Hold both wrists and hands still',rotation:'Rotate hands while holding wrists still',slow:'Reach slowly left and right',rapid:'Make rapid lateral reaches',reverse:'Reach and quickly reverse',edge:'Move hands toward image edges',face:'Cross hands in front of face',cross:'Cross and uncross arms',reentry:'Move hands out of frame and return'};
let state='off',epoch=0,stream=null,worker=null,pending=null,id=0,clip=null,results=null,runs=[],labels=[],saved=false,reviewEpoch=0;
function message(s){$('status').textContent=s;}
function controls(){
 const busy=['opening','capture','evaluate'].includes(state),camera=['opening','live','capture'].includes(state);
 $('start').disabled=state!=='off';$('record').disabled=state!=='live';$('stop').disabled=!camera&&!busy;
 $('evaluate').disabled=busy||camera||!clip;$('csv').disabled=busy||!results;$('json').disabled=busy||!results;
 for(const k of ['task','rate','resolution','cameraDevice'])$(k).disabled=busy||camera;
 for(const k of ['model','delegate','roiScale','policy'])$(k).disabled=busy;
 $('preview').hidden=!camera;$('empty').hidden=camera;$('cue').hidden=state!=='capture';
 $('progress').hidden=!['capture','evaluate'].includes(state);$('review').hidden=!clip||busy;$('frame').disabled=!clip||busy;$('clear').disabled=!clip||busy; $('condition').disabled=busy||runs.length<2;
}
function closeCamera(){stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;}
function closeWorker(){if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(Error('Evaluation cancelled'));}worker?.terminate();worker=null;}
function stop(msg){epoch++;closeCamera();closeWorker();state='off';controls();message(msg);drawReview();}
$('stop').onclick=()=>stop('Stopped. Last completed capture remains available.');
window.addEventListener('pagehide',()=>{epoch++;closeCamera();closeWorker();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state==='capture')stop('Recording interrupted because tab was hidden. Repeat with this tab visible.');});
async function listCameras(activeId){
 if(!navigator.mediaDevices?.enumerateDevices)return;
 try{
  const sel=$('cameraDevice'),selected=sel.value||activeId||'',devices=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput'&&d.deviceId);
  sel.replaceChildren(new Option('Browser default',''));
  devices.forEach((d,i)=>sel.append(new Option(d.label||'Camera '+(i+1),d.deviceId)));
  if(devices.some(d=>d.deviceId===selected))sel.value=selected;
 }catch{/* Camera list may remain unavailable until permission is granted. */}
}
listCameras();
$('start').onclick=async()=>{
 if(state!=='off')return;const token=++epoch;state='opening';controls();message('Requesting camera…');
 try{
  const w=Number($('resolution').value),selected=$('cameraDevice').value,s=await navigator.mediaDevices.getUserMedia({audio:false,video:{width:{ideal:w},height:{ideal:Math.round(w*9/16)},frameRate:{ideal:30},...(selected?{deviceId:{exact:selected}}:{facingMode:'user'})}});
  if(token!==epoch){s.getTracks().forEach(t=>t.stop());return;}
  stream=s;video.srcObject=s;await video.play();if(token!==epoch)return;
  if(!video.videoWidth||!video.videoHeight)throw Error('No camera dimensions');
  await listCameras(s.getVideoTracks()[0]?.getSettings()?.deviceId);if(token!==epoch)return;
  state='live';controls();message((s.getVideoTracks()[0]?.label||'Camera')+' · requested '+w+' × '+Math.round(w*9/16)+' · delivered '+video.videoWidth+' × '+video.videoHeight+(video.videoWidth!==w||video.videoHeight!==Math.round(w*9/16)?' (different from request). Check before recording.':'. Record the selected movement task.'));
 }catch(e){if(token===epoch)stop('Camera failed: '+e.message);}
};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const blob=()=>new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('JPEG capture failed')),'image/jpeg',.95));
$('record').onclick=async()=>{
 if(state!=='live'||document.hidden)return;if(clip&&!saved&&!confirm('Previous clip not exported. Replace it?'))return;
 const token=epoch,task=$('task').value,rate=Number($('rate').value),w=video.videoWidth,h=video.videoHeight,frames=[];
 const duration=10000;canvas.width=w;canvas.height=h;state='capture';controls();$('progress').max=duration;$('progress').value=0;
 try{
  for(let i=3;i>0;i--){if(token!==epoch)return;$('cue').textContent='Get ready · '+i;await sleep(1000);}
  if(token!==epoch)return;
  const started=performance.now(),native=typeof video.requestVideoFrameCallback==='function';
  let seen=0,skippedBusy=0,first=null,lastMedia=-Infinity,lastTaken=-Infinity,busy=null,error=null,handle=null;
  $('cue').textContent=cues[task];message('Recording source frames. Keep moving for 10 seconds.');
  await new Promise(resolve=>{
   let done=false;
   const schedule=f=>native?video.requestVideoFrameCallback(f):requestAnimationFrame(f);
   const finish=()=>{if(done)return;done=true;clearInterval(timer);if(handle!==null){if(native)video.cancelVideoFrameCallback(handle);else cancelAnimationFrame(handle);}resolve();};
   const timer=setInterval(()=>{const ms=performance.now()-started;$('progress').value=Math.min(duration,ms);if(ms>=duration||token!==epoch||error)finish();},40);
   const tick=(now,meta)=>{
    if(done)return;if(now-started>=duration||token!==epoch||error){finish();return;}handle=schedule(tick);
    if(video.readyState<2)return;
    if(video.videoWidth!==w||video.videoHeight!==h){error=Error('Camera dimensions changed');return;}
    const media=(meta?.mediaTime??video.currentTime)*1000;if(media<=lastMedia)return;lastMedia=media;seen++;
    if(media-lastTaken<1000/rate-2)return;
    if(busy){skippedBusy++;return;}lastTaken=media;first??=media;
    cx.drawImage(video,0,0,w,h);
    busy=blob().then(image=>{frames.push({t:media-first,image});}).catch(e=>{error=e;}).finally(()=>{busy=null;});
   };
   handle=schedule(tick);
  });
  if(busy)await busy;if(token!==epoch)return;if(error)throw error;if(frames.length<5)throw Error('Too few captured frames');
  const cameraLabel=stream?.getVideoTracks()[0]?.label||null;closeCamera();clip={schema:'cvmodellab-capture-roi-v1',task,rate,w,h,frames,durationMs:duration,seen,skippedBusy,frameCallback:native?'video':'animation',cameraLabel,capturedAt:new Date().toISOString(),requestedWidth:Number($('resolution').value)};
  results=null;runs=[];labels=[];saved=false;$('frame').max=String(frames.length-1);$('frame').value='0';
  $('capture-meta').textContent=frames.length+' sampled source images · '+w+'×'+h+' · '+seen+' observed frames · '+skippedBusy+' busy sampling skips';
  state='off';controls();render();await evaluate();
 }catch(e){if(token===epoch)stop('Capture failed: '+e.message);}
};
function rpc(type,fields={},transfer=[],timeout=30000){
 return new Promise((resolve,reject)=>{
  if(!worker||pending){reject(Error('Worker busy or unavailable'));return;}
  const request=++id,p={id:request,resolve,reject,timer:null};pending=p;
  const fail=e=>{if(pending!==p)return;pending=null;clearTimeout(p.timer);reject(e);};
  p.timer=setTimeout(()=>fail(Error(type+' timed out')),timeout);
  try{worker.postMessage({type,id:request,...fields},transfer);}catch(e){fail(e);}
 });
}
function openWorker(){
 if(!globalThis.Worker||!globalThis.OffscreenCanvas||!globalThis.createImageBitmap)throw Error('Worker / OffscreenCanvas / ImageBitmap unsupported');
 worker=new Worker(new URL('./capture-roi-worker.js?v=1',import.meta.url));
 worker.onmessage=e=>{const p=pending;if(!p||p.id!==e.data.id)return;pending=null;clearTimeout(p.timer);e.data.ok?p.resolve(e.data):p.reject(Error(e.data.error));};
 worker.onerror=e=>{const p=pending;if(p){pending=null;clearTimeout(p.timer);p.reject(Error(e.message||'Worker error'));}};
 worker.onmessageerror=()=>{const p=pending;if(p){pending=null;clearTimeout(p.timer);p.reject(Error('Worker response failed'));}};
}

async function evaluate(){
 if(state!=='off'||!clip)return;const token=++epoch,source=clip,base={model:$('model').value,delegate:$('delegate').value,roiScale:Number($('roiScale').value)},selected=$('policy').value;
 const policies=selected==='all'?Object.keys(names):[selected],completed=[];
 state='evaluate';controls();$('progress').max=source.frames.length*policies.length;$('progress').value=0;
 try{
  for(let k=0;k<policies.length;k++){
   const settings={...base,policy:policies[k]};message('Loading fresh model session · '+names[settings.policy]+' ('+(k+1)+' / '+policies.length+')…');
   openWorker();const init=await rpc('init',{settings},[],120000);if(token!==epoch)return;
   const frames=[];
   for(let i=0;i<source.frames.length;i++){
    if(token!==epoch)return;const f=source.frames[i],start=performance.now(),b=await createImageBitmap(f.image);
    if(token!==epoch){b.close();return;}
    let r;try{r=await rpc('frame',{bitmap:b,t:f.t+1000,index:i},[b],60000);}catch(e){try{b.close();}catch{}throw e;}
    if(token!==epoch)return;
    const {id,ok,...data}=r;frames.push({...data,t:f.t,timing:{...r.timing,roundTripMs:performance.now()-start}});
    $('progress').value=k*source.frames.length+i+1;message(names[settings.policy]+' · image '+(i+1)+' / '+source.frames.length+' · condition '+(k+1)+' / '+policies.length);
   }
   completed.push({settings,initMs:init.initMs,frames});closeWorker();
  }
  runs=completed;results=runs[0];saved=false;state='off';setCondition();controls();render();drawReview();message('Evaluation complete. Annotate visible wrists; labels apply to every condition. Export CSV and JSON.');
 }catch(e){if(token===epoch){if(completed.length){runs=completed;results=runs[0];saved=false;setCondition();}stop('Evaluation failed: '+e.message+'. Captured images and completed conditions retained. Try CPU or re-evaluate.');render();}}
}
function setCondition(){const sel=$('condition');sel.replaceChildren();runs.forEach((r,i)=>{const opt=document.createElement('option');opt.value=String(i);opt.textContent=names[r.settings.policy];sel.append(opt);});sel.value=String(Math.max(0,runs.findIndex(r=>r.settings.policy==='bodyROI')));results=runs[Number(sel.value)];}
$('condition').onchange=()=>{results=runs[Number($('condition').value)];drawReview();};
$('evaluate').onclick=evaluate;
function fmt(v,d=1){return v==null?'—':Number(v).toFixed(d);}
function render(){
 const body=$('results-body');body.replaceChildren();if(!runs.length){$('comparison-note').textContent='';return;}
 const stats=summarize(runs,labels),continuous=stats.find(s=>s.policy==='continuous'),adaptive=stats.find(s=>s.policy==='adaptive');
 for(const v of stats){const tr=body.insertRow(),f=runs.find(r=>r.settings.policy===v.policy).frames;for(const x of [names[v.policy],Math.round(f.reduce((s,a)=>s+a.poseW*a.poseH,0)/f.length),f.filter(a=>a.globalFrame).length+' / '+f.length,v.valid+' / '+v.possible,v.requested,v.successful+' / '+v.requested,fmt(v.handCallsPerSecond),fmt(v.roiTotal),fmt(v.totalP50)+' / '+fmt(v.totalP95),fmt(v.referenceRMSE)+' / '+v.paired,fmt(v.sharedRMSE)+' / '+v.shared])tr.insertCell().textContent=x;}
 $('comparison-note').textContent=continuous&&adaptive&&continuous.requested?'Adaptive used '+fmt(100*(1-adaptive.requested/continuous.requested),1)+'% fewer hand-model calls than continuous for this clip. Compare wrist-reference accuracy and paired counts before claiming improvement.':'Compare labeled wrist error, pose-input pixels and offline timing on identical captured images.';
}
function dot(p,color,r=5){if(!p)return;ctx.beginPath();ctx.arc(p.x,p.y,r,0,2*Math.PI);ctx.fillStyle=color;ctx.fill();ctx.strokeStyle='#111';ctx.lineWidth=1.5;ctx.stroke();}
async function drawReview(){
 if(!clip||['capture','evaluate','opening'].includes(state))return;const stamp=++reviewEpoch,index=Number($('frame').value),f=clip.frames[index],side=$('side').value;
 if(!f)return;const b=await createImageBitmap(f.image);if(stamp!==reviewEpoch){b.close();return;}
 review.width=clip.w;review.height=clip.h;ctx.drawImage(b,0,0);b.close();
 const v=results?.frames[index];if(v&&$('overlay').value==='all'){
  if(v.bodyRect&&!v.globalFrame){const b=v.bodyRect;ctx.strokeStyle='#38bdf8';ctx.lineWidth=3;ctx.strokeRect(b.x,b.y,b.w,b.h);}
  for(const s of SIDES){const box=v.rois[s];if(box&&v.decisions[s].call){ctx.strokeStyle='#22c55e';ctx.lineWidth=2;ctx.strokeRect(box.x,box.y,box.w,box.h);}dot(v.wrists[s],'#f59e0b');if(v.fused[s].source==='hand')dot(v.fused[s].point,'#22c55e',8);}
 }
 for(const a of labels.filter(a=>a.index===index))dot(a,'#fff',6);
 const detail=v?' · '+names[results.settings.policy]+' · '+side+': '+v.decisions[side].reason+' / '+v.fused[side].source:'';
 $('review-status').textContent='Frame '+(index+1)+' / '+clip.frames.length+' · '+f.t.toFixed(0)+' ms · '+labels.length+' labels'+detail+(labels.some(a=>a.index===index&&a.side===side)?' · Wrist labeled':' · Wrist unlabeled');
}
for(const k of ['frame','side','overlay'])$(k).oninput=drawReview;
review.onclick=e=>{if(!clip||state!=='off')return;const r=review.getBoundingClientRect(),index=Number($('frame').value),side=$('side').value;labels=labels.filter(a=>!(a.index===index&&a.side===side));labels.push({index,side,x:(e.clientX-r.left)*clip.w/r.width,y:(e.clientY-r.top)*clip.h/r.height});saved=false;render();drawReview();};
$('clear').onclick=()=>{const index=Number($('frame').value),side=$('side').value;labels=labels.filter(a=>!(a.index===index&&a.side===side));saved=false;render();drawReview();};
function download(ext,content,mime){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([content],{type:mime}));a.href=url;a.download='capture-roi-'+clip.task+'-'+(runs.length>1?'comparison':runs[0]?.settings.policy)+'-'+clip.capturedAt.replaceAll(':','-')+'.'+ext;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);saved=true;}
$('json').onclick=()=>{if(!results)return;const {frames,...metadata}=clip;download('json',JSON.stringify({...metadata,sampledFrames:frames.length,runs,labels,summary:summarize(runs,labels),config:CONFIG,version:'0.10.36-rc.20260613',note:'Private motion coordinates; no images. Fixed raw preprocessing. Pose IMAGE and hand IMAGE across all conditions; avoids internal VIDEO tracker state across moving crops. All hand calls actually executed on sampled source frames; not live throughput.'},null,2),'application/json');};
$('csv').onclick=()=>{if(!results)return;const rows=[['frame','media_ms','task','policy','pose_model','delegate','image_w','image_h','side','pose_x','pose_y','fused_x','fused_y','source','call','reason','visibility','presence','velocity_diagonal_per_s','near_edge','recent_disagreement','hand_x','hand_y','reference_x','reference_y','pose_ms','roi_ms','roi_calls','total_ms','roi_x','roi_y','roi_w','roi_h','roi_scale','pose_input_w','pose_input_h','body_x','body_y','body_w','body_h','global_frame','resize_ms','round_trip_ms','camera_label','pose_mode','requested_width','requested_height']];
 for(const run of runs)run.frames.forEach((f,i)=>{for(const side of SIDES){const pose=f.wrists[side],v=f.fused[side],d=f.decisions[side],q=f.quality[side],a=f.assigned[side],ref=labels.find(l=>l.index===i&&l.side===side),b=f.rois[side];
  rows.push([i+1,f.t,clip.task,run.settings.policy,run.settings.model,run.settings.delegate,clip.w,clip.h,side,pose?.x,pose?.y,v.point?.x,v.point?.y,v.source,d.call,d.reason,q.visibility,q.presence,d.velocity,d.nearEdge,d.disagreement,a?.wrist?.x,a?.wrist?.y,ref?.x,ref?.y,f.timing.poseMs,f.timing.roiMs,f.timing.roiCalls,f.timing.totalMs,b?.x,b?.y,b?.w,b?.h,run.settings.roiScale,f.poseW,f.poseH,f.bodyRect.x,f.bodyRect.y,f.bodyRect.w,f.bodyRect.h,f.globalFrame,f.timing.resizeMs,f.timing.roundTripMs,clip.cameraLabel,'IMAGE',clip.requestedWidth,Math.round(clip.requestedWidth*9/16)]);}});
 download('csv',rows.map(row=>row.map(v=>v==null?'':'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\n'),'text/csv');};
controls();

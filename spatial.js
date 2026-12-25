import './spatial-core.js?v=1';
import './lighting-core.js?v=1';
import {createWristStream} from './wrist-live.mjs';
const {SIDES,METHODS,q,summary}=globalThis.SpatialCore;
const {MODES}=globalThis.LightingCore, lightingNames={raw:'Raw',gamma:'Gamma 0.65',contrast:'Global contrast',gammaContrast:'Gamma + contrast'};
const $=id=>document.getElementById(id),video=$('preview'),review=$('review'),ctx=review.getContext('2d'),canvas=document.createElement('canvas'),cx=canvas.getContext('2d');
const names={poseWrist:'Pose wrist (raw)',wristEuro:'Pose wrist + One Euro',wristKalman:'Pose wrist + Kalman',fullWrist:'Full hand · wrist',roiWrist:'ROI hand · wrist',fullPalm:'Full hand · palm',roiPalm:'ROI hand · palm'};
const cues={stationary:'Hold both wrists and hands still',rotation:'Rotate hands while holding wrists still',slow:'Reach slowly left and right',rapid:'Make rapid lateral reaches',reverse:'Reach and quickly reverse',edge:'Move hands toward image edges',face:'Cross hands in front of face',cross:'Cross and uncross arms',reentry:'Move hands out of frame and return'};
let state='off',epoch=0,stream=null,worker=null,pending=null,id=0,clip=null,results=null,runs=[],labels=[],saved=false,reviewEpoch=0;
function message(s){$('status').textContent=s;}
function controls(){
 const busy=['opening','capture','evaluate'].includes(state),camera=['opening','live','capture'].includes(state);
 $('start').disabled=state!=='off';$('record').disabled=state!=='live';$('stop').disabled=!camera&&!busy;
 $('evaluate').disabled=busy||camera||!clip;$('csv').disabled=busy||!results;$('json').disabled=busy||!results;
 for(const k of ['task','rate','resolution'])$(k).disabled=busy||camera;
 for(const k of ['model','delegate','roiScale','preprocess'])$(k).disabled=busy;
 $('preview').hidden=!camera;$('empty').hidden=camera;$('cue').hidden=state!=='capture';
 $('progress').hidden=!['capture','evaluate'].includes(state);$('review').hidden=!clip||busy;$('frame').disabled=!clip||busy;$('clear').disabled=!clip||busy; $('condition').disabled=busy||runs.length<2;
}
function closeCamera(){stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;}
function closeWorker(){if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(Error('Evaluation cancelled'));}worker?.terminate();worker=null;}
function stop(msg){epoch++;closeCamera();closeWorker();state='off';controls();message(msg);drawReview();}
$('stop').onclick=()=>stop('Stopped. Last completed capture remains available.');
window.addEventListener('pagehide',()=>{epoch++;closeCamera();closeWorker();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state==='capture')stop('Recording interrupted because tab was hidden. Repeat with this tab visible.');});
$('start').onclick=async()=>{
 if(state!=='off')return;const token=++epoch;state='opening';controls();message('Requesting camera…');
 try{
  const w=Number($('resolution').value),s=await navigator.mediaDevices.getUserMedia({audio:false,video:{width:{ideal:w},height:{ideal:Math.round(w*9/16)},frameRate:{ideal:30},facingMode:'user'}});
  if(token!==epoch){s.getTracks().forEach(t=>t.stop());return;}
  stream=s;video.srcObject=s;await video.play();if(token!==epoch)return;
  if(!video.videoWidth||!video.videoHeight)throw Error('No camera dimensions');
  state='live';controls();message('Camera ready at '+video.videoWidth+' × '+video.videoHeight+'. Select your movement task and record.');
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
  let lastPresented=null,seen=0,skippedBusy=0,first=null,lastMedia=-Infinity,lastTaken=-Infinity,busy=null,error=null,handle=null;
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
    // Live iPad streams may report zero mediaTime throughout capture.
    if(native && Number.isFinite(meta?.presentedFrames)){
     if(meta.presentedFrames===lastPresented)return;
     lastPresented=meta.presentedFrames;
    }
    const media=native?now:video.currentTime*1000;if(media<=lastMedia)return;lastMedia=media;seen++;
    if(media-lastTaken<1000/rate-2)return;
    if(busy){skippedBusy++;return;}lastTaken=media;first??=media;
    cx.drawImage(video,0,0,w,h);
    busy=blob().then(image=>{frames.push({t:media-first,image});if(token===epoch)message(frames.length+" images captured · "+seen+" frames observed");}).catch(e=>{error=e;}).finally(()=>{busy=null;});
   };
   handle=schedule(tick);
  });
  if(busy)await busy;if(token!==epoch)return;if(error)throw error;if(frames.length<5)throw Error('Too few captured frames');
  closeCamera();clip={schema:'cvmodellab-spatial-v1',task,rate,w,h,frames,durationMs:duration,seen,skippedBusy,sampleClock:native?'video callback now':'video.currentTime',frameCallback:native?'video':'animation',capturedAt:new Date().toISOString(),requestedWidth:Number($('resolution').value)};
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
 worker=new Worker(new URL('./spatial-worker.js?v=2',import.meta.url));
 worker.onmessage=e=>{const p=pending;if(!p||p.id!==e.data.id)return;pending=null;clearTimeout(p.timer);e.data.ok?p.resolve(e.data):p.reject(Error(e.data.error));};
 worker.onerror=e=>{const p=pending;if(p){pending=null;clearTimeout(p.timer);p.reject(Error(e.message||'Worker error'));}};
 worker.onmessageerror=()=>{const p=pending;if(p){pending=null;clearTimeout(p.timer);p.reject(Error('Worker response failed'));}};
}
function point(p,sx,sy){return p?{x:p.x*sx,y:p.y*sy}:null;}
async function evaluate(){
 if(state!=='off'||!clip)return;const token=++epoch,source=clip,base={model:$('model').value,delegate:$('delegate').value,roiScale:Number($('roiScale').value)},selected=$('preprocess').value;
 const modes=selected==='all'?MODES:[selected],completed=[];
 state='evaluate';controls();$('progress').max=source.frames.length*modes.length;$('progress').value=0;
 try{
  for(let k=0;k<modes.length;k++){
   const settings={...base,preprocess:modes[k]};message('Loading fresh model session · '+lightingNames[modes[k]]+' ('+(k+1)+' / '+modes.length+')…');
   openWorker();const init=await rpc('init',{settings},[],120000);if(token!==epoch)return;
   const frames=[];let wristStream=null;
   for(let i=0;i<source.frames.length;i++){
    if(token!==epoch)return;const f=source.frames[i],start=performance.now(),b=await createImageBitmap(f.image);
    if(token!==epoch){b.close();return;}
    let r;try{r=await rpc('frame',{bitmap:b,t:f.t+1000,index:i},[b],60000);}catch(e){try{b.close();}catch{}throw e;}
    if(token!==epoch)return;
    if(!wristStream)wristStream=createWristStream(r.poseW,r.poseH);
    const tracked=wristStream.step({t:f.t,landmarks:r.landmarks}),sx=source.w/r.poseW,sy=source.h/r.poseH;
    const outputs=Object.fromEntries(METHODS.map(m=>[m,{}]));
    for(const side of SIDES){
     outputs.poseWrist[side]=r.wrists[side];outputs.wristEuro[side]=point(tracked.euro[side].point,sx,sy);outputs.wristKalman[side]=point(tracked.kalman[side].point,sx,sy);
     outputs.fullWrist[side]=r.fullAssigned[side]?.wrist??null;outputs.roiWrist[side]=r.roiAssigned[side]?.wrist??null;
     outputs.fullPalm[side]=r.fullAssigned[side]?.palm??null;outputs.roiPalm[side]=r.roiAssigned[side]?.palm??null;
    }
    frames.push({t:f.t,outputs,landmarks:r.landmarks,rois:r.rois,fullCandidates:r.fullCandidates,roiCandidates:r.roiCandidates,fullAssigned:r.fullAssigned,roiAssigned:r.roiAssigned,poseW:r.poseW,poseH:r.poseH,lighting:r.lighting,timing:{...r.timing,roundTripMs:performance.now()-start}});
    $('progress').value=k*source.frames.length+i+1;message(lightingNames[modes[k]]+' · image '+(i+1)+' / '+source.frames.length+' · condition '+(k+1)+' / '+modes.length);
   }
   completed.push({settings,initMs:init.initMs,frames});closeWorker();
  }
  runs=completed;results=runs[0];saved=false;state='off';setCondition();controls();render();drawReview();message('Evaluation complete. Annotate the original images; labels apply to every condition. Export CSV and JSON.');
 }catch(e){if(token===epoch){if(completed.length){runs=completed;results=runs[0];saved=false;setCondition();}stop('Evaluation failed: '+e.message+'. Captured images and completed conditions retained. Try CPU or re-evaluate.');render();}}
}
function setCondition(){
 const sel=$('condition');sel.replaceChildren();
 runs.forEach((r,i)=>{const opt=document.createElement('option');opt.value=String(i);opt.textContent=lightingNames[r.settings.preprocess];sel.append(opt);});
 sel.value='0';
}
$('condition').onchange=()=>{results=runs[Number($('condition').value)];render();drawReview();};
$('evaluate').onclick=evaluate;
function fmt(v,d=1){return v==null?'—':Number(v).toFixed(d);}
function timing(run=results){
 const a=run.frames,read=k=>a.map(f=>f.timing[k]);return {initMs:run.initMs,preprocessP50:q(read('preprocessMs'),.5),preprocessP95:q(read('preprocessMs'),.95),poseP50:q(read('poseMs'),.5),poseP95:q(read('poseMs'),.95),fullP50:q(read('fullMs'),.5),fullP95:q(read('fullMs'),.95),roiP50:q(read('roiMs'),.5),roiP95:q(read('roiMs'),.95),roiCalls:a.reduce((s,f)=>s+f.timing.roiCalls,0),combinedPoseROIP50:q(a.map(f=>f.timing.resizeMs+f.timing.poseMs+f.timing.roiMs),.5),firstFrameMs:a[0]?.timing.totalMs};
}
function commonLightingError(run,method,kind){
 const paired=labels.filter(a=>a.kind===kind&&runs.every(r=>r.frames[a.index]?.outputs?.[method]?.[a.side]));
 const e=paired.map(a=>{const p=run.frames[a.index].outputs[method][a.side];return (p.x-a.x)**2+(p.y-a.y)**2;});
 return {pairs:e.length,rmse:e.length?Math.sqrt(e.reduce((a,b)=>a+b,0)/e.length):null};
}
function render(){
 const body=$('results-body'),time=$('timings'),light=$('lighting-body');body.replaceChildren();time.replaceChildren();light.replaceChildren();$('lighting-results').hidden=!runs.length;if(!results)return;
 for(const run of runs){const st=summary(run.frames,labels),t=timing(run),v=run.frames;
  const med=(where)=>q(v.map(f=>f.lighting?.[where]?.mean).filter(Number.isFinite),.5);
  const coverage=m=>fmt(100*st[m].valid/st[m].possible)+'%';
  const tr=light.insertRow();
  for(const x of [lightingNames[run.settings.preprocess],fmt(med('before'))+' → '+fmt(med('after')),fmt(t.preprocessP50)+' / '+fmt(t.preprocessP95),coverage('poseWrist'),coverage('fullWrist'),coverage('roiWrist'),fmt(st.fullWrist.stepP95),fmt(st.roiWrist.stepP95),...['poseWrist','fullWrist','roiWrist','fullPalm','roiPalm'].map(m=>{const a=commonLightingError(run,m,m.endsWith('Palm')?'palm':'wrist');return fmt(a.rmse)+' / '+a.pairs;})])tr.insertCell().textContent=x;
 }

 const stats=summary(results.frames,labels);
 for(const m of METHODS){const v=stats[m],tr=body.insertRow();for(const x of [names[m],v.valid+' / '+v.possible,fmt(v.stepP95),fmt(v.rmse)+' / '+v.paired+' of '+v.labels,fmt(v.commonRmse)+' / '+v.commonLabels])tr.insertCell().textContent=x;}
 const t=timing();for(const [name,value] of [['Preprocess median / p95',fmt(t.preprocessP50)+' / '+fmt(t.preprocessP95)+' ms'],['Pose median / p95',fmt(t.poseP50)+' / '+fmt(t.poseP95)+' ms'],['Full hand median / p95',fmt(t.fullP50)+' / '+fmt(t.fullP95)+' ms'],['ROI hand median / p95',fmt(t.roiP50)+' / '+fmt(t.roiP95)+' ms'],['Pose + ROI median',fmt(t.combinedPoseROIP50)+' ms'],['ROI calls',t.roiCalls],['Model initialization',fmt(t.initMs)+' ms']]){const div=document.createElement('div'),s=document.createElement('strong');div.textContent=name;s.textContent=value;div.append(s);time.append(div);}
}
function dot(p,color,r=5){if(!p)return;ctx.beginPath();ctx.arc(p.x,p.y,r,0,2*Math.PI);ctx.fillStyle=color;ctx.fill();ctx.strokeStyle='#111';ctx.lineWidth=1.5;ctx.stroke();}
async function drawReview(){
 if(!clip||['capture','evaluate','opening'].includes(state))return;const stamp=++reviewEpoch,index=Number($('frame').value),f=clip.frames[index],mode=$('overlay').value,side=$('side').value,kind=$('kind').value;
 if(!f)return;const b=await createImageBitmap(f.image);if(stamp!==reviewEpoch){b.close();return;}
 review.width=clip.w;review.height=clip.h;ctx.drawImage(b,0,0);b.close();
 const v=results?.frames[index];if(v&&mode!=='none'){
  for(const s of SIDES){
   if(mode==='all'||mode==='roi'){const box=v.rois[s];if(box){ctx.strokeStyle='#22c55e';ctx.lineWidth=2;ctx.strokeRect(box.x,box.y,box.w,box.h);}dot(v.outputs.roiWrist[s],'#22c55e');dot(v.outputs.roiPalm[s],'#22c55e',8);}
   if(mode==='all'||mode==='full'){dot(v.outputs.fullWrist[s],'#60a5fa');dot(v.outputs.fullPalm[s],'#60a5fa',8);}
   if(mode==='all'||mode==='pose'){dot(v.outputs.poseWrist[s],'#f59e0b');dot(v.outputs.wristEuro[s],'#e879f9',4);dot(v.outputs.wristKalman[s],'#facc15',4);}
  }
 }
 for(const a of labels.filter(a=>a.index===index))dot(a,'#fff',a.kind==='palm'?8:5);
 $('review-status').textContent='Frame '+(index+1)+' / '+clip.frames.length+' · '+(f.t/1000).toFixed(2)+' s · '+labels.length+' labels · '+(results?lightingNames[results.settings.preprocess]+' · ':'')+side+' '+kind+(labels.some(a=>a.index===index&&a.side===side&&a.kind===kind)?' labeled':' unlabeled');
}
for(const k of ['frame','side','kind','overlay'])$(k).oninput=drawReview;
review.onclick=e=>{if(!clip||state!=='off')return;const r=review.getBoundingClientRect(),index=Number($('frame').value),side=$('side').value,kind=$('kind').value;labels=labels.filter(a=>!(a.index===index&&a.side===side&&a.kind===kind));labels.push({index,side,kind,x:(e.clientX-r.left)*clip.w/r.width,y:(e.clientY-r.top)*clip.h/r.height});saved=false;render();drawReview();};
$('clear').onclick=()=>{const index=Number($('frame').value),side=$('side').value,kind=$('kind').value;labels=labels.filter(a=>!(a.index===index&&a.side===side&&a.kind===kind));saved=false;render();drawReview();};
function download(ext,content,mime){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([content],{type:mime}));a.href=url;a.download='spatial-'+clip.task+'-'+(runs.length>1?'lighting-comparison':results?.settings.preprocess??'raw')+'-'+clip.capturedAt.replaceAll(':','-')+'.'+ext;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);saved=true;}
$('json').onclick=()=>{if(!results)return;const {frames,...metadata}=clip;download('json',JSON.stringify({...metadata,sampledFrames:frames.length,...results,labels,summary:summary(results.frames,labels),timing:timing(),preprocessingRuns:runs.map(r=>({...r,summary:summary(r.frames,labels),timing:timing(r),commonLightingReference:Object.fromEntries(['poseWrist','fullWrist','roiWrist','fullPalm','roiPalm'].map(m=>[m,commonLightingError(r,m,m.endsWith('Palm')?'palm':'wrist')]))})),version:'0.10.36-rc.20260613',note:'Private motion coordinates; no images. Hand model IMAGE mode; pose VIDEO. JPEG source capture quality .95; both hand methods share same decoded images.'},null,2),'application/json');};
$('csv').onclick=()=>{if(!results)return;const rows=[['frame','media_ms','task','pose_model','delegate','image_w','image_h','side','method','x','y','label_kind','reference_x','reference_y','pose_ms','full_hand_ms','roi_hand_ms','roi_calls','roi_x','roi_y','roi_w','roi_h','roi_scale','full_candidates','roi_candidates','preprocess','raw_luma','output_luma','raw_p02','raw_p98','output_p02','output_p98','raw_dark_fraction','output_dark_fraction','raw_bright_fraction','output_bright_fraction','contrast_applied','gamma','preprocess_ms']];
 for(const run of runs)run.frames.forEach((f,i)=>{for(const side of SIDES)for(const m of METHODS){const kind=m.endsWith('Palm')?'palm':'wrist',p=f.outputs[m][side],a=labels.find(a=>a.index===i&&a.side===side&&a.kind===kind),b=f.rois[side];rows.push([i+1,f.t,clip.task,run.settings.model,run.settings.delegate,clip.w,clip.h,side,m,p?.x,p?.y,kind,a?.x,a?.y,f.timing.poseMs,f.timing.fullMs,f.timing.roiMs,f.timing.roiCalls,b?.x,b?.y,b?.w,b?.h,run.settings.roiScale,f.fullCandidates.length,f.roiCandidates.length,run.settings.preprocess,f.lighting?.before?.mean,f.lighting?.after?.mean,f.lighting?.before?.p02,f.lighting?.before?.p98,f.lighting?.after?.p02,f.lighting?.after?.p98,f.lighting?.before?.darkFraction,f.lighting?.after?.darkFraction,f.lighting?.before?.brightFraction,f.lighting?.after?.brightFraction,f.lighting?.contrastApplied,f.lighting?.gamma,f.timing.preprocessMs]);}});
 download('csv',rows.map(row=>row.map(v=>v==null?'':String(v)).join(',')).join('\n'),'text/csv');};
controls();

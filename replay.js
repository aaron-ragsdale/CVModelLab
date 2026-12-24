import {marker,stats,median} from './tracking.mjs';
import {CONFIGS,Schedule,grayFrame,usesFlow,summarizeSchedule} from './scheduling.mjs';
let scheduleRuns={},scheduleMeta=null;
const $=id=>document.getElementById(id);
const video=document.querySelector('video');
const view=$('view'), ctx=view.getContext('2d');
const native=!!video.requestVideoFrameCallback;
const models=[...document.querySelectorAll('#models input')];
const cdn='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
let stream,callback,clock,epoch=0,frames=[],runs={},mode='off',size='',startAt,prior;
const status=note=>$('status').textContent=note;
const round=n=>Number.isFinite(n)?n.toFixed(2):'–';

function controls(next=mode) {
  mode=next;
  $('start').disabled=mode!=='off';
  $('clear').disabled=mode==='off';
  $('record').disabled=mode!=='live';
  $('compare').disabled=mode!=='ready'||!models.some(m=>m.checked);
  models.forEach(m=>m.disabled=mode==='busy');
  $('save').disabled=!Object.keys(runs).length;
  $('schedule-run').disabled=mode!=='ready';
  $('schedule-model').disabled=mode==='busy';
  $('schedule-save').disabled=mode==='busy'||!Object.keys(scheduleRuns).length;
  $('scrub').hidden=!frames.length||!['ready','busy'].includes(mode);
  $('empty').hidden=!['off','opening'].includes(mode);
  video.hidden=!['live','capture'].includes(mode);
  view.hidden=$('scrub').hidden;
  $('badge').textContent=mode==='ready'?'Replay':mode==='busy'?'Analyzing':video.hidden?'Offline':'Live';
  $('badge').className=video.hidden?'':'live';
  $('prompt').hidden=mode!=='capture';
  $('progress').hidden=mode!=='busy';
}
function release() {
  clearInterval(clock);
  if (native) video.cancelVideoFrameCallback(callback);
  else cancelAnimationFrame(callback);
  stream?.getTracks().forEach(t=>t.stop());
  stream=null;
  video.srcObject=null;
}
function reset(note='Ready for a new capture.') {
  epoch++;
  release();
  frames=[];
  $('side').value='';
  view.style.cursor='';
  runs={};scheduleRuns={};scheduleMeta=null;$('schedule-status').textContent='';scheduleTable();
  view.width=view.width;
  $('screen').style.aspectRatio='';
  $('capture').textContent=note;
  $('overlay').replaceChildren();
  status('');
  table();
  controls('off');
}
$('clear').onclick=()=>reset();
window.addEventListener('pagehide',()=>reset());
document.addEventListener('visibilitychange',()=>{
  if (document.hidden && mode==='capture') reset('Capture cancelled. Keep this tab visible.');
});
$('start').onclick=async()=>{
  const token=++epoch;
  controls('opening');
  try {
    const next=await navigator.mediaDevices.getUserMedia({audio:false,video:{
      width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30},facingMode:'user'
    }});
    if (token!==epoch) return next.getTracks().forEach(t=>t.stop());
    stream=next;
    stream.getVideoTracks()[0].onended=()=>{if(token===epoch)reset('Camera disconnected.')};
    video.srcObject=stream;
    await video.play();
    if (token!==epoch) return;
    size=video.videoWidth+'×'+video.videoHeight;
    const factor=Math.min(1,640/video.videoWidth,480/video.videoHeight);
    view.width=Math.round(video.videoWidth*factor);
    view.height=Math.round(video.videoHeight*factor);
    $('screen').style.aspectRatio=view.width+'/'+view.height;
    $('capture').textContent='Camera '+size+' · replay '+view.width+'×'+view.height;
    controls('live');
  } catch(e) {if(token===epoch) reset('Could not open camera. '+e.message)}
};

$('record').onclick=()=>{
  controls('capture');
  prior=-1;
  startAt=performance.now()+3000;
  function update() {
    const t=performance.now()-startAt;
    if (t>=4000) {
      release();
      if (!frames.some(f=>f.t<2000)||!frames.some(f=>f.t>=2000)) return reset('Incomplete capture. Try again.');
      $('capture').textContent=frames.length+' frames · '+size+' → '+view.width+'×'+view.height+' · '+(native?'video callbacks':'playback time estimate');
      $('position').max=frames.length-1;
      $('position').value=0;
      controls('ready');
      draw();
      return;
    }
    $('prompt').textContent=t<0?'Get ready · '+Math.ceil(-t/1000):t<2000?'Hold still':'Reach and return';
  }
  function collect(now,meta) {
    if (mode!=='capture') return;
    callback=native?video.requestVideoFrameCallback(collect):requestAnimationFrame(collect);
    const t=performance.now()-startAt;
    const media=meta?.mediaTime??video.currentTime;
    if (t<0||t>=4000||media<=prior||video.readyState<2) return;
    if (video.videoWidth+'×'+video.videoHeight!==size) return reset('Camera dimensions changed. Capture again.');
    // Cap storage and skip closely spaced high-rate samples using media time.
    if (frames.length>=120 || (prior>=0 && media-prior<0.023)) return;
    prior=media;
    const image=document.createElement('canvas');
    image.width=view.width;
    image.height=view.height;
    image.getContext('2d').drawImage(video,0,0,image.width,image.height);
    frames.push({image,t,media:media*1000,presented:meta?.presentedFrames??''});
  }
  update();
  clock=setInterval(update,35);
  callback=native?video.requestVideoFrameCallback(collect):requestAnimationFrame(collect);
};

async function createDetector(model,token) {
  const {PoseLandmarker,FilesetResolver}=await import(cdn+'/vision_bundle.mjs');
  const wasm=await FilesetResolver.forVisionTasks(cdn+'/wasm');
  if (token!==epoch) return;
  const name='pose_landmarker_'+model;
  return await PoseLandmarker.createFromOptions(wasm,{
    baseOptions:{delegate:'CPU',modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/'+name+'/float16/1/'+name+'.task'},
    runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:.5,minPosePresenceConfidence:.5,minTrackingConfidence:.5
  });
}
// Return exactly the same 8 compact landmarks in both experiments.
function detectPoints(detector,image,media){
  const result=detector.detectForVideo(image,media);
  return (result.landmarks[0]||[]).slice(15,23).map(p=>({
    x:p.x*image.width,y:p.y*image.height,visibility:p.visibility??0,presence:p.presence,
    inside:p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1
  }));
}
async function analyze(model,token) {
  status('Loading '+model+'…');
  const detector=await createDetector(model,token);
  if(!detector)return;
  const rows=[];
  try {
    for (let i=0;i<frames.length && token===epoch;i++) {
      const {image,t,media,presented}=frames[i];
      const start=performance.now();
      const points=detectPoints(detector,image,media);
      const ms=performance.now()-start;
      rows.push({t,media,presented,points,ms});
      status(model+' · frame '+(i+1)+' / '+frames.length);
      $('progress').value++;
      if (i%3===0) await new Promise(resolve=>setTimeout(resolve,0));
    }
  } finally {detector.close()}
  if (token!==epoch) return;
  runs[model]=rows;
  if (!$('overlay').querySelector('[value="'+model+'"]')) $('overlay').add(new Option(model,model));
  $('overlay').value=model;
  draw();
  table();
  controls();
}
$('compare').onclick=async()=>{
  const token=epoch;
  const selected=models.filter(m=>m.checked);
  controls('busy');
  $('progress').max=selected.length*frames.length;
  $('progress').value=0;
  const errors=[];
  for (const m of selected) {
    try {await analyze(m.value,token)}
    catch(e) {errors.push(m.value+' failed. '+e.message)}
    if (token!==epoch) return;
  }
  controls('ready');
  status(errors.join(' ')||'Done. Review the markers frame by frame.');
};
models.forEach(m=>m.onchange=()=>controls());

function draw() {
  if (!frames.length||view.hidden) return;
  const i=+$('position').value;
  const {image,t}=frames[i];
  $('frame').textContent=(i+1)+' / '+frames.length+' · '+round(t/1000)+'s · '+(t<2000?'still':'reach');
  $('prev').disabled=i===0;
  $('next').disabled=i===frames.length-1;
  ctx.setTransform(-1,0,0,1,view.width,0);
  ctx.drawImage(image,0,0);
  const selected=$('overlay').value;
  const row=runs[selected]?.[i], scheduled=scheduleRuns[selected]?.[i];
  const errors=[];
  for (const [side,ref] of Object.entries(frames[i].refs||{})) {
    const estimate=scheduled?scheduled.points[+side]:row&&marker(row.points,+side,'wrist',+$('threshold').value);
    const error=estimate?round(Math.hypot(ref.x-estimate.x,ref.y-estimate.y))+' px':'no estimate';
    errors.push((side==='0'?'Left':'Right')+' · '+error);
    ctx.fillStyle='white';
    ctx.fillRect(ref.x-12,ref.y-1,24,2);
    ctx.fillRect(ref.x-1,ref.y-12,2,24);
  }
  $('error').textContent=errors.join(' / ');
  if(scheduled){for(const p of scheduled.points){if(!p)continue;ctx.beginPath();ctx.arc(p.x,p.y,6,0,Math.PI*2);ctx.lineWidth=2;ctx.strokeStyle='#17201d';ctx.fillStyle=p.source==='detector'?'#63ffcf':p.source==='flow'?'#ffb438':'#c0a7ff';ctx.fill();ctx.stroke();}return;}
  if (!row) return;
  for (const side of [0,1]) for (const kind of ['wrist','finger']) {
    const p=marker(row.points,side,kind,+$('threshold').value);
    if (!p) continue;
    ctx.beginPath();
    ctx.arc(p.x,p.y,kind==='wrist'?5:9,0,Math.PI*2);
    ctx.lineWidth=4;
    ctx.strokeStyle='#17201d';
    ctx.stroke();
    ctx.lineWidth=2;
    ctx.strokeStyle=kind==='wrist'?'#63ffcf':'#ffb438';
    ctx.stroke();
    if (kind==='wrist') {ctx.fillStyle=ctx.strokeStyle;ctx.fill()}
  }
}
function table() {
  const body=document.querySelector('#results tbody');
  body.replaceChildren();
  for (const [model,rows] of Object.entries(runs)) {
    const ms=median(rows.slice(1).map(r=>r.ms));
    for (const side of [0,1]) for (const kind of ['wrist','finger']) {
      const s=stats(rows,side,kind,+$('threshold').value);
      const tr=body.insertRow();
      const losses=s.missing.map((n,i)=>n+' / '+s.counts[i]);
      for (const v of [model,side?'Right':'Left',kind,round(s.spread)+' px',...losses,s.longest+' frames',round(ms)+' ms']) tr.insertCell().textContent=v;
    }
  }
  document.querySelector('#results table').hidden=!body.rows.length;
}
$('side').onchange=()=>view.style.cursor=$('side').value?'crosshair':'';
view.onclick=e=>{
  const side=$('side').value;
  if (!side) return;
  const rect=view.getBoundingClientRect();
  const frame=frames[+$('position').value];
  frame.refs??={};
  frame.refs[side]={x:(rect.right-e.clientX)*view.width/rect.width,y:(e.clientY-rect.top)*view.height/rect.height};
  draw();
};
$('undo').onclick=()=>{delete frames[+$('position').value].refs;draw()};
$('position').oninput=$('overlay').onchange=draw;
for (const key of ['prev','next']) $(key).onclick=()=>{
  $('position').value=+$('position').value+(key==='prev'?-1:1);
  draw();
};
$('threshold').oninput=()=>{
  $('level').value=(+$('threshold').value).toFixed(2);
  draw();table();
};
$('save').onclick=()=>{
  const threshold=+$('threshold').value;
  const csv=['model,frame,phase,observed_ms,media_ms,presented_frames,camera,replay_width,replay_height,inference_ms,side,threshold,wrist_x,wrist_y,mean_x,mean_y,fingers_used,reference_x,reference_y,wrist_error_px,'+
    ['wrist','pinky','index','thumb'].flatMap(k=>['x','y','visibility','presence'].map(f=>k+'_'+f+'_raw')).join(',')];
  for (const [model,rows] of Object.entries(runs)) rows.forEach(({t,media,presented,ms,points},i)=>{
    for (const side of [0,1]) {
      const w=marker(points,side,'wrist',threshold), f=marker(points,side,'finger',threshold);
      const raw=[0,2,4,6].flatMap(j=>{
        const p=points[j+side];
        return [p?.x,p?.y,p?.visibility,p?.presence];
      });
      const ref=frames[i].refs?.[side];
      const error=ref&&w?Math.hypot(ref.x-w.x,ref.y-w.y):null;
      csv.push([model,i+1,t<2000?'hold':'reach',t,media,presented,size,view.width,view.height,ms,side?'right':'left',
        threshold,w?.x,w?.y,f?.x,f?.y,f?.count??0,ref?.x,ref?.y,error,...raw].join(','));
    }
  });
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([csv.join('\r\n')],{type:'text/csv;charset=utf-8'}));
  a.download='tracking-replay.csv';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
function scheduleTable(){
 const body=$('schedule-table').querySelector('tbody');body.replaceChildren();
 for(const c of CONFIGS){
  const rows=scheduleRuns['sched-'+c.id];if(!rows)continue;
  const s=summarizeSchedule(rows,scheduleRuns['sched-full']);
  const tr=body.insertRow();
  for(const v of [c.label,s.calls,round(s.rate),round(s.coverage)+'%',s.paired,round(s.rms),round(s.holdSpread),s.longest+' frames',round(s.workMs),round(s.p95)])tr.insertCell().textContent=v;
 }
 $('schedule-table').hidden=!body.rows.length;
}
$('schedule-run').onclick=async()=>{
 const token=epoch,model=$('schedule-model').value,threshold=+$('threshold').value;
 for(const el of [...$('overlay').options])if(el.value.startsWith('sched-'))el.remove();
 scheduleRuns={};scheduleMeta={model,threshold,width:view.width,height:view.height,camera:size};scheduleTable();
 controls('busy');$('progress').max=CONFIGS.length*frames.length;$('progress').value=0;
 const errors=[];
 for(const c of CONFIGS){
  const rows=[];let detector;
  try{
   $('schedule-status').textContent='Loading '+model+' · '+c.label;
   detector=await createDetector(model,token);if(token!==epoch||!detector)return;
   const policy=new Schedule(c);let previousGray=null;
   for(let i=0;i<frames.length&&token===epoch;i++){
    const {image,t,media}=frames[i],started=performance.now();
    const called=policy.shouldDetect(media);
    let measurements=null,inferenceMs=null;
    if(called){const start=performance.now();const raw=detectPoints(detector,image,media);inferenceMs=performance.now()-start;measurements=[0,1].map(s=>marker(raw,s,'wrist',threshold));}
    const currentGray=usesFlow(c)?grayFrame(image):null;
    const points=policy.step(media,called,measurements,previousGray,currentGray,image.width,image.height);
    previousGray=currentGray;
    rows.push({t,media,called,inferenceMs,workMs:performance.now()-started,points});
    $('progress').value++;
    $('schedule-status').textContent=c.label+' · '+(i+1)+' / '+frames.length;
    if(i%3===0)await new Promise(resolve=>setTimeout(resolve,0));
   }
   if(token!==epoch)return;
   const key='sched-'+c.id;scheduleRuns[key]=rows;$('overlay').add(new Option(c.label+' · '+model,key));$('overlay').value=key;scheduleTable();draw();
  }catch(e){errors.push(c.label+': '+e.message);}
  finally{detector?.close();}
  if(token!==epoch)return;
 }
 controls('ready');
 $('schedule-status').textContent=errors.length?errors.join(' | '):'Done. Inspect wrist overlays; export scheduling CSV.';
};
$('schedule-save').onclick=()=>{
 if(!scheduleMeta)return;
 const keys=['policy','model','threshold','camera','width','height','frame','phase','media_ms','observed_ms','called','inference_ms','work_ms','side','x','y','source','detector_age_ms','full_x','full_y','reference_x','reference_y','reference_error_px'];
 const q=v=>'"'+String(v??'').replaceAll('"','""')+'"';
 const csv=[keys.join(',')],baseline=scheduleRuns['sched-full'];
 for(const c of CONFIGS){const rows=scheduleRuns['sched-'+c.id];if(!rows)continue;
 rows.forEach((r,i)=>{for(const s of [0,1]){
  const p=r.points[s],base=baseline?.[i]?.points[s],ref=frames[i].refs?.[s];
  csv.push([c.id,scheduleMeta.model,scheduleMeta.threshold,scheduleMeta.camera,scheduleMeta.width,scheduleMeta.height,i+1,r.t<2000?'hold':'reach',r.media,r.t,r.called,r.inferenceMs,r.workMs,s?'right':'left',p?.x,p?.y,p?.source,p?.age,base?.x,base?.y,ref?.x,ref?.y,p&&ref?Math.hypot(p.x-ref.x,p.y-ref.y):null].map(q).join(','));
 }});
 }
 const a=document.createElement('a'),url=URL.createObjectURL(new Blob([csv.join('\r\n')],{type:'text/csv;charset=utf-8'}));a.href=url;a.download='inference-scheduling-'+scheduleMeta.model+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
controls();

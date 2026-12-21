import {intervals,summarize,histogram,pixelsPerCm} from './metrics.mjs';

const $ = id => document.getElementById(id);
const video = document.querySelector('video');
const sample = document.createElement('canvas');
sample.width = 160;
sample.height = 90;
const ctx = sample.getContext('2d',{willReadFrequently:true});
const nativeFrames = !!video.requestVideoFrameCallback;
const num = x => Number.isFinite(x) ? x.toFixed(1) : '–';
const results = [];
let pending=false;
let stream, track, opening=false, generation=0, requested, callback;
let frames=[], lastSample=-Infinity, lastTime=-1, run, scale, marks=null;
const message = text => $('message').textContent=text;

function controls() {
  const locked = opening || !!run;
  $('start').disabled = opening;
  $('stop').disabled = !stream && !opening;
  for (const id of ['device','target','res','length','mirror']) $(id).disabled=locked;
  for (const id of ['apply','run','measure']) $(id).disabled=locked || !track;
  if (pending) $('run').disabled=true;
  for (const el of $('hardware').querySelectorAll('input,select')) el.disabled=locked;
}

function clearScale() {
  scale=null;
  marks=null;
  video.style.cursor='';
  $('measure').textContent='Mark endpoints';
  $('scale').textContent='';
  document.querySelectorAll('.point').forEach(el=>el.remove());
}

function stop() {
  generation++;
  if (run) cancelTest('Test discarded because the camera stopped.');
  if (nativeFrames) video.cancelVideoFrameCallback(callback);
  else cancelAnimationFrame(callback);
  stream?.getTracks().forEach(t=>t.stop());
  video.srcObject=null;
  stream=track=null;
  opening=false;
  frames=[];
  lastSample=-Infinity;
  lastTime=-1;
  clearScale();
  $('empty').hidden=false;
  $('badge').textContent='Offline';
  $('badge').className='';
  $('screen').style.aspectRatio='';
  $('grid').hidden=true;
  for (const id of ['size','rate','fps','light']) $(id).textContent='–';
  for (const id of ['gap','clip']) $(id).textContent='';
  for (const id of ['hist','timing']) $(id).getContext('2d').clearRect(0,0,576,110);
  $('hardware').textContent='Start the camera to check available controls.';
  message('Camera off. Session results stay here until you reload.');
  controls();
}

async function start() {
  stop();
  pending=false;
  opening=true;
  controls();
  const version = generation;
  const width=+$('res').value, fps=+$('target').value, device=$('device').value;
  requested = [width ? width+'×'+width*9/16 : 'Auto',fps||'Auto'].join(' @ ');
  const options = {};
  if (width) Object.assign(options,{width:{ideal:width},height:{ideal:width*9/16}});
  if (fps) options.frameRate={ideal:fps};
  if (device) options.deviceId={exact:device};
  message('Waiting for camera access…');
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Error('Use HTTPS or localhost in a browser with camera support.');
    const next = await navigator.mediaDevices.getUserMedia({audio:false,video:options});
    if (version!==generation) {
      next.getTracks().forEach(t=>t.stop());
      return;
    }
    stream=next;
    track=next.getVideoTracks()[0];
    track.onended=()=>{if(version===generation){stop();message('Camera disconnected. Choose a camera and retry.')}};
    video.srcObject=stream;
    await video.play();
    if (version!==generation) return;
    opening=false;
    $('empty').hidden=true;
    $('badge').className='live';
    $('grid').hidden=!$('thirds').checked;
    updateSize();
    hardware();
    controls();
    message('Requested '+requested+'. '+(nativeFrames?'Counting video frame callbacks.':'Estimating updates from video time changes.'));
    tick();
    const devices=await navigator.mediaDevices.enumerateDevices().catch(()=>[]);
    if (version!==generation || !devices.length) return;
    $('device').replaceChildren(new Option('Default camera',''));
    devices.filter(d=>d.kind==='videoinput').forEach((d,i)=>{
      $('device').add(new Option(d.label || 'Camera '+(i+1),d.deviceId));
    });
    $('device').value=track.getSettings().deviceId || '';
  } catch(error) {
    if (version!==generation) return;
    stop();
    message(error.name==='NotAllowedError' ? 'Camera access denied. Allow it in site settings and retry.' : error.message);
  }
}

function updateSize() {
  if (!track || !video.videoWidth) return;
  const size=video.videoWidth+'×'+video.videoHeight;
  if ($('size').textContent!==size) {
    if (run) cancelTest('Dimensions changed. Run the test again.');
    clearScale();
    $('screen').style.aspectRatio=video.videoWidth+'/'+video.videoHeight;
    $('size').textContent=size;
  }
  $('rate').textContent=num(track.getSettings().frameRate);
}

function hardware() {
  const caps=track.getCapabilities?.() || {};
  const settings=track.getSettings();
  const box=$('hardware');
  box.replaceChildren();
  for (const [key,title] of Object.entries({
    exposureMode:'Exposure mode', exposureCompensation:'Exposure compensation',
    exposureTime:'Exposure time', brightness:'Brightness', contrast:'Contrast',
    focusMode:'Focus mode', focusDistance:'Focus distance', whiteBalanceMode:'White balance'
  })) {
    const cap=caps[key], current=settings[key];
    if (!cap || current==null) continue;
    if (key==='exposureTime' && settings.exposureMode!=='manual') continue;
    if (key==='focusDistance' && settings.focusMode!=='manual') continue;
    const choices=Array.isArray(cap);
    if (choices ? cap.length<2 : !(cap.max>cap.min)) continue;
    const label=document.createElement('label');
    const el=document.createElement(choices?'select':'input');
    const out=document.createElement('output');
    if (choices) cap.forEach(s=>el.add(new Option(s,s)));
    else {
      Object.assign(el,{type:'range',min:cap.min,max:cap.max,step:cap.step||'any'});
      out.value=current;
      el.oninput=()=>out.value=el.value;
    }
    el.value=current;
    el.onchange=async()=>{
      const active=track;
      const value=choices ? el.value : +el.value;
      opening=true;
      controls();
      try {
        const constraints=active.getConstraints();
        const advanced=Object.assign({},...(constraints.advanced||[]),{[key]:value});
        if (key==='focusMode') delete advanced.focusDistance;
        if (key==='exposureMode') delete advanced.exposureTime;
        await active.applyConstraints({...constraints,advanced:[advanced]});
        if (track!==active) return;
        clearScale();
        updateSize();
        message(title+' reported by camera: '+active.getSettings()[key]);
      } catch(e) {
        if (track===active) message(e.message);
      } finally {
        if (track===active) {opening=false;hardware();controls()}
      }
    };
    label.append(title+' ',out,el);
    box.append(label);
  }
  if (!box.childElementCount) box.textContent='This camera and browser expose no adjustable controls here. Try changing room lighting.';
}

function bars(id,values,maximum,guide) {
  const c=$(id).getContext('2d');
  c.clearRect(0,0,576,110);
  c.fillStyle='#27806b';
  const w=576/values.length;
  values.forEach((v,i)=>c.fillRect(i*w,110,Math.max(1,w-1),-v*105/maximum));
  if (guide) {
    c.fillStyle='#d36a35';
    c.fillRect(0,110-guide*105/maximum,576,2);
  }
}

function tick() {
  if (!track) return;
  callback=nativeFrames ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
  if (video.readyState<2 || (!nativeFrames && video.currentTime===lastTime)) return;
  lastTime=video.currentTime;
  const now=performance.now();
  frames.push(now);
  while (frames[0]<now-3000) frames.shift();
  if (run && now<=run.end) run.times.push(now);
  if (now-lastSample<200) return;
  lastSample=now;
  updateSize();
  $('badge').textContent='Live';
  ctx.drawImage(video,0,0,160,90);
  const light=histogram(ctx.getImageData(0,0,160,90).data);
  if (run && now<=run.end) run.light.push(light.mean);
  const gaps=intervals(frames);
  const {fps,p95}=summarize(gaps);
  $('fps').textContent=num(fps);
  $('gap').textContent='p95 · '+num(p95)+' ms';
  $('light').textContent=Math.round(light.mean)+' / 255';
  $('clip').textContent=num(light.edges)+'% near limits';
  const period=1000/track.getSettings().frameRate;
  bars('timing',gaps,Math.max(65,...gaps,Number.isFinite(period)?period:0),Number.isFinite(period)?period:0);
  bars('hist',light.bins,Math.max(1,...light.bins));
}

function cancelTest(note) {
  run=null;
  $('progress').hidden=true;
  $('cue').textContent=note;
  controls();
}

function begin() {
  if (marks) clearScale();
  const now=performance.now();
  run={start:now,end:now+10000,times:[],light:[],settings:track.getSettings()};
  $('progress').value=0;
  $('progress').hidden=false;
  $('cue').textContent='Hold still';
  controls();
}

function finish() {
  const {times,light,settings}=run;
  if (times.length<2 || !light.length) return cancelTest('Too few observations. Try again.');
  const gaps=intervals(times);
  const {p95}=summarize(gaps);
  const mean=light.reduce((a,b)=>a+b,0)/light.length;
  const hold=times.filter(t=>t<run.start+5000);
  const motion=times.slice(hold.length);
  const row={
    run:results.length+1, requested,
    reported:$('size').textContent+' @ '+num(settings.frameRate),
    observed_fps:times.length/10, p95_ms:num(p95), mean_luma:num(mean),
    px_per_cm:scale?.toFixed(3)||'–',
    hold_fps:hold.length/5, motion_fps:motion.length/5,
    hold_p95_ms:num(summarize(intervals(hold)).p95),
    motion_p95_ms:num(summarize(intervals(motion)).p95),
    max_gap_ms:num(Math.max(...gaps,times[0]-run.start,run.end-times.at(-1))),
    observations:nativeFrames?'video callback':'video time estimate',
    camera_index:$('device').selectedIndex,
    mirror:$('mirror').checked
  };
  for (const key of ['exposureMode','exposureCompensation','exposureTime','focusMode','focusDistance','brightness','contrast','whiteBalanceMode']) {
    row[key]=settings[key]??'';
  }
  results.push(row);
  const tr=document.querySelector('tbody').insertRow();
  Object.values(row).slice(0,9).forEach(value=>tr.insertCell().textContent=value);
  $('hint').textContent='Each row covers 10 seconds. The 95th percentile shows the gap that 95% of observed frame intervals stayed at or below.';
  document.querySelector('table').hidden=false;
  $('save').disabled=false;
  cancelTest('Run '+results.length+' added to session results.');
}

setInterval(()=>{
  const now=performance.now();
  if (track && !opening && now-(frames.at(-1)??0)>1000) {
    $('badge').textContent='Waiting for frames';
    $('fps').textContent='0';
    $('light').textContent='–';
  }
  if (!run) return;
  if (now>=run.end) return finish();
  $('progress').value=(now-run.start)/1000;
  const remaining=Math.ceil((run.end-now)/1000);
  $('cue').textContent=remaining>5 ? 'Hold still · '+(remaining-5)+'s' : 'Wave both hands · '+remaining+'s';
},100);

$('save').onclick=()=>{
  const rows=[Object.keys(results[0]),...results.map(Object.values)];
  const csv=rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));
  link.download='camera-baselines.csv';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};

$('measure').onclick=()=>{
  const cancel=!!marks;
  clearScale();
  if (cancel) return;
  if (!$('length').checkValidity() || !(+$('length').value>0)) {
    $('scale').textContent='Enter a positive length.';
    return;
  }
  marks=[];
  $('measure').textContent='Cancel measurement';
  video.style.cursor='crosshair';
  $('scale').textContent='Click the first endpoint in the preview.';
};
video.onclick=e=>{
  if (!marks || run) return;
  const rect=video.getBoundingClientRect();
  const x=(e.clientX-rect.left)/rect.width, y=(e.clientY-rect.top)/rect.height;
  marks.push({x:x*video.videoWidth,y:y*video.videoHeight});
  const pin=document.createElement('span');
  pin.className='point';
  pin.style.left=x*100+'%';
  pin.style.top=y*100+'%';
  $('screen').append(pin);
  $('scale').textContent='Click the other endpoint.';
  if (marks.length===2) {
    scale=pixelsPerCm(...marks,+$('length').value);
    $('scale').textContent=scale ? scale.toFixed(3)+' px/cm at this depth. Recalibrate if the camera or subject moves in depth.' : 'Use two different points.';
    marks=null;
    video.style.cursor='';
    $('measure').textContent='Mark endpoints';
  }
};
for (const id of ['device','res','target']) {
  $(id).onchange=()=>{
    if (!track) return;
    pending=true;
    message('Apply the new settings before starting a test.');
    controls();
  };
}
$('length').oninput=clearScale;
$('thirds').onchange=()=>$('grid').hidden=!track || !$('thirds').checked;
$('mirror').onchange=()=>{
  clearScale();
  video.style.transform=$('mirror').checked ? 'scaleX(-1)' : '';
};
$('mirror').onchange();
$('start').onclick=$('apply').onclick=start;
$('stop').onclick=stop;
$('run').onclick=begin;
window.addEventListener('pagehide',stop);
document.addEventListener('visibilitychange',()=>{
  if (document.hidden && run) cancelTest('Discarded because the tab was hidden. Keep the lab visible during a test.');
});

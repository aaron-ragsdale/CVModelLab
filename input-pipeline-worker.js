importScripts('./spatial-core.js?v=1');
const {SIDES,IDS,posePoint}=self.SpatialCore;
const VERSION='0.10.36-rc.20260613',CDN='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@'+VERSION;
let pose,canvas,settings;
self.onmessage=async({data:m})=>{
 try{
  if(m.type==='ack'){
   const b=m.bitmap;const width=b.width,height=b.height;b.close();self.postMessage({id:m.id,ok:true,width,height});return;
  }
  if(m.type==='init'){
   settings=m.settings;importScripts(CDN+'/vision_bundle.js');const api=typeof Vision!=='undefined'?Vision:self.Vision;
   if(!api)throw Error('MediaPipe vision bundle unavailable');
   const start=performance.now(),wasm=await api.FilesetResolver.forVisionTasks(CDN+'/wasm'),n='pose_landmarker_'+settings.model;
   pose=await api.PoseLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/'+n+'/float16/1/'+n+'.task',delegate:settings.delegate},canvas:new OffscreenCanvas(1,1),runningMode:'IMAGE',numPoses:1,minPoseDetectionConfidence:.5,minPosePresenceConfidence:.5,minTrackingConfidence:.5});
   canvas=new OffscreenCanvas(1,1);
   self.postMessage({id:m.id,ok:true,initMs:performance.now()-start});return;
  }
  if(m.type!=='frame')throw Error('Unknown message type');
  const b=m.bitmap,w=m.sourceW,h=m.sourceH;let converted=null;
  try{
   const start=performance.now(),mode=settings.policy,scale=Math.min(1,640/w,480/h),lowW=Math.round(w*scale),lowH=Math.round(h*scale);
   let input=b,drawMs=0,snapshotMs=0;
   if(['nativeCanvas','lowCanvas','lowBitmap'].includes(mode)){
    const iw=mode==='nativeCanvas'?w:lowW,ih=mode==='nativeCanvas'?h:lowH;
    const drawStart=performance.now();if(canvas.width!==iw||canvas.height!==ih){canvas.width=iw;canvas.height=ih;}
    canvas.getContext('2d').drawImage(b,0,0,iw,ih);drawMs=performance.now()-drawStart;input=canvas;
    if(mode==='lowBitmap'){const snapStart=performance.now();converted=canvas.transferToImageBitmap();snapshotMs=performance.now()-snapStart;input=converted;}
   }
   const before=performance.now(),r=pose.detect(input),after=performance.now(),landmarks=r.landmarks?.[0]||[],wrists={},fused={},quality={},rois={},decisions={},assigned={};
   for(const side of SIDES){const i=IDS[side].wrist,p=posePoint(landmarks,i,w,h);wrists[side]=p;fused[side]={point:p,source:p?'pose':'missing'};quality[side]={visibility:landmarks[i]?.visibility??null,presence:landmarks[i]?.presence??null};rois[side]=null;decisions[side]={call:false,reason:'pose only'};assigned[side]=null;}
   self.postMessage({id:m.id,ok:true,wrists,fused,quality,rois,decisions,assigned,poseW:input.width,poseH:input.height,transferW:b.width,transferH:b.height,timing:{drawMs,snapshotMs,resizeMs:before-start,poseMs:after-before,roiMs:0,roiCalls:0,totalMs:performance.now()-start}});
  }finally{converted?.close();b.close();}
 }catch(e){self.postMessage({id:m.id,ok:false,error:e.message||String(e)});}
};

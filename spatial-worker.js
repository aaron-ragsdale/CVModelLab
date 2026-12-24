// Stateless hand detection on identical source images; pose VIDEO history retains source time.
importScripts('./spatial-core.js?v=1','./lighting-core.js?v=1');
const {SIDES,IDS,posePoint,makeROI,mapHand,associate}=self.SpatialCore;
const VERSION='0.10.36-rc.20260613',CDN='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@'+VERSION;
let pose,hand,low,crops,source,settings;
function readHands(r,rect,w,h,origin){
 return (r.landmarks||[]).map((lm,i)=>{
  const category=(r.handedness??r.handednesses)?.[i]?.[0];
  return mapHand(lm,rect,w,h,category?.categoryName??'',category?.score??null,origin);
 }).filter(Boolean);
}
self.onmessage=async({data:m})=>{
 try{
  if(m.type==='init'){
   settings=m.settings;
   importScripts(CDN+'/vision_bundle.js');
   const api=typeof Vision!=='undefined'?Vision:self.Vision;
   if(!api)throw Error('Classic MediaPipe bundle did not expose Vision');
   const start=performance.now(),wasm=await api.FilesetResolver.forVisionTasks(CDN+'/wasm'),n='pose_landmarker_'+settings.model;
   pose=await api.PoseLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/'+n+'/float16/1/'+n+'.task',delegate:settings.delegate},canvas:new OffscreenCanvas(1,1),runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:.5,minPosePresenceConfidence:.5,minTrackingConfidence:.5});
   hand=await api.HandLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',delegate:settings.delegate},canvas:new OffscreenCanvas(1,1),runningMode:'IMAGE',numHands:2,minHandDetectionConfidence:.5,minHandPresenceConfidence:.5,minTrackingConfidence:.5});
   low=new OffscreenCanvas(1,1);crops=new OffscreenCanvas(1,1);source=new OffscreenCanvas(1,1);
   self.postMessage({id:m.id,ok:true,initMs:performance.now()-start});
  }else if(m.type==='frame'){
   const b=m.bitmap,w=b.width,h=b.height;
   try{
    const start=performance.now(),mode=settings.preprocess??'raw';
    let input=b,lighting=null,preprocessMs=0;
    // Capture full-resolution pixels only once per pass. Raw control uses the unmodified bitmap.
    if(settings.preprocess){
     if(source.width!==w||source.height!==h){source.width=w;source.height=h;}
     const sc=source.getContext('2d',{willReadFrequently:true});sc.drawImage(b,0,0,w,h);
     const pixels=sc.getImageData(0,0,w,h);lighting=self.LightingCore.transform(pixels.data,mode);
     if(mode!=='raw'){sc.putImageData(pixels,0,0);input=source;}
     preprocessMs=performance.now()-start;
    }
    const resizeStart=performance.now(),scale=Math.min(1,640/w,480/h),lw=Math.round(w*scale),lh=Math.round(h*scale);
    if(low.width!==lw||low.height!==lh){low.width=lw;low.height=lh;}
    low.getContext('2d').drawImage(input,0,0,lw,lh);const beforePose=performance.now();
    const r=pose.detectForVideo(low,m.t),afterPose=performance.now();
    const landmarks=(r.landmarks?.[0]||[]).map(p=>({x:p.x,y:p.y,z:p.z,visibility:p.visibility,presence:p.presence}));
    const wrists={},rois={};
    for(const side of SIDES){const ids=IDS[side];wrists[side]=posePoint(landmarks,ids.wrist,w,h);rois[side]=makeROI(wrists[side],posePoint(landmarks,ids.elbow,w,h),w,h,settings.roiScale);}
    const runFull=()=>{const t=performance.now(),v=readHands(hand.detect(input),{x:0,y:0,w,h},w,h,'full');return {v,ms:performance.now()-t};};
    const runROI=()=>{const t=performance.now();let calls=0;const v=[];
     for(const side of SIDES){const rect=rois[side];if(!rect)continue;calls++;
      // Crop from original image, never from the downsampled pose input.
      if(crops.width!==rect.w||crops.height!==rect.h){crops.width=rect.w;crops.height=rect.h;}
      crops.getContext('2d').drawImage(input,rect.x,rect.y,rect.w,rect.h,0,0,rect.w,rect.h);
      v.push(...readHands(hand.detect(crops),rect,w,h,side));
     }
     return {v,ms:performance.now()-t,calls};
    };
    // Alternate method order to reduce systematic warm/cache ordering effects.
    let full,roi;if(m.index%2===0){full=runFull();roi=runROI();}else{roi=runROI();full=runFull();}
    const fullAssigned=associate(full.v,wrists,w,h),roiAssigned=associate(roi.v,wrists,w,h,rois);
    self.postMessage({id:m.id,ok:true,landmarks,wrists,rois,fullCandidates:full.v,roiCandidates:roi.v,fullAssigned,roiAssigned,poseW:lw,poseH:lh,lighting,timing:{preprocessMs,resizeMs:beforePose-resizeStart,poseMs:afterPose-beforePose,fullMs:full.ms,roiMs:roi.ms,roiCalls:roi.calls,totalMs:performance.now()-start}});
   }finally{b.close();}
  }
 }catch(e){self.postMessage({id:m.id,ok:false,error:e.message||String(e)});}
};

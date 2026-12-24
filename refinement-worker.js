importScripts('./spatial-core.js?v=1','./refinement-core.js?v=1');
const {SIDES,IDS,posePoint,makeROI,mapHand,associate}=self.SpatialCore;
const {createScheduler,fuse}=self.RefinementCore;
const VERSION='0.10.36-rc.20260613',CDN='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@'+VERSION;
let pose,hand,low,crops,settings,scheduler;
self.onmessage=async({data:m})=>{
 try{
  if(m.type==='init'){
   settings=m.settings;importScripts(CDN+'/vision_bundle.js');const api=typeof Vision!=='undefined'?Vision:self.Vision;
   if(!api)throw Error('Classic MediaPipe bundle did not expose Vision');
   const start=performance.now(),wasm=await api.FilesetResolver.forVisionTasks(CDN+'/wasm'),n='pose_landmarker_'+settings.model;
   pose=await api.PoseLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/'+n+'/float16/1/'+n+'.task',delegate:settings.delegate},canvas:new OffscreenCanvas(1,1),runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:.5,minPosePresenceConfidence:.5,minTrackingConfidence:.5});
   if(settings.policy!=='poseOnly')hand=await api.HandLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',delegate:settings.delegate},canvas:new OffscreenCanvas(1,1),runningMode:'IMAGE',numHands:2,minHandDetectionConfidence:.5,minHandPresenceConfidence:.5,minTrackingConfidence:.5});
   low=new OffscreenCanvas(1,1);crops=new OffscreenCanvas(1,1);scheduler=null;
   self.postMessage({id:m.id,ok:true,initMs:performance.now()-start});
  }else if(m.type==='frame'){
   const b=m.bitmap,w=b.width,h=b.height;
   try{
    const start=performance.now(),scale=Math.min(1,640/w,480/h),lw=Math.round(w*scale),lh=Math.round(h*scale);
    if(!scheduler)scheduler=createScheduler(settings.policy,w,h);
    if(low.width!==lw||low.height!==lh){low.width=lw;low.height=lh;}
    low.getContext('2d').drawImage(b,0,0,lw,lh);const beforePose=performance.now();
    const r=pose.detectForVideo(low,m.t),afterPose=performance.now(),landmarks=(r.landmarks?.[0]||[]).map(p=>({x:p.x,y:p.y,z:p.z,visibility:p.visibility,presence:p.presence}));
    const wrists={},rois={},quality={};
    for(const side of SIDES){const ids=IDS[side];wrists[side]=posePoint(landmarks,ids.wrist,w,h);rois[side]=makeROI(wrists[side],posePoint(landmarks,ids.elbow,w,h),w,h,settings.roiScale);const p=landmarks[ids.wrist];quality[side]={visibility:p?.visibility??null,presence:p?.presence??null};}
    const decisions=scheduler.step(m.t,wrists,rois,quality),roiStart=performance.now();let calls=0;const candidates=[];
    for(const side of SIDES){
     if(!decisions[side].call)continue;const rect=rois[side];calls++;
     if(crops.width!==rect.w||crops.height!==rect.h){crops.width=rect.w;crops.height=rect.h;}
     crops.getContext('2d').drawImage(b,rect.x,rect.y,rect.w,rect.h,0,0,rect.w,rect.h);
     const res=hand.detect(crops);
     for(let i=0;i<(res.landmarks||[]).length;i++){
      const category=(res.handedness??res.handednesses)?.[i]?.[0],v=mapHand(res.landmarks[i],rect,w,h,category?.categoryName??'',category?.score??null,side);
      if(v)candidates.push(v);
     }
    }
    // Restrict association and fusion to scheduled sides; never use an old hand measurement.
    const eligible=Object.fromEntries(SIDES.map(s=>[s,decisions[s].call?wrists[s]:null]));
    const assigned=associate(candidates,eligible,w,h,rois),fused=Object.fromEntries(SIDES.map(s=>[s,fuse(wrists[s],assigned[s],decisions[s].call)]));
    const roiMs=performance.now()-roiStart;scheduler.feedback(m.t,wrists,assigned,decisions);
    self.postMessage({id:m.id,ok:true,landmarks,wrists,rois,quality,decisions,candidates,assigned,fused,poseW:lw,poseH:lh,config:scheduler.config,timing:{resizeMs:beforePose-start,poseMs:afterPose-beforePose,roiMs,roiCalls:calls,totalMs:performance.now()-start}});
   }finally{b.close();}
  }
 }catch(e){self.postMessage({id:m.id,ok:false,error:e.message||String(e)});}
};

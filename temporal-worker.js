// Match the proven execution and ReactionTimeCV classic worker. No video upload.
const VERSION='0.10.36-rc.20260613',CDN='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@'+VERSION;
let detector;
self.onmessage=async({data:m})=>{
 try{
  if(m.type==='init'){
   importScripts(CDN+'/vision_bundle.js');const api=typeof Vision!=='undefined'?Vision:self.Vision;
   if(!api)throw Error('Classic MediaPipe bundle did not expose Vision');
   const wasm=await api.FilesetResolver.forVisionTasks(CDN+'/wasm'),n='pose_landmarker_'+m.model;
   detector=await api.PoseLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/'+n+'/float16/1/'+n+'.task',delegate:m.delegate},canvas:new OffscreenCanvas(1,1),runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:.5,minPosePresenceConfidence:.5,minTrackingConfidence:.5});
   self.postMessage({id:m.id,ok:true});
  }else if(m.type==='frame'){
   try{
    const start=performance.now(),r=detector.detectForVideo(m.bitmap,m.t),inferMs=performance.now()-start;
    const landmarks=(r.landmarks[0]||[]).map(p=>({x:p.x,y:p.y,z:p.z,visibility:p.visibility,presence:p.presence}));
    self.postMessage({id:m.id,ok:true,landmarks,inferMs});
   }finally{m.bitmap.close();}
  }
 }catch(e){self.postMessage({id:m.id,ok:false,error:e.message||String(e)});}
};

// Classic worker: the pinned MediaPipe build exposes Vision and supports importScripts.
const VERSION='0.10.36-rc.20260613';
const CDN='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@'+VERSION;
let detector;
function modelURL(model){const n='pose_landmarker_'+model;return 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/'+n+'/float16/1/'+n+'.task';}
function wrists(result){
 const p=result.landmarks[0]||[];
 return [15,16].map(i=>{let q=p[i];return q&&q.visibility>=.55&&(q.presence??1)>=.5&&q.x>=0&&q.x<=1&&q.y>=0&&q.y<=1?{x:q.x,y:q.y}:null;});
}
self.onmessage=async({data})=>{
 const {id,type}=data;
 try{
  if(type==='init'){
   if(typeof OffscreenCanvas==='undefined')throw Error('OffscreenCanvas unavailable');
   importScripts(CDN+'/vision_bundle.js');
   const api=typeof Vision!=='undefined'?Vision:self.Vision;
   if(!api)throw Error('MediaPipe classic worker bundle did not expose Vision');
   const wasm=await api.FilesetResolver.forVisionTasks(CDN+'/wasm');
   const canvas=new OffscreenCanvas(1,1);
   detector=await api.PoseLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:modelURL(data.model),delegate:data.delegate},canvas,runningMode:'VIDEO',numPoses:1,minPoseDetectionConfidence:.5,minPosePresenceConfidence:.5,minTrackingConfidence:.5});
   self.postMessage({id,ok:true});
  }else if(type==='frame'){
   const bitmap=data.bitmap;
   try{
    if(!detector)throw Error('Worker not initialized');
    const t=performance.now(),result=detector.detectForVideo(bitmap,data.media),inferenceMs=performance.now()-t;
    self.postMessage({id,ok:true,inferenceMs,wrists:wrists(result)});
   }finally{bitmap.close();}
  }else if(type==='close'){detector?.close();detector=null;self.postMessage({id,ok:true});}
 }catch(e){self.postMessage({id,ok:false,error:e?.message||String(e)});}
};

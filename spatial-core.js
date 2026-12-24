// Shared by classic inference worker and browser/Node tests. All coordinates are source-image pixels.
(function(root){
 const SIDES=['left','right'], IDS={left:{wrist:15,elbow:13},right:{wrist:16,elbow:14}};
 const METHODS=['poseWrist','wristEuro','wristKalman','fullWrist','roiWrist','fullPalm','roiPalm'];
 const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
 const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
 function valid(p,w,h){return !!p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=w&&p.y>=0&&p.y<=h;}
 function posePoint(l,i,w,h){const p=l?.[i];return p&&(p.visibility??0)>=.55&&(p.presence??1)>=.5&&valid(p,1,1)?{x:p.x*w,y:p.y*h}:null;}
 function makeROI(wrist,elbow,w,h,scale=2.1){
  if(!valid(wrist,w,h))return null;
  const arm=elbow?dist(wrist,elbow):0;
  const size=Math.min(w,h,Math.max(Math.min(w,h)*.18,arm*scale));
  // ROI centered on measured wrist; no extrapolated point used for interaction.
  const x=Math.round(clamp(wrist.x-size/2,0,w-size)),y=Math.round(clamp(wrist.y-size/2,0,h-size));
  const s=Math.max(1,Math.min(Math.round(size),w-x,h-y));
  return {x,y,w:s,h:s};
 }
 function mapHand(landmarks,rect,w,h,label='',score=null,origin='full'){
  if(landmarks?.length!==21)return null;
  const points=landmarks.map(p=>({x:rect.x+p.x*rect.w,y:rect.y+p.y*rect.h,z:p.z}));
  const wrist=points[0],ids=[0,5,9,13,17],palm={x:ids.reduce((s,i)=>s+points[i].x,0)/ids.length,y:ids.reduce((s,i)=>s+points[i].y,0)/ids.length};
  if(!valid(wrist,w,h)||!valid(palm,w,h))return null;
  return {wrist,palm,points,label,score,origin};
 }
 function associate(candidates,wrists,w,h,rois={}){
  // Assign jointly against measured anatomical wrists; never reuse a candidate or near-duplicate crop detection.
  // The same spatial gate applies to both full-image and cropped hands. No pose wrist => no attributed hand.
  const gate=Math.hypot(w,h)*.12,duplicate=Math.max(8,Math.hypot(w,h)*.015);
  let best={left:null,right:null},bestCount=-1,bestCost=Infinity;
  const choices=[null,...candidates];
  for(const a of choices)for(const b of choices){
   if(a&&b&&(a===b||dist(a.wrist,b.wrist)<duplicate))continue;
   const pair={left:a,right:b};let cost=0,count=0,ok=true;
   for(const side of SIDES){const c=pair[side];if(!c)continue;const p=wrists[side],d=p?dist(p,c.wrist):Infinity;
    if(d>gate||(rois[side]&&c.origin!=='full'&&c.origin!==side)){ok=false;break;}cost+=d;count++;
   }
   if(ok&&(count>bestCount||(count===bestCount&&cost<bestCost))){best=pair;bestCount=count;bestCost=cost;}
  }
  return best;
 }
 function q(values,p){if(!values.length)return null;const s=[...values].sort((a,b)=>a-b),i=(s.length-1)*p,j=Math.floor(i);return s[j]+(s[Math.ceil(i)]-s[j])*(i-j);}
 function rms(a){return a.length?Math.sqrt(a.reduce((s,v)=>s+v*v,0)/a.length):null;}
 function summary(frames,labels){
  const out={};const byLabel=new Map(labels.map(a=>[a.index+':'+a.side+':'+a.kind,a]));
  for(const name of METHODS){
   const kind=name.endsWith('Palm')?'palm':'wrist',errors=[],steps=[];let validCount=0,labelCount=0,commonLabelCount=0;const commonErrors=[];
   const group=METHODS.filter(m=>m.endsWith('Palm')===(kind==='palm'));
   for(let i=0;i<frames.length;i++)for(const side of SIDES){
    const p=frames[i].outputs?.[name]?.[side],a=byLabel.get(i+':'+side+':'+kind);
    if(p)validCount++;
    if(a){labelCount++;if(p)errors.push(dist(p,a));if(group.every(m=>frames[i].outputs?.[m]?.[side])){commonLabelCount++;commonErrors.push(dist(p,a));}}
    const dt=i?frames[i].t-frames[i-1].t:0,prev=i?frames[i-1].outputs?.[name]?.[side]:null;
    if(p&&prev&&dt>0&&dt<=250)steps.push(dist(p,prev));
   }
   out[name]={valid:validCount,possible:frames.length*2,stepP95:q(steps,.95),stepPairs:steps.length,labels:labelCount,paired:errors.length,rmse:rms(errors),commonLabels:commonLabelCount,commonRmse:rms(commonErrors)};
  }
  return out;
 }
 root.SpatialCore={SIDES,IDS,METHODS,valid,posePoint,makeROI,mapHand,associate,q,summary};
})(globalThis);

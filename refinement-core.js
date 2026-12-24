// Causal scheduling decisions use only current and prior pose/refinement measurements.
(function(root){
 const SIDES=['left','right'],POLICIES=['poseOnly','continuous','fixed5','fixed10','adaptive'];
 const CONFIG={refreshMs:500,minIntervalMs:100,lowVisibility:.85,lowPresence:.85,fastDiagonalPerSec:.65,edgeFraction:.08,disagreementFraction:.04,maxDisagreementAgeMs:500};
 const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
 function createScheduler(policy,w,h,options={}){
  if(!POLICIES.includes(policy))throw Error('Invalid policy');
  const c={...CONFIG,...options},diagonal=Math.hypot(w,h),states=Object.fromEntries(SIDES.map(side=>[side,{lastCall:-Infinity,nextDue:null,lastPose:null,lastT:null,lastDisagreement:null,lastRefinementT:-Infinity}]));
  let lastFrame=-Infinity;
  function step(t,wrists,rois,quality){
   if(!Number.isFinite(t)||t<=lastFrame)throw Error('Nonmonotonic source time');lastFrame=t;
   const output={};
   for(const side of SIDES){
    const s=states[side],p=wrists[side],q=quality[side]??{},age=t-s.lastCall;
    let reason='not due',call=false;
    const velocity=p&&s.lastPose&&s.lastT!==null&&t>s.lastT?dist(p,s.lastPose)/diagonal/((t-s.lastT)/1000):null;
    const reentry=!!p&&!s.lastPose,nearEdge=!!p&&(p.x<w*c.edgeFraction||p.x>w*(1-c.edgeFraction)||p.y<h*c.edgeFraction||p.y>h*(1-c.edgeFraction));
    const lowQuality=(q.visibility??0)<c.lowVisibility||(q.presence??1)<c.lowPresence;
    const disagreement=t-s.lastRefinementT<=c.maxDisagreementAgeMs&&s.lastDisagreement!==null&&s.lastDisagreement>c.disagreementFraction*diagonal;
    if(policy==='poseOnly')reason='pose only';
    else if(!p||!rois[side])reason='no usable pose ROI';
    else if(policy==='continuous'){call=true;reason='every available frame';}
    else if(policy==='fixed5'||policy==='fixed10'){
     const interval=policy==='fixed5'?200:100;
     if(s.nextDue===null||t+1>=s.nextDue){call=true;reason='fixed deadline';if(s.nextDue===null)s.nextDue=t+interval;else {s.nextDue+=interval;if(s.nextDue<=t)s.nextDue=t+interval;}}
    }else if(age>=c.minIntervalMs){
     if(reentry){call=true;reason='acquisition/reentry';}
     else if(lowQuality){call=true;reason='low pose confidence';}
     else if(velocity!==null&&velocity>c.fastDiagonalPerSec){call=true;reason='rapid movement';}
     else if(nearEdge){call=true;reason='near edge';}
     else if(disagreement){call=true;reason='recent model disagreement';}
     else if(age>=c.refreshMs){call=true;reason='periodic refresh';}
    }else reason='adaptive rate limit';
    if(call)s.lastCall=t;s.lastPose=p;s.lastT=t;
    output[side]={call,reason,velocity,lowQuality,nearEdge,disagreement};
   }
   return output;
  }
  function feedback(t,wrists,assigned,decisions){
   for(const side of SIDES){
    if(!decisions[side].call)continue;const s=states[side],p=wrists[side],hand=assigned[side];
    s.lastRefinementT=t;s.lastDisagreement=p&&hand?.wrist?dist(p,hand.wrist):null;
   }
  }
  return {step,feedback,config:c};
 }
 function fuse(wrist,assigned,requested){
  if(requested&&assigned?.wrist)return {point:assigned.wrist,source:'hand'};
  return {point:wrist??null,source:wrist?'pose':'missing'};
 }
 function quantile(values,p){if(!values.length)return null;const a=[...values].sort((x,y)=>x-y),i=(a.length-1)*p,j=Math.floor(i);return a[j]+(a[Math.ceil(i)]-a[j])*(i-j);}
 function summarize(runs,labels){
  const shared=labels.filter(a=>runs.every(r=>r.frames[a.index]?.fused?.[a.side]?.point));
  const rms=(a,r)=>a.length?Math.sqrt(a.reduce((sum,v)=>{const p=r.frames[v.index].fused[v.side].point;return sum+(p.x-v.x)**2+(p.y-v.y)**2;},0)/a.length):null;
  return runs.map(r=>{
   const frames=r.frames,valid=frames.flatMap(f=>SIDES.map(s=>f.fused[s])).filter(v=>v.point);
   const requested=frames.reduce((n,f)=>n+f.timing.roiCalls,0),successful=valid.filter(v=>v.source==='hand').length,paired=labels.filter(a=>frames[a.index]?.fused?.[a.side]?.point);
   const steps=[];for(let i=1;i<frames.length;i++){const dt=frames[i].t-frames[i-1].t;if(dt<=0||dt>250)continue;for(const s of SIDES){const a=frames[i-1].fused[s].point,b=frames[i].fused[s].point;if(a&&b)steps.push(dist(a,b));}}
   const seconds=frames.length>1?(frames.at(-1).t-frames[0].t)/1000:null,ms=frames.map(f=>f.timing.totalMs);
   return {policy:r.settings.policy,frames:frames.length,valid:valid.length,possible:frames.length*2,requested,successful,handCallsPerSecond:seconds>0?requested/seconds:null,stepP95:quantile(steps,.95),steps:steps.length,referenceRMSE:rms(paired,r),paired:paired.length,sharedRMSE:rms(shared,r),shared:shared.length,poseP50:quantile(frames.map(f=>f.timing.poseMs),.5),roiP50:quantile(frames.map(f=>f.timing.roiMs),.5),roiTotal:frames.reduce((n,f)=>n+f.timing.roiMs,0),totalP50:quantile(ms,.5),totalP95:quantile(ms,.95)};
  });
 }
 root.RefinementCore={SIDES,POLICIES,CONFIG,createScheduler,fuse,quantile,summarize};
})(globalThis);

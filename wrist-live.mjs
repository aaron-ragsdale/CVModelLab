// Causal, pixel-space wrist estimators. All policies consume identical timestamps.
export const POLICIES=['raw','euro','kalman','hybrid'];
export const SIDES={left:{wrist:15,elbow:13,shoulder:11},right:{wrist:16,elbow:14,shoulder:12}};
export const DEFAULTS={visibility:.55,presence:.5,cutoff:1.5,beta:.015,derivativeCutoff:1,measurementNoise:6,accelerationNoise:1200,maxGapMs:150,maxPredictionMs:100,innovationGate:16,extremeGate:100,anatomyRatio:2.1,anatomyMarginPx:30};
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export function observation(landmarks,index,w,h,c=DEFAULTS){
 const p=landmarks?.[index];return p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&(p.visibility??0)>=c.visibility&&(p.presence??1)>=c.presence&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1?{x:p.x*w,y:p.y*h}:null;
}
const alpha=(fc,dt)=>1/(1+1/(2*Math.PI*fc*dt));
function euroInit(p,t){return {x:p.x,y:p.y,last:p,vx:0,vy:0,t};}
function euroStep(s,p,t,c){
 if(!s||t<=s.t||t-s.t>c.maxGapMs)return euroInit(p,t);
 const dt=(t-s.t)/1000,d=alpha(c.derivativeCutoff,dt);
 const vx=s.vx+d*((p.x-s.last.x)/dt-s.vx),vy=s.vy+d*((p.y-s.last.y)/dt-s.vy);
 const a=alpha(c.cutoff+c.beta*Math.hypot(vx,vy),dt);
 return {x:s.x+a*(p.x-s.x),y:s.y+a*(p.y-s.y),last:p,vx,vy,t};
}
function axis(p,c){return {p,v:0,a:c.measurementNoise**2,b:0,d:500**2};}
function predict(s,dt,c){
 const q=c.accelerationNoise**2,d2=dt*dt;
 return {p:s.p+s.v*dt,v:s.v,a:s.a+2*dt*s.b+d2*s.d+q*d2*d2/4,b:s.b+dt*s.d+q*d2*dt/2,d:s.d+q*d2};
}
function update(s,meas,c){
 const S=s.a+c.measurementNoise**2,k0=s.a/S,k1=s.b/S,err=meas-s.p;
 return {p:s.p+k0*err,v:s.v+k1*err,a:Math.max(1e-6,(1-k0)*s.a),b:(1-k0)*s.b,d:Math.max(1e-6,s.d-k1*s.b)};
}
const median=a=>a.length?[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)]:null;
function kInit(p,t,arm,c){return {x:axis(p.x,c),y:axis(p.y,c),t,observedAt:t,arm:arm?[arm]:[],rejects:0};}
function within(p,w,h){return p.x>=0&&p.x<=w&&p.y>=0&&p.y<=h;}
function value(s){return {x:s.x.p,y:s.y.p};}
function result(point,source,reason='',nis=null){return {point,source,reason,nis};}
function* trackSide(policy,ids,w,h,c){
 let s=null;let sample=yield;
 while(true){
  const t=sample.t,p=observation(sample.landmarks,ids.wrist,w,h,c),elbow=observation(sample.landmarks,ids.elbow,w,h,c),shoulder=observation(sample.landmarks,ids.shoulder,w,h,c);
  const arm=p&&elbow?dist(p,elbow):null;
  if(policy==='raw'){sample=yield result(p,p?'observed':'invalid',p?'':'missing');continue;}
  if(policy==='euro'){
   if(!p){s=null;sample=yield result(null,'invalid','missing');continue;}
   s=euroStep(s,p,t,c);sample=yield result({x:s.x,y:s.y},'filtered');continue;
  }
  if(s&&(t<=s.t||t-s.observedAt>c.maxGapMs||t-s.t>c.maxGapMs))s=null;
  if(!s){
   if(p){s=kInit(p,t,arm,c);sample=yield result(p,'filtered','initialized');}
   else sample=yield result(null,'invalid','missing');
   continue;
  }
  const dt=(t-s.t)/1000;
  s.x=predict(s.x,dt,c);s.y=predict(s.y,dt,c);s.t=t;
  const estimated=value(s);
  if(!p){
   const canPredict=policy==='hybrid'&&t-s.observedAt<=c.maxPredictionMs&&within(estimated,w,h);
   sample=yield result(canPredict?estimated:null,canPredict?'predicted':'invalid','missing');continue;
  }
  const nis=(p.x-estimated.x)**2/(s.x.a+c.measurementNoise**2)+(p.y-estimated.y)**2/(s.y.a+c.measurementNoise**2);
  const typical=median(s.arm),upper=elbow&&shoulder?dist(elbow,shoulder):null;
  // Foreshortening makes short limbs ambiguous. Only flag a gross excess against
  // recent accepted length; require both temporal inconsistency and anatomy evidence.
  const anatomy=arm!==null&&((typical!==null&&s.arm.length>=4&&arm>Math.max(typical*c.anatomyRatio,typical+c.anatomyMarginPx))||
   (upper!==null&&upper>=20&&arm>Math.max(upper*2.8,upper+c.anatomyMarginPx)));
  const reject=policy==='hybrid'&&(nis>c.extremeGate||(nis>c.innovationGate&&anatomy));
  if(reject){
   s.rejects++;
   const canPredict=s.rejects<3&&t-s.observedAt<=c.maxPredictionMs&&within(estimated,w,h);
   sample=yield result(canPredict?estimated:null,canPredict?'predicted':'invalid',anatomy?'anatomy+innovation':'extreme innovation',nis);
   // Recovery rule: three consecutive rejected observations clear state, so the next
   // available valid observation reacquires without extrapolating indefinitely.
   if(s.rejects>=3)s=null;continue;
  }
  s.x=update(s.x,p.x,c);s.y=update(s.y,p.y,c);s.observedAt=t;s.rejects=0;
  if(arm!==null){s.arm.push(arm);if(s.arm.length>15)s.arm.shift();}
  const filtered=value(s);
  sample=yield result(within(filtered,w,h)?filtered:null,within(filtered,w,h)?'filtered':'invalid',within(filtered,w,h)?'':'out of bounds',nis);
 }

}
export function createWristStream(w,h,options={}){
 const c={...DEFAULTS,...options},streams={};let last=-Infinity;
 for(const policy of POLICIES)for(const [side,ids] of Object.entries(SIDES)){
  const g=trackSide(policy,ids,w,h,c);g.next();streams[policy+':'+side]=g;
 }
 return {config:c,step(sample){
  if(!Number.isFinite(sample.t)||sample.t<=last)throw Error('Timestamps must be strictly increasing');
  last=sample.t;return Object.fromEntries(POLICIES.map(p=>[p,Object.fromEntries(Object.keys(SIDES).map(side=>[side,streams[p+':'+side].next(sample).value]))]));
 }};
}
// The same One Euro update for non-wrist measured points.
export function createEuroPointStream(options={}){
 const c={...DEFAULTS,...options};let s=null,last=-Infinity;
 return {step(p,t){if(!Number.isFinite(t)||t<=last)throw Error('Timestamps must be strictly increasing');last=t;
  if(!p){s=null;return null;}s=euroStep(s,p,t,c);return {x:s.x,y:s.y};}};
}

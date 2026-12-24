// Causal wrist tracking. All timestamps are media milliseconds; coordinates are replay pixels.
export const CONFIGS=[
 {id:'full',label:'Every frame',hz:0,method:'hold'},
 {id:'hold15',label:'15 Hz · hold',hz:15,method:'hold'},
 {id:'predict15',label:'15 Hz · Kalman',hz:15,method:'kalman'},
 {id:'flow15',label:'15 Hz · patch flow',hz:15,method:'flow'},
 {id:'hybrid15',label:'15 Hz · flow + Kalman',hz:15,method:'hybrid'},
 {id:'hybrid10',label:'10 Hz · flow + Kalman',hz:10,method:'hybrid'},
 {id:'adaptive',label:'Adaptive · flow + Kalman',hz:0,method:'hybrid',adaptive:true}
];
export const MAX_AGE=150;
export const usesFlow=c=>['flow','hybrid'].includes(c.method);
const predicted=c=>['kalman','hybrid'].includes(c.method);
const hypot=p=>Math.hypot(p.x,p.y);
export const inside=(p,w,h)=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.y>=0&&p.x<w&&p.y<h;
export function grayFrame(image){
 const w=image.width,h=image.height,rgba=image.getContext('2d').getImageData(0,0,w,h).data,data=new Uint8Array(w*h);
 for(let i=0;i<data.length;i++)data[i]=(77*rgba[i*4]+150*rgba[i*4+1]+29*rgba[i*4+2])>>8;
 return {w,h,data};
}
// Sparse local translational optical-flow approximation using textured image patches.
// Full-resolution integer displacement, coarse search then refinement; reject ambiguous,
// low-texture, high-residual and forward/backward inconsistent matches.
function findPatch(a,b,p,radius=20){
 const h=4,x=Math.round(p.x),y=Math.round(p.y);
 if(x<h||y<h||x>=a.w-h||y>=a.h-h||a.w!==b.w||a.h!==b.h)return null;
 let mean=0,sq=0,n=0;
 for(let dy=-h;dy<=h;dy++)for(let dx=-h;dx<=h;dx++){
  const v=a.data[(y+dy)*a.w+x+dx];mean+=v;sq+=v*v;n++;
 }
 if(sq/n-(mean/n)**2<36)return null;
 const cost=(ox,oy)=>{
  const u=x+ox,v=y+oy;if(u<h||v<h||u>=b.w-h||v>=b.h-h)return Infinity;
  let sum=0;
  for(let dy=-h;dy<=h;dy++)for(let dx=-h;dx<=h;dx++)sum+=Math.abs(a.data[(y+dy)*a.w+x+dx]-b.data[(v+dy)*b.w+u+dx]);
  return sum/n;
 };
 // Exhaustive bounded search avoids missing a textured patch on odd-pixel displacements.
 let best={dx:0,dy:0,c:Infinity},candidates=[];
 for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
  const c=cost(dx,dy);if(!Number.isFinite(c))continue;candidates.push({dx,dy,c});
  if(c<best.c)best={dx,dy,c};
 }
 if(best.c>25||Math.abs(best.dx)===radius||Math.abs(best.dy)===radius)return null;
 let second=Infinity;
 for(const q of candidates)if(Math.hypot(q.dx-best.dx,q.dy-best.dy)>2)second=Math.min(second,q.c);
 if(second-best.c<2)return null;
 return {x:p.x+best.dx,y:p.y+best.dy,residual:best.c};
}
export function patchFlow(a,b,p){
 if(!a||!b||!p)return null;
 const q=findPatch(a,b,p);if(!q)return null;
 const back=findPatch(b,a,q);
 return back&&Math.hypot(back.x-p.x,back.y-p.y)<=2?q:null;
}
// Two independent constant-velocity Kalman axes. Units: pixels, pixels/second.
class Axis{
 constructor(z){this.x=z;this.v=0;this.p=[16,0,0,10000];}
 predict(dt){
  const [a,b,c,d]=this.p,q=160000;
  this.x+=this.v*dt;
  this.p=[a+dt*(b+c)+dt*dt*d+q*dt**4/4,b+dt*d+q*dt**3/2,c+dt*d+q*dt**3/2,d+q*dt*dt];
 }
 update(z,r){
  const [a,b,c,d]=this.p,k=a/(a+r),j=c/(a+r),error=z-this.x;
  this.x+=k*error;this.v+=j*error;this.p=[(1-k)*a,(1-k)*b,c-j*a,d-j*b];
 }
}
class Wrist{
 constructor(){this.reset();}
 reset(){this.k=null;this.p=null;this.lastMeasurement=null;this.previous=null;this.lastDetector=null;this.speed=0;this.flowFailed=false;}
 step(t,dt,measurement,called,config,motion,w,h){
  this.flowFailed=false;
  const valid=inside(measurement,w,h);
  if(called){
   if(!valid){this.reset();return null;}
   if(this.previous&&t>this.previous.t)this.speed=Math.hypot(measurement.x-this.previous.x,measurement.y-this.previous.y)*1000/(t-this.previous.t);
   this.previous={...measurement,t};this.lastDetector=t;
   if(!this.k){this.k=[new Axis(measurement.x),new Axis(measurement.y)];}
   else{this.k.forEach(a=>a.predict(dt));this.k[0].update(measurement.x,9);this.k[1].update(measurement.y,9);}
   // Hold/flow output is corrected directly; Kalman modes use the filtered state.
   this.p=predicted(config)?{x:this.k[0].x,y:this.k[1].x}:{x:measurement.x,y:measurement.y};
   this.lastMeasurement=t;
   if(!inside(this.p,w,h)){this.reset();return null;}
   return {...this.p,source:'detector',age:0};
  }
  if(!this.p||!this.k||this.lastDetector===null||t-this.lastDetector>MAX_AGE){this.reset();return null;}
  const old=this.p;
  if(predicted(config))this.k.forEach(a=>a.predict(dt));
  if(usesFlow(config)){
   if(motion){
    const v=dt>0?Math.hypot(motion.x-old.x,motion.y-old.y)/dt:0;
    this.speed=v;
    if(predicted(config)){this.k[0].update(motion.x,25);this.k[1].update(motion.y,25);}
    else this.p={x:motion.x,y:motion.y};
    this.lastMeasurement=t;
   }else{this.flowFailed=true;if(!predicted(config)){this.p=null;return null;}}
  }
  if(predicted(config))this.p={x:this.k[0].x,y:this.k[1].x};
  if(!inside(this.p,w,h)){this.reset();return null;}
  return {...this.p,source:motion?'flow':predicted(config)?'prediction':'hold',age:t-this.lastDetector};
 }
}
export class Schedule{
 constructor(config){this.config=config;this.wrists=[new Wrist(),new Wrist()];this.lastCall=null;this.nextDue=null;this.lastFrame=null;}
 shouldDetect(t){
  const c=this.config;if(this.lastCall===null)return true;
  const elapsed=t-this.lastCall;
  if(c.adaptive){
   // Request inference quickly on missing points/failed flow or fast motion; otherwise
   // use 15 Hz for moderate movement and ~7.5 Hz at rest.
   const uncertain=this.wrists.some(w=>!w.p||w.flowFailed);
   const speed=Math.max(...this.wrists.map(w=>w.speed));
   const interval=uncertain||speed>350?1000/30:speed>80?1000/15:1000/7.5;
   return elapsed>=interval-2;
  }
  return !c.hz||t>=this.nextDue-2;
 }
 step(t,called,measurements,previousGray,currentGray,w,h){
  const dt=this.lastFrame===null?0:Math.max(0,(t-this.lastFrame)/1000);
  if(called){
   this.lastCall=t;
   if(this.config.hz){
    const period=1000/this.config.hz;
    if(this.nextDue===null)this.nextDue=t+period;
    else while(this.nextDue<=t+2)this.nextDue+=period;
   }
  }
  const outputs=this.wrists.map((a,i)=>{
   const flow=!called&&usesFlow(this.config)?patchFlow(previousGray,currentGray,a.p):null;
   return a.step(t,dt,measurements?.[i],called,this.config,flow,w,h);
  });
  this.lastFrame=t;return outputs;
 }
}
export function summarizeSchedule(rows,baseline){
 const calls=rows.filter(r=>r.called),elapsed=(rows.at(-1)?.media??0)-(rows[0]?.media??0);
 const gaps=rows.slice(1).map((r,i)=>r.media-rows[i].media).filter(n=>n>0);
 const sorted=[...gaps].sort((a,b)=>a-b),mid=Math.floor(sorted.length/2);
 const period=sorted.length?(sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2):0;
 const duration=(elapsed+period)/1000;
 let count=0,missing=0,both=0,error=0,hold=[],streak=[0,0],longest=0;
 for(let i=0;i<rows.length;i++)for(let s=0;s<2;s++){
  count++;const p=rows[i].points[s],ref=baseline?.[i]?.points[s];
  if(!p){missing++;longest=Math.max(longest,++streak[s]);}else{streak[s]=0;if(rows[i].t<2000)hold.push({s,p});}
  if(p&&ref){both++;error+=(p.x-ref.x)**2+(p.y-ref.y)**2;}
 }
 let spread=0,spreadN=0;
 for(let s=0;s<2;s++){const ps=hold.filter(q=>q.s===s).map(q=>q.p);if(ps.length<3)continue;const mx=ps.reduce((sum,p)=>sum+p.x,0)/ps.length,my=ps.reduce((sum,p)=>sum+p.y,0)/ps.length;for(const p of ps){spread+=(p.x-mx)**2+(p.y-my)**2;spreadN++;}}
 const timings=rows.map(r=>r.workMs).sort((a,b)=>a-b),p95=timings.length?timings[Math.ceil(.95*timings.length)-1]:null;
 return {calls:calls.length,rate:duration>0?calls.length/duration:null,coverage:count?100*(count-missing)/count:null,paired:both,rms:both?Math.sqrt(error/both):null,holdSpread:spreadN?Math.sqrt(spread/spreadN):null,longest,workMs:rows.reduce((a,b)=>a+b.workMs,0),p95};
}

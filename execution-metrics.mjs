export const MODES=[
 {id:'main-cpu',label:'Main · CPU',worker:false,delegate:'CPU'},
 {id:'main-gpu',label:'Main · GPU',worker:false,delegate:'GPU'},
 {id:'worker-cpu',label:'Worker · CPU',worker:true,delegate:'CPU'},
 {id:'worker-gpu',label:'Worker · GPU',worker:true,delegate:'GPU'}
];
// Latest source frame available at elapsed replay time; skip obsolete frames.
export function latestDue(frames,elapsed,last=-1){
 let i=last;
 while(i+1<frames.length&&frames[i+1].offset<=elapsed)i++;
 return i;
}
export function percentile(values,p=.95){
 if(!values.length)return null;
 const a=[...values].sort((x,y)=>x-y);
 return a[Math.max(0,Math.min(a.length-1,Math.ceil(p*a.length)-1))];
}
export function median(values){
 if(!values.length)return null;const a=[...values].sort((x,y)=>x-y),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;
}
export function summarizeExecution(samples,gaps,frameCount,duration){
 const total=gaps.reduce((a,b)=>a+b,0);
 return {submitted:samples.length,skipped:frameCount-samples.length,
  effectiveHz:duration>0?samples.length/(duration/1000):null,
  medianInferenceMs:median(samples.map(s=>s.inferenceMs)),
  p95InferenceMs:percentile(samples.map(s=>s.inferenceMs)),
  p95AgeMs:percentile(samples.map(s=>s.ageMs)),
  p95PrepareMs:percentile(samples.map(s=>s.prepareMs)),
  p95RoundTripMs:percentile(samples.map(s=>s.roundTripMs)),
  p95NonInferenceMs:percentile(samples.map(s=>Math.max(0,s.roundTripMs-s.inferenceMs))),
  renderHz:total>0?1000*gaps.length/total:null,p95RenderGapMs:percentile(gaps),
  renderGapsOver50:gaps.filter(n=>n>50).length,
  visibleWristFraction:samples.length?samples.reduce((n,s)=>n+s.wrists.filter(Boolean).length,0)/(samples.length*2):null};
}

// Repeat references to the original retained images, not copies; preserve monotonic timestamps.
export function repeatTimeline(frames,duration,repeats){
 if(!Number.isInteger(repeats)||repeats<1||!Number.isFinite(duration)||duration<=0||frames.at(-1)?.offset>=duration)throw Error('Invalid replay duration');
 return Array.from({length:repeats},(_,loop)=>frames.map(f=>({...f,offset:f.offset+loop*duration}))).flat();
}

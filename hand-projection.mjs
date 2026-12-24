// Causal virtual interaction anchors; not estimates of articulated hand anatomy.
// All distances use unmirrored 640x360-compatible image pixels, not game pixels.
import {createWristStream,createEuroPointStream,observation,DEFAULTS,SIDES} from './wrist-live.mjs';
export const ANCHORS=['fingers','wrist','wristEuro','wristKalman','wristHybrid','projected','projectedGuarded','projectedEuro'];
export const PROJECTION_DEFAULTS={extension:.35,minArmPx:12,collapseRatio:.45,stretchRatio:1.9,marginPx:12,history:15,minHistory:4,reseedAfter:3};
const valid=(p,w,h)=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=w&&p.y>=0&&p.y<=h;
const result=(point,source,reason='')=>({point,source,reason});
const invalid=reason=>result(null,'invalid',reason);
const d=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const median=xs=>xs.length?[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)]:null;
const fingers={left:[17,19,21],right:[18,20,22]};
export function createAnchorStream(w,h,opts={}){
 if(!(w>0&&h>0))throw Error('Invalid image dimensions');
 const config={...DEFAULTS,...PROJECTION_DEFAULTS,...opts};
 if(!Number.isFinite(config.extension)||config.extension<0||config.extension>1)throw Error('Extension must be in [0,1]');
 const wristStream=createWristStream(w,h,config),sideState={};let last=-Infinity;
 for(const side of Object.keys(SIDES))sideState[side]={lengths:[],rejects:0,lastObserved:-Infinity,filter:createEuroPointStream(config)};
 return {config,step(sample){
  const t=sample.t;if(!Number.isFinite(t)||t<=last)throw Error('Timestamps must be strictly increasing');last=t;
  const wrist=wristStream.step(sample),anchors=Object.fromEntries(ANCHORS.map(p=>[p,{}])),geometry={};
  for(const [side,ids] of Object.entries(SIDES)){
   const s=sideState[side],wp=wrist.raw[side].point,elbow=observation(sample.landmarks,ids.elbow,w,h,config);
   const f=fingers[side].map(i=>observation(sample.landmarks,i,w,h,config)).filter(Boolean);
   anchors.fingers[side]=f.length?result({x:f.reduce((n,p)=>n+p.x,0)/f.length,y:f.reduce((n,p)=>n+p.y,0)/f.length},'observed','fingers'):wp?result(wp,'observed','wrist fallback'):invalid('missing');
   for(const [p,k] of [['wrist','raw'],['wristEuro','euro'],['wristKalman','kalman'],['wristHybrid','hybrid']])anchors[p][side]=wrist[k][side];
   if(t-s.lastObserved>config.maxGapMs){s.lengths=[];s.rejects=0;}
   const length=wp&&elbow?d(wp,elbow):null,typical=median(s.lengths);
   const projected=wp&&elbow&&length>0?{x:wp.x+config.extension*(wp.x-elbow.x),y:wp.y+config.extension*(wp.y-elbow.y)}:null;
   anchors.projected[side]=valid(projected,w,h)?result(projected,'observed','computed'):invalid(projected?'out of bounds':'missing or degenerate');
   // Short projected lengths may be legitimate foreshortening. Withhold briefly rather
   // than extrapolating or forcing a fixed length. Re-seed after persistent changes.
   let reason='';
   if(!wp||!elbow)reason='missing wrist or elbow';
   else if(length<config.minArmPx)reason='degenerate forearm';
   else if(s.lengths.length>=config.minHistory&&length<typical*config.collapseRatio&&typical-length>config.marginPx)reason='forearm collapse';
   else if(s.lengths.length>=config.minHistory&&length>typical*config.stretchRatio&&length-typical>config.marginPx)reason='forearm stretch';
   if(reason==='forearm collapse'||reason==='forearm stretch'){
    s.rejects++;s.lastObserved=t;if(s.rejects>=config.reseedAfter){s.lengths=[];s.rejects=0;}
   }else if(!reason){
    s.lastObserved=t;s.rejects=0;s.lengths.push(length);if(s.lengths.length>config.history)s.lengths.shift();
   }else{s.rejects=0;}
   const guarded=reason?invalid(reason):anchors.projected[side];
   anchors.projectedGuarded[side]=guarded;
   const smooth=s.filter.step(guarded.point,t);
   anchors.projectedEuro[side]=valid(smooth,w,h)?result(smooth,'filtered','computed'):invalid(guarded.reason||'out of bounds');
   geometry[side]={forearmPx:length,referenceForearmPx:typical,guardReason:guarded.point?'':guarded.reason};
  }
  return {anchors,geometry};
 }};
}
// Never use extrapolated/missing estimates for game contacts. A projected point is
// an explicitly experimental mapped position derived from two current observations.
export function mapAnchorHands(frame,mode,w,h,W,H,{allowPrediction=false}={}){
 const pair=frame?.anchors?.[mode]||{};
 return Object.entries(pair).flatMap(([hand,v])=>{
  if(!v.point||(!allowPrediction&&v.source==='predicted'))return [];
  const point={x:(1-v.point.x/w)*W,y:v.point.y/h*H};
  return [{hand,...point,points:[{...point,id:'center'}],source:v.source}];
 });
}

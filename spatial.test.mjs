import test from 'node:test';
import assert from 'node:assert/strict';
import './spatial-core.js';
import {createWristStream} from './wrist-live.mjs';
const {makeROI,mapHand,associate,posePoint,summary,METHODS}=globalThis.SpatialCore;
const p=(x,y)=>({x,y});
const candidate=(x,y,origin='full')=>({wrist:p(x,y),palm:p(x,y+10),origin});
test('ROI remains inside actual image at edges, centered where possible',()=>{
 for(const w of [640,1280])for(const h of [360,720])for(const wrist of [p(0,0),p(w,h),p(w/2,h/2),p(w-2,3)]){
 const r=makeROI(wrist,p(w/2,h/2),w,h);assert.ok(r.x>=0&&r.y>=0&&r.x+r.w<=w&&r.y+r.h<=h);assert.ok(wrist.x>=r.x&&wrist.x<=r.x+r.w&&wrist.y>=r.y&&wrist.y<=r.y+r.h);
 }assert.equal(makeROI(null,null,640,360),null);
});
test('crop coordinates map precisely back to original pixels',()=>{
 const lm=Array.from({length:21},()=>p(.25,.5));const r=mapHand(lm,{x:100,y:80,w:200,h:200},640,360);assert.deepEqual(r.wrist,{x:150,y:180,z:undefined});assert.deepEqual(r.palm,p(150,180));
});
test('joint assignment retains anatomical identity with crossing spatial order',()=>{
 const left=candidate(490,100),right=candidate(150,100);
 const a=associate([right,left],{left:p(490,100),right:p(150,100)},640,360);assert.equal(a.left,left);assert.equal(a.right,right);
});
test('deduplicates overlapping crops and does not double assign a hand',()=>{
 const a=candidate(320,100,'left'),b=candidate(321,101,'right');
 const pair=associate([a,b],{left:p(320,100),right:p(321,100)},640,360,{left:{},right:{}});assert.equal(Number(!!pair.left)+Number(!!pair.right),1);
});
test('ROI candidate cannot migrate to opposite crop identity; unobserved pose stays missing',()=>{
 const a=candidate(300,100,'left');let pair=associate([a],{left:null,right:p(300,100)},640,360,{right:{}});assert.equal(pair.right,null);assert.equal(pair.left,null);
 pair=associate([candidate(600,300)],{left:p(30,30),right:null},640,360);assert.equal(pair.left,null);
});
test('pose uncertainty and out of image do not create a crop',()=>{
 assert.equal(posePoint([{x:.5,y:.5,visibility:.2}],0,640,360),null);
 assert.equal(posePoint([{x:1.2,y:.5,visibility:1}],0,640,360),null);
});
test('wrist and palm annotations remain separate; matched-label errors report counts',()=>{
 const outputs=Object.fromEntries(METHODS.map(m=>[m,{left:p(20,20),right:null}]));
 outputs.roiPalm.left=null;
 const stat=summary([{t:0,outputs}],[{index:0,side:'left',kind:'wrist',x:10,y:20},{index:0,side:'left',kind:'palm',x:20,y:20}]);
 assert.equal(stat.poseWrist.rmse,10);assert.equal(stat.fullPalm.rmse,0);assert.equal(stat.roiPalm.paired,0);assert.equal(stat.fullPalm.commonLabels,0);assert.equal(stat.poseWrist.commonLabels,1);
});
test('filters are causal in low-resolution pose coordinates',()=>{
 const s=createWristStream(640,360);const lm=Array.from({length:33},()=>({x:.5,y:.5,visibility:1,presence:1}));
 const a=s.step({t:0,landmarks:lm});assert.equal(a.euro.left.point.x,320);assert.throws(()=>s.step({t:0,landmarks:lm}));assert.equal(s.step({t:100,landmarks:[]}).euro.left.point,null);
});

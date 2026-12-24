import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const base=new URL('.',import.meta.url);
test('actual worker executes zero hand calls in pose-only and selective calls in adaptive',async()=>{
 let handInitializations=0,handCalls=0;const messages=[];
 class Canvas{constructor(w,h){this.width=w;this.height=h;}getContext(){return {drawImage:()=>{}};}}
 const mock={OffscreenCanvas:Canvas,performance:{now:()=>0}};mock.self=mock;mock.postMessage=m=>messages.push(m);
 mock.Vision={FilesetResolver:{forVisionTasks:async()=>({})},PoseLandmarker:{createFromOptions:async()=>({detectForVideo:()=>({landmarks:[Array.from({length:33},(_,i)=>({x:i===15?.25:i===16?.75:i===13?.35:i===14?.65:.5,y:.5,visibility:1,presence:1}))]})})},HandLandmarker:{createFromOptions:async()=>{handInitializations++;return {detect:()=>{handCalls++;return {landmarks:[Array.from({length:21},()=>({x:.5,y:.5,z:0}))]};}};}}};
 const context=vm.createContext(mock);mock.importScripts=(...urls)=>{for(const url of urls)if(url.startsWith('./'))vm.runInContext(fs.readFileSync(new URL(url.split('?')[0],base),'utf8'),context);};
 vm.runInContext(fs.readFileSync(new URL('refinement-worker.js',base),'utf8'),context);
 const send=async data=>{await mock.onmessage({data});const r=messages.at(-1);assert.equal(r.ok,true,r.error);return r;};
 const bmp=()=>({width:1280,height:720,close(){}});
 await send({id:1,type:'init',settings:{model:'lite',delegate:'GPU',policy:'poseOnly',roiScale:2.1}});const a=await send({id:2,type:'frame',bitmap:bmp(),t:1000});
 assert.equal(handInitializations,0);assert.equal(handCalls,0);assert.equal(a.fused.left.source,'pose');
 await send({id:3,type:'init',settings:{model:'lite',delegate:'GPU',policy:'adaptive',roiScale:2.1}});
 const b=await send({id:4,type:'frame',bitmap:bmp(),t:1000});assert.equal(b.timing.roiCalls,2);assert.equal(b.fused.left.source,'hand');
 const c=await send({id:5,type:'frame',bitmap:bmp(),t:1067});assert.equal(c.timing.roiCalls,0);assert.equal(c.fused.left.source,'pose');assert.equal(handCalls,2);
 const d=await send({id:6,type:'frame',bitmap:bmp(),t:1500});assert.equal(d.timing.roiCalls,2);assert.equal(handCalls,4);
});

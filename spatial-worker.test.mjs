import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
const base=new URL('.',import.meta.url);
test('worker executes both modes on original image and maps local crop coordinates',async()=>{
 const calls=[],messages=[];
 class Canvas {constructor(w,h){this.width=w;this.height=h;}getContext(){return {drawImage:(...args)=>calls.push(['draw',...args]),getImageData:()=>({data:new Uint8ClampedArray([30,30,30,255,90,90,90,255])}),putImageData:()=>calls.push(['put'])};}}
 const mock={OffscreenCanvas:Canvas,performance:{now:()=>0},console};
 mock.self=mock;
 mock.postMessage=m=>messages.push(m);
 mock.Vision={FilesetResolver:{forVisionTasks:async()=>({})},PoseLandmarker:{createFromOptions:async()=>({detectForVideo:(input,t)=>{
  calls.push(['pose',input.width,input.height,t]);return {landmarks:[Array.from({length:33},(_,i)=>({x:i===15?.25:i===16?.75:i===13?.35:i===14?.65:.5,y:.5,visibility:1,presence:1}))]};
 }})},HandLandmarker:{createFromOptions:async()=>({detect:input=>{
  calls.push(['hand',input.width,input.height]);return {landmarks:(input.width===input.height?[.5]:[.25,.75]).map(x=>Array.from({length:21},()=>({x,y:.5,z:0})))};
 }})}};
 const context=vm.createContext(mock);mock.importScripts=(...urls)=>{for(const url of urls)if(url.startsWith('./'))vm.runInContext(fs.readFileSync(new URL(url.split('?')[0],base),'utf8'),context);};
 vm.runInContext(fs.readFileSync(new URL('spatial-worker.js',base),'utf8'),context);
 await mock.onmessage({data:{id:1,type:'init',settings:{model:'lite',delegate:'GPU',roiScale:2.1}}});assert.equal(messages[0].ok,true);
 let closed=false;const bitmap={width:1280,height:720,close(){closed=true;}};
 await mock.onmessage({data:{id:2,type:'frame',index:0,t:1000,bitmap}});
 const result=messages[1];assert.equal(result.ok,true);assert.equal(closed,true);
 assert.equal(result.poseW,640);assert.equal(result.poseH,360);assert.equal(result.timing.roiCalls,2);
 assert.equal(result.fullAssigned.left.wrist.x,320);assert.equal(result.fullAssigned.right.wrist.x,960);
 assert.ok(Math.abs(result.roiAssigned.left.wrist.x-320)<=1);assert.ok(Math.abs(result.roiAssigned.right.wrist.x-960)<=1);
 assert.ok(calls.some(c=>c[0]==='hand'&&c[1]===1280&&c[2]===720));
 assert.ok(calls.some(c=>c[0]==='draw'&&c[1]===bitmap&&c.length===10));
 await mock.onmessage({data:{id:3,type:'init',settings:{model:'lite',delegate:'GPU',roiScale:2.1,preprocess:'gamma'}}});
 await mock.onmessage({data:{id:4,type:'frame',index:0,t:1000,bitmap}});
 const enhanced=messages[3];assert.equal(enhanced.ok,true);assert.ok(enhanced.lighting.after.mean>enhanced.lighting.before.mean);assert.equal(enhanced.lighting.gamma,.65);assert.ok(calls.some(c=>c[0]==='put'));
});

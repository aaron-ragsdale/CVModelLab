import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import fs from 'node:fs';
const base=new URL('.',import.meta.url);
test('native, downsample, dynamic crop and hybrid input geometry',async()=>{
 const messages=[],inputs=[];let calls=0;
 class Canvas{constructor(w,h){this.width=w;this.height=h;}getContext(){return {drawImage(){}};}}
 const mock={OffscreenCanvas:Canvas,performance:{now:()=>0}};mock.self=mock;mock.postMessage=m=>messages.push(m);
 mock.Vision={FilesetResolver:{forVisionTasks:async()=>({})},PoseLandmarker:{createFromOptions:async(_,opts)=>{assert.equal(opts.runningMode,'IMAGE');return {detect:input=>{inputs.push([input.width,input.height]);return {landmarks:[Array.from({length:33},(_,i)=>({x:i===15?.4:i===16?.6:.5,y:i===23||i===24?.65:.35,visibility:1,presence:1}))]};}}}},HandLandmarker:{createFromOptions:async()=>({detect:()=>{calls++;return {landmarks:[]};}})}};
 const ctx=vm.createContext(mock);mock.importScripts=(...urls)=>{for(const u of urls)if(u.startsWith('./'))vm.runInContext(fs.readFileSync(new URL(u.split('?')[0],base),'utf8'),ctx);};vm.runInContext(fs.readFileSync(new URL('capture-roi-worker.js',base),'utf8'),ctx);
 const send=async data=>{await mock.onmessage({data});const r=messages.at(-1);assert.equal(r.ok,true,r.error);return r;};
 let id=0;const init=policy=>send({id:++id,type:'init',settings:{policy,model:'lite',delegate:'GPU',roiScale:2.1}});const frame=t=>send({id:++id,type:'frame',bitmap:{width:1920,height:1080,close(){}},t});
 await init('native');let a=await frame(1000);assert.deepEqual(inputs.at(-1),[1920,1080]);assert.equal(a.timing.roiCalls,0);
 await init('downsample');a=await frame(1000);assert.deepEqual(inputs.at(-1),[640,360]);assert.equal(a.wrists.left.x,768);
 await init('bodyROI');a=await frame(1000);assert.equal(a.globalFrame,true);a=await frame(1067);assert.equal(a.globalFrame,false);assert.ok(a.poseW*a.poseH<1920*1080);assert.ok(Math.abs(a.wrists.left.x-(a.bodyRect.x+.4*a.bodyRect.w))<1e-6);a=await frame(1500);assert.equal(a.globalFrame,true);
 await init('hybrid');a=await frame(1000);assert.deepEqual(inputs.at(-1),[640,360]);assert.equal(calls,2);assert.equal(a.fused.left.source,'pose');
});

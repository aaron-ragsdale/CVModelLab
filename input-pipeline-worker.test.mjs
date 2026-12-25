import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import fs from 'node:fs';
const base=new URL('.',import.meta.url);
test('all input pipeline paths and ACK-only probe',async()=>{
 const messages=[],inputs=[];let loads=0,closed=0;
 class Canvas{constructor(w,h){this.width=w;this.height=h;}getContext(){return {drawImage(){}};}transferToImageBitmap(){return {width:this.width,height:this.height,close(){closed++;}};}}
 const mock={OffscreenCanvas:Canvas,performance:{now:()=>0}};mock.self=mock;mock.postMessage=m=>messages.push(m);
 mock.Vision={FilesetResolver:{forVisionTasks:async()=>({})},PoseLandmarker:{createFromOptions:async(_,opts)=>{loads++;assert.equal(opts.runningMode,'IMAGE');return {detect:input=>{inputs.push([input.width,input.height,input instanceof Canvas]);return {landmarks:[Array.from({length:33},()=>({x:.5,y:.5,visibility:1,presence:1}))]};}}}}};
 const ctx=vm.createContext(mock);mock.importScripts=(...urls)=>{for(const u of urls)if(u.startsWith('./'))vm.runInContext(fs.readFileSync(new URL(u.split('?')[0],base),'utf8'),ctx);};vm.runInContext(fs.readFileSync(new URL('input-pipeline-worker.js',base),'utf8'),ctx);
 let id=0;const send=async data=>{await mock.onmessage({id:++id,data:{id,...data}});const r=messages.at(-1);assert.equal(r.ok,true,r.error);return r;};
 const bmp=(w,h)=>({width:w,height:h,close(){closed++;}});
 const ack=await send({type:'ack',bitmap:bmp(1920,1080)});assert.equal(ack.width,1920);assert.equal(loads,0);
 for(const [policy,w,h,canvas] of [['nativeBitmap',1920,1080,false],['nativeCanvas',1920,1080,true],['lowCanvas',640,360,true],['lowBitmap',640,360,false],['mainLow',640,360,false]]){
  await send({type:'init',settings:{policy,model:'lite',delegate:'GPU'}});
  const r=await send({type:'frame',bitmap:policy==='mainLow'?bmp(640,360):bmp(1920,1080),sourceW:1920,sourceH:1080});
  assert.deepEqual(inputs.at(-1),[w,h,canvas]);assert.equal(r.wrists.left.x,960);assert.equal(r.wrists.left.y,540);assert.equal(r.transferW,policy==='mainLow'?640:1920);
 }
 assert.equal(closed,7);
});

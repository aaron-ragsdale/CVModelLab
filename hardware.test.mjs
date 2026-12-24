import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectGL,inspectGPU} from './hardware-probe.mjs';
import {repeatTimeline,latestDue} from './execution-metrics.mjs';
test('missing or masked graphics APIs are not reported as accelerators',async()=>{
 assert.deepEqual(inspectGL({getContext:()=>null},'webgl2'),{available:false});
 assert.deepEqual(await inspectGPU({}),{api:false,adapter:false});
 assert.deepEqual(await inspectGPU({gpu:{requestAdapter:async()=>null}}),{api:true,adapter:false});
});
test('renderer probe releases temporary context and marks software hint',()=>{
 let released=false;const gl={VENDOR:1,RENDERER:2,VERSION:3,MAX_TEXTURE_SIZE:4,getParameter:k=>k===6?'SwiftShader':k,
 getExtension:n=>n==='WEBGL_debug_renderer_info'?{UNMASKED_VENDOR_WEBGL:5,UNMASKED_RENDERER_WEBGL:6}:n==='WEBGL_lose_context'?{loseContext:()=>released=true}:null};
 const r=inspectGL({getContext:()=>gl},'webgl2');assert.equal(r.available,true);assert.equal(r.softwareHint,true);assert.equal(released,true);
});
test('sustained replay references same images and timestamps are monotonic',()=>{
 const image={};const frames=[{offset:0,image},{offset:33,image},{offset:66,image}],out=repeatTimeline(frames,100,3);
 assert.deepEqual(out.map(f=>f.offset),[0,33,66,100,133,166,200,233,266]);assert.equal(out[8].image,image);assert.equal(latestDue(out,165,0),4);
 assert.throws(()=>repeatTimeline(frames,60,3));
});

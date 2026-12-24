import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Schedule,CONFIGS,patchFlow,summarizeSchedule} from './scheduling.mjs';
const cfg=id=>CONFIGS.find(c=>c.id===id);
const p=(x,y=40)=>({x,y});
test('15 Hz invokes 15 times over 30 frames',()=>{const s=new Schedule(cfg('hold15'));let n=0;for(let i=0;i<30;i++){let t=i*1000/30,call=s.shouldDetect(t);n+=call;s.step(t,call,[p(40),p(80)],null,null,200,200);}assert.equal(n,15);});
test('10 Hz invokes ten times',()=>{const s=new Schedule(cfg('hybrid10'));let n=0;for(let i=0;i<30;i++){let t=i*1000/30,call=s.shouldDetect(t);n+=call;s.step(t,call,[p(40),p(80)],null,null,200,200);}assert.equal(n,10);});
test('a missing detection clears prediction and stale prediction expires',()=>{let s=new Schedule(cfg('predict15'));s.step(0,true,[p(40),p(80)],null,null,200,200);assert.equal(s.step(33,false,null,null,null,200,200)[0].source,'prediction');assert.equal(s.step(66,true,[null,p(80)],null,null,200,200)[0],null);s.step(100,true,[p(40),p(80)],null,null,200,200);assert.equal(s.step(251,false,null,null,null,200,200)[0],null);});
test('adaptive schedules sooner if either wrist is missing',()=>{let s=new Schedule(cfg('adaptive'));s.step(0,true,[p(40),null],null,null,200,200);assert.equal(s.shouldDetect(33.3),true);});
test('adaptive uses lower idle rate when both wrists observed',()=>{let s=new Schedule(cfg('adaptive'));s.step(0,true,[p(40),p(80)],null,null,200,200);assert.equal(s.shouldDetect(33),false);assert.equal(s.shouldDetect(134),true);});
test('patch flow recovers integer translation; rejects blank patch',()=>{let w=80,h=80,a={w,h,data:new Uint8Array(w*h)},b={w,h,data:new Uint8Array(w*h)};
let z=7;for(let i=0;i<a.data.length;i++){z=(Math.imul(z,1664525)+1013904223)>>>0;a.data[i]=z>>>24;}
for(let y=0;y<h-3;y++)for(let x=0;x<w-5;x++)b.data[(y+3)*w+x+5]=a.data[y*w+x];
let q=patchFlow(a,b,p(40));assert.equal(q.x,45);assert.equal(q.y,43);assert.equal(patchFlow({w,h,data:new Uint8Array(w*h)},b,p(40)),null);});
test('summary retains missing pairs and computes error',()=>{const r=[{t:0,media:0,called:true,points:[p(40),null],workMs:6},{t:33,media:33,called:false,points:[p(43),p(80)],workMs:2}];const b=[{points:[p(40),p(80)]},{points:[p(40),p(80)]}];let s=summarizeSchedule(r,b);assert.equal(s.coverage,75);assert.equal(s.paired,3);assert.equal(s.rms,Math.sqrt(3));assert.equal(s.calls,1);});

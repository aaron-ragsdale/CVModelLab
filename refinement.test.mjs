import test from 'node:test';
import assert from 'node:assert/strict';
import './refinement-core.js';
const {createScheduler,fuse,summarize}=globalThis.RefinementCore;
const p=(x,y)=>({x,y}),pose={left:p(400,300),right:p(800,300)},rois={left:{},right:{}},quality={left:{visibility:.99,presence:.99},right:{visibility:.99,presence:.99}};
function count(policy){
 const s=createScheduler(policy,1280,720);let calls=0;
 for(let i=0;i<150;i++){const t=i*1000/15,v=s.step(t,pose,rois,quality);calls+=Number(v.left.call)+Number(v.right.call);s.feedback(t,pose,{},v);}
 return calls;
}
test('pose-only never schedules hand calls; continuous calls each available hand',()=>{assert.equal(count('poseOnly'),0);assert.equal(count('continuous'),300);});
test('fixed deadlines reach approximate requested rate on 15 Hz input',()=>{assert.equal(count('fixed5'),100);assert.equal(count('fixed10'),200);});
test('adaptive refresh saves calls on stable high-confidence poses',()=>{assert.ok(count('adaptive')<count('fixed5'));assert.ok(count('adaptive')>0);});
test('adaptive responds to weak confidence while limiting repeated requests',()=>{
 const s=createScheduler('adaptive',1280,720);assert.equal(s.step(0,pose,rois,quality).left.call,true);
 const low={left:{visibility:.6},right:quality.right};assert.equal(s.step(66,pose,rois,low).left.call,false);
 const v=s.step(133,pose,rois,low);assert.equal(v.left.call,true);assert.equal(v.left.reason,'low pose confidence');assert.equal(v.right.call,false);
});
test('reentry triggers fresh refinement when rate budget permits; missing ROI never calls',()=>{
 const s=createScheduler('adaptive',1280,720);s.step(0,pose,rois,quality);const v=s.step(200,{left:null,right:pose.right},{left:null,right:{}},quality);assert.equal(v.left.call,false);
 assert.equal(s.step(300,pose,rois,quality).left.reason,'acquisition/reentry');
});
test('model disagreement causes a follow-up without reusing old hand output',()=>{
 const s=createScheduler('adaptive',1280,720),v=s.step(0,pose,rois,quality);s.feedback(0,pose,{left:{wrist:p(520,300)}},v);
 assert.equal(s.step(150,pose,rois,quality).left.reason,'recent model disagreement');
 assert.deepEqual(fuse(pose.left,{wrist:p(520,300)},false),{point:pose.left,source:'pose'});assert.deepEqual(fuse(null,null,false),{point:null,source:'missing'});
});
test('matched-reference summary compares identical visible wrist annotations',()=>{
 const a={settings:{policy:'poseOnly'},frames:[{t:0,fused:{left:{point:p(5,0),source:'pose'},right:{point:null}},timing:{roiCalls:0,poseMs:10,roiMs:0,totalMs:10}}]};
 const b={settings:{policy:'adaptive'},frames:[{t:0,fused:{left:{point:p(2,0),source:'hand'},right:{point:null}},timing:{roiCalls:1,poseMs:10,roiMs:5,totalMs:15}}]};
 const r=summarize([a,b],[{index:0,side:'left',x:0,y:0},{index:0,side:'right',x:0,y:0}]);assert.equal(r[0].shared,1);assert.equal(r[0].sharedRMSE,5);assert.equal(r[1].sharedRMSE,2);assert.equal(r[1].successful,1);
});

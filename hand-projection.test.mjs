import test from 'node:test';
import assert from 'node:assert/strict';
import {createAnchorStream,mapAnchorHands,ANCHORS} from './hand-projection.mjs';
import {createWristStream} from './wrist-live.mjs';
import {evaluate} from './temporal.mjs';
const p=(x,y=180)=>({x:x/640,y:y/360,visibility:1,presence:1});
function sample(t,wrist=200,elbow=100,finger=245){
 const landmarks=Array(33).fill(null);landmarks[11]=p(60);landmarks[13]=elbow===null?null:p(elbow);landmarks[15]=wrist===null?null:p(wrist);landmarks[17]=finger===null?null:p(finger);return {t,landmarks};
}
test('stream is exactly equivalent to frozen wrist batch benchmark',()=>{
 const seq=[0,33,66,99,132].map(t=>sample(t)); seq.push(sample(165,620),sample(198,620),sample(231,620),sample(264,620),sample(297,null),sample(330,null),sample(363,null),sample(500,180));
 const stream=createWristStream(640,360),reference=evaluate(seq,640,360);
 for(let i=0;i<seq.length;i++){const v=stream.step(seq[i]);for(const k of Object.keys(v))for(const side of ['left','right'])assert.deepEqual(v[k][side],reference.outputs[k][side][i]);}
});
test('projection extends along forearm independent of fingers; mirror once',()=>{
 const s=createAnchorStream(640,360),a=s.step(sample(0)),b=s.step(sample(33,200,100,260));
 assert.equal(a.anchors.projected.left.point.x,235);assert.deepEqual(a.anchors.projected.left.point,b.anchors.projected.left.point);
 assert.notDeepEqual(a.anchors.fingers.left.point,b.anchors.fingers.left.point);
 assert.equal(mapAnchorHands(b,'projected',640,360,960,540)[0].x,607.5);
 assert.equal(ANCHORS.length,8);
});
test('collapse is withheld, smoothed point resets, and persistent view changes can reseed',()=>{
 const s=createAnchorStream(640,360);for(let i=0;i<5;i++)s.step(sample(i*33));
 for(let i=5;i<8;i++){
  const r=s.step(sample(i*33,120));assert.equal(r.anchors.projectedGuarded.left.reason,'forearm collapse');assert.equal(r.anchors.projectedEuro.left.point,null);
 }
 assert.ok(s.step(sample(264,120)).anchors.projectedGuarded.left.point);
});
test('missing elbow, missing wrist, degenerate and out of bounds do not invent projected points',()=>{
 const s=createAnchorStream(640,360);
 for(const [i,w,e] of [[0,200,null],[1,null,100],[2,100,100],[3,630,500]]){
  const r=s.step(sample(i*33,w,e));assert.equal(r.anchors.projectedEuro.left.point,null);
 }
});
test('prediction visible only and long gap resets',()=>{
 const s=createAnchorStream(640,360);s.step(sample(0));const v=s.step(sample(33,null));
 assert.equal(v.anchors.wristHybrid.left.source,'predicted');
 assert.equal(mapAnchorHands(v,'wristHybrid',640,360,960,540).length,0);
 assert.equal(mapAnchorHands(v,'wristHybrid',640,360,960,540,{allowPrediction:true}).length,1);
 assert.equal(s.step(sample(200,null)).anchors.wristHybrid.left.point,null);
 assert.equal(s.step(sample(300,210)).anchors.projectedEuro.left.point.x,248.5);
});

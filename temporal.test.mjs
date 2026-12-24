import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluate,summarize,observation,DEFAULTS} from './temporal.mjs';
function sample(t,x,opts={}){
 const p=Array(33).fill(null);
 if(x!==null)p[15]={x:x/640,y:.5,visibility:1,presence:1};
 p[13]={x:100/640,y:.5,visibility:1};p[11]={x:60/640,y:.5,visibility:1};
 if(opts.right)p[16]={x:.8,y:.5,visibility:1};
 return {t,landmarks:p};
}
test('raw exactly preserves input wrist, filters are causal, missing not fabricated by control',()=>{
 const seq=[sample(0,120),sample(33,122),sample(66,121),sample(99,null)];
 const r=evaluate(seq,640,360);
 assert.equal(r.outputs.raw.left[1].point.x,122);
 assert.equal(r.outputs.euro.left[3].source,'invalid');
 assert.equal(r.outputs.kalman.left[3].source,'invalid');
 assert.equal(r.outputs.hybrid.left[3].source,'predicted');
 const longer=evaluate([...seq,sample(132,130)],640,360);
 for(const p of Object.keys(r.outputs))assert.deepEqual(longer.outputs[p].left.slice(0,seq.length),r.outputs[p].left);
});
test('hybrid prediction is bounded to 100ms and resets after a long gap',()=>{
 const seq=[sample(0,120),sample(33,121),sample(66,null),sample(100,null),sample(134,null),sample(170,null),sample(300,140)];
 const r=evaluate(seq,640,360);
 assert.equal(r.outputs.hybrid.left[2].source,'predicted');
 assert.equal(r.outputs.hybrid.left[4].source,'invalid');
 assert.equal(r.outputs.hybrid.left[5].source,'invalid');
 assert.equal(r.outputs.hybrid.left[6].point.x,140);
});
test('gross inconsistent forearm measurement is rejected; eventually reacquires',()=>{
 const seq=[0,33,66,99,132].map(t=>sample(t,120));seq.push(sample(165,620),sample(198,620),sample(231,620),sample(264,620));
 const r=evaluate(seq,640,360);
 assert.equal(r.outputs.hybrid.left[5].reason,'anatomy+innovation');
 assert.notEqual(r.outputs.hybrid.left[5].point.x,620);
 assert.equal(r.outputs.hybrid.left[7].source,'invalid');
 assert.equal(r.outputs.hybrid.left[8].point.x,620);
});
test('coverage, paired reference error and prediction counts are distinct',()=>{
 const seq=[sample(0,120),sample(33,120),sample(66,null)];
 const r=evaluate(seq,640,360);
 const raw=summarize(seq,r.outputs.raw,r.outputs.raw,[{index:0,side:'left',x:123,y:180},{index:2,side:'left',x:123,y:180}],true);
 assert.equal(raw.coverage,2/6);assert.equal(raw.referenceCount,2);assert.equal(raw.referencePairs,1);assert.equal(raw.referenceRms,3);
 const h=summarize(seq,r.outputs.hybrid,r.outputs.raw,[],true);assert.equal(h.predicted,1);assert.equal(h.rawPairs,2);
});
test('reject bad timestamps and confidence',()=>{
 assert.throws(()=>evaluate([sample(33,120),sample(33,121)],640,360));
 assert.equal(observation([{x:.3,y:.2,visibility:.1}],0,640,360,DEFAULTS),null);
});

test('filter input defaults satisfy HTML min, max, and step constraints',async()=>{
 const {readFile}=await import('node:fs/promises');
 const html=await readFile(new URL('./temporal.html',import.meta.url),'utf8');
 for(const name of ['cutoff','beta','measurementNoise','accelerationNoise']){
  const tag=html.match(new RegExp('<input id="'+name+'"[^>]*>'))?.[0];
  assert.ok(tag,name+' field exists');
  const attr=k=>Number(tag.match(new RegExp(k+'="([^"]+)"'))?.[1]);
  const min=attr('min'),max=attr('max'),step=attr('step')||1,value=attr('value');
  assert.equal(value,DEFAULTS[name],name+' default matches algorithm');
  assert.ok(value>=min&&value<=max,name+' range');
  assert.ok(Math.abs((value-min)/step-Math.round((value-min)/step))<1e-8,name+' step');
 }
});

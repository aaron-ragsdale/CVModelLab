import test from 'node:test';
import assert from 'node:assert/strict';
import './lighting-core.js';
const {transform,histogram}=globalThis.LightingCore;
const pixels=(values)=>new Uint8ClampedArray(values.flatMap(x=>[x,x,x,255]));
test('raw control preserves byte values and diagnostics',()=>{
 const a=pixels([0,40,80,120,255]),before=[...a],r=transform(a,'raw');
 assert.deepEqual([...a],before);assert.deepEqual(r.before,r.after);
});
test('gamma brightens midtones without changing dimensions or alpha',()=>{
 const a=pixels([0,40,80,120,255]),r=transform(a,'gamma');
 assert.ok(a[4]>40&&a[8]>80);assert.equal(a[0],0);assert.equal(a[16],255);assert.equal(a[7],255);assert.ok(r.after.mean>r.before.mean);assert.equal(r.gamma,.65);
});
test('global contrast expands narrow dynamic range and caps gain',()=>{
 const a=pixels([50,60,70,80,90,100]),r=transform(a,'contrast');
 assert.ok(r.contrastApplied);assert.ok(r.after.p98-r.after.p02>r.before.p98-r.before.p02);assert.ok(r.after.p98-r.after.p02<=2*(r.before.p98-r.before.p02)+1);
});
test('near-flat images skip contrast to avoid amplifying noise',()=>{
 const a=pixels([60,61,62,63]),b=[...a],r=transform(a,'contrast');
 assert.equal(r.contrastApplied,false);assert.deepEqual([...a],b);
});
test('combined mode starts from gamma output and preserves alpha',()=>{
 const a=pixels([10,50,100,150,220]),r=transform(a,'gammaContrast');
 assert.equal(r.gamma,.65);assert.ok(r.contrastApplied);for(let i=3;i<a.length;i+=4)assert.equal(a[i],255);
});
test('histogram distinguishes dark and bright clipping fractions',()=>{
 const a=pixels([0,15,125,240,255]),r=histogram(a);assert.equal(r.darkFraction,.4);assert.equal(r.brightFraction,.4);
});

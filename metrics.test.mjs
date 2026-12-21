import {test} from 'node:test';
import assert from 'node:assert/strict';
import {intervals,summarize,histogram,pixelsPerCm} from './metrics.mjs';

test('observations use elapsed time, including a long pause',()=>{
  assert.deepEqual(summarize(intervals([100,140,180,300])),{fps:15,p95:120});
  assert.deepEqual(summarize([]),{fps:null,p95:null});
});
test('nearest rank p95 excludes one outlier in twenty',()=>{
  assert.equal(summarize([200,...Array(19).fill(25)]).p95,25);
});
test('luma includes extreme bins and ignores alpha',()=>{
  const h=histogram([0,0,0,255,255,255,255,255,128,128,128,0,64,64,64,255]);
  assert.equal(h.edges,50);
  assert.ok(Math.abs(h.mean-111.75)<.01);
  assert.equal(h.bins[63],1);
});
test('scale uses distance in native pixels and rejects invalid lengths',()=>{
  const a={x:50,y:50}, b={x:80,y:90};
  assert.equal(pixelsPerCm(a,b,10),5);
  assert.equal(pixelsPerCm(b,a,10),5);
  assert.equal(pixelsPerCm(a,a,10),null);
  assert.equal(pixelsPerCm(a,b,0),null);
});

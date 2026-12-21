import test from 'node:test';
import assert from 'node:assert/strict';
import {marker,stats,median} from './tracking.mjs';
const p=(x,visibility=.8)=>({x,y:100,inside:true,visibility});

test('finger mean uses only visible fingers on the chosen side and never substitutes a wrist',()=>{
  const points=[p(10),p(20),p(30),p(40),p(50),p(60,.1),p(70,.1)];
  assert.equal(marker(points,0,'finger',.55).x,40);
  assert.equal(marker(points,1,'finger',.55).count,1);
  assert.equal(marker(points,0,'finger',.9),null);
  assert.equal(marker([p(100)],0,'finger',.55),null);
});
test('visibility, presence and bounds prevent false inclusion',()=>{
  for(const point of [p(1,.4),{...p(1),presence:.1},{...p(1),inside:false}])
    assert.equal(marker([point],0,'wrist',.55),null);
});
test('hold spread excludes gaps and reach, loss streak crosses the boundary',()=>{
  const data=[1,3,1,3,null,null,null,80].map((x,i)=>({t:500+i*300,points:x?[p(x)]:[]}));
  assert.deepEqual(stats(data,0,'wrist',.55),{counts:[5,3],missing:[1,2],longest:3,spread:1});
  assert.equal(stats(data,1,'wrist',.55).spread,null);
  assert.equal(median([1,4,3,20]),3.5);
});

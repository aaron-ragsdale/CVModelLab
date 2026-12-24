export function countShape(shape) {
  if (!Array.isArray(shape) || !shape.length || shape.some(n=>!Number.isSafeInteger(n)||n<1)) throw Error('Expected fixed positive input dimensions');
  const n=shape.reduce((a,b)=>a*b,1);
  if(n>8_000_000) throw Error('Input exceeds lab limit (8 million elements)');
  return n;
}
export function inputFor(shape, fixture) {
  const n=countShape(shape);
  if(fixture){
    if(fixture.schema!=='cvstudio-litert-fixture-v1'||JSON.stringify(fixture.shape)!==JSON.stringify(shape)||!Array.isArray(fixture.values)||fixture.values.length!==n||fixture.values.some(x=>typeof x!=='number'||!Number.isFinite(x))) throw Error('Fixture input does not match model shape or schema');
    return Float32Array.from(fixture.values);
  }
  return Float32Array.from({length:n},(_,i)=>((i%101)-50)/50);
}
export function stats(ms){
  if(!ms.length||ms.some(x=>!Number.isFinite(x)||x<0)) throw Error('Invalid timing samples');
  const sorted=[...ms].sort((a,b)=>a-b), mid=Math.floor(sorted.length/2), total=ms.reduce((a,b)=>a+b,0);
  return {median:sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2,p95:sorted[Math.ceil(.95*sorted.length)-1],callsPerSecond:total>0?ms.length*1000/total:null};
}
export function maxDiff(a,b){
  if(!b)return null;
  if(!Array.isArray(b)||a.length!==b.length||a.some((v,i)=>!b[i]||v.length!==b[i].length))throw Error('Output lengths differ');
  let max=0;
  for(let i=0;i<a.length;i++)for(let j=0;j<a[i].length;j++){
    const x=a[i][j],y=b[i][j];
    if(!Number.isFinite(x)||!Number.isFinite(y)) throw Error('Non-finite output');
    max=Math.max(max,Math.abs(x-y));
  }
  return max;
}

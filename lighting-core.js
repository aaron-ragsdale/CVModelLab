// Deterministic luminance processing, no external dependencies. RGB byte input.
(function(root){
 const MODES=['raw','gamma','contrast','gammaContrast'];
 const clamp=x=>Math.max(0,Math.min(255,Math.round(x)));
 const luma=(r,g,b)=>Math.round(.2126*r+.7152*g+.0722*b);
 function histogram(data){
  const bins=new Uint32Array(256);let total=0,sum=0;
  for(let i=0;i<data.length;i+=4){const y=luma(data[i],data[i+1],data[i+2]);bins[y]++;total++;sum+=y;}
  const quant=p=>{let n=0;for(let j=0;j<256;j++){n+=bins[j];if(n>=Math.max(1,total*p))return j;}return 255;};
  return {mean:total?sum/total:null,p02:quant(.02),p98:quant(.98),darkFraction:total?bins.slice(0,16).reduce((a,b)=>a+b,0)/total:null,brightFraction:total?bins.slice(240).reduce((a,b)=>a+b,0)/total:null};
 }
 function gamma(data,g=.65){
  const lut=Uint8ClampedArray.from({length:256},(_,i)=>255*Math.pow(i/255,g));
  for(let i=0;i<data.length;i+=4){data[i]=lut[data[i]];data[i+1]=lut[data[i+1]];data[i+2]=lut[data[i+2]];}
 }
 function contrast(data,stats){
  const lo=stats.p02,hi=stats.p98;
  // Avoid extreme noise amplification on almost uniform images.
  if(hi-lo<24)return false;
  const gain=Math.min(2,255/(hi-lo)),center=(hi+lo)/2;
  for(let i=0;i<data.length;i+=4){
   const old=luma(data[i],data[i+1],data[i+2]),delta=clamp((old-center)*gain+127.5)-old;
   data[i]=clamp(data[i]+delta);data[i+1]=clamp(data[i+1]+delta);data[i+2]=clamp(data[i+2]+delta);
  }
  return true;
 }
 function transform(data,mode){
  if(!MODES.includes(mode))throw Error('Unknown lighting mode '+mode);
  const before=histogram(data);let contrastApplied=false;
  if(mode==='gamma'||mode==='gammaContrast')gamma(data);
  if(mode==='contrast'||mode==='gammaContrast')contrastApplied=contrast(data,mode==='contrast'?before:histogram(data));
  return {before,after:mode==='raw'?before:histogram(data),contrastApplied,gamma:(mode==='gamma'||mode==='gammaContrast') ? .65 : 1};
 }
 root.LightingCore={MODES,luma,histogram,gamma,contrast,transform};
})(globalThis);

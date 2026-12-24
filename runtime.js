import {inputFor,stats,maxDiff} from './runtime-metrics.mjs';
const VERSION='2.6.0', CDN='https://cdn.jsdelivr.net/npm/@litertjs/core@'+VERSION;
const $=id=>document.getElementById(id);
let runtime, report, running=false;
const fmt=x=>x==null?'—':Number(x).toPrecision(4);
function row(r){
 const tr=document.createElement('tr');
 for(const value of [r.backend,fmt(r.compileMs),fmt(r.median),fmt(r.p95),fmt(r.callsPerSecond),fmt(r.referenceDiff),fmt(r.wasmDiff),r.status]){
  const td=document.createElement('td');td.textContent=value;tr.append(td);
 } $('rows').append(tr);
}
async function runOnce(model,Tensor,input,shape){
 let tensor, outputs=[];
 try{
  tensor=new Tensor(input,shape);
  outputs=await model.run(tensor);
  const values=[];
  for(const out of outputs) values.push(Array.from(await out.data()));
  if(values.some(v=>v.some(x=>!Number.isFinite(x))))throw Error('Non-finite model output');
  return values;
 }finally{for(const out of outputs)out.delete();tensor?.delete();}
}
async function benchmark(){
 if(running)return; const file=$('model').files[0];if(!file){$('status').textContent='Select a .tflite file.';return;}
 const warmup=Number($('warmup').value),runs=Number($('runs').value);
 if(!Number.isInteger(warmup)||warmup<1||warmup>100||!Number.isInteger(runs)||runs<1||runs>500){$('status').textContent='Use 1–100 warm-up and 1–500 measured calls.';return;}
 running=true;$('run').disabled=true;$('save').disabled=true;$('rows').replaceChildren();$('contract').textContent='';
 report=null;
 try{
  const choice=$('backend').value,fixtureFile=$('fixture').files[0];
  const fixture=fixtureFile?JSON.parse(await fixtureFile.text()):null;
  const bytes=new Uint8Array(await file.arrayBuffer());
  const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  report={schema:'cvmodellab-runtime-v1',timestamp:new Date().toISOString(),version:VERSION,model:file.name,sha256:sha,bytes:bytes.length,fixture:fixtureFile?.name??null,fixtureSha256:fixtureFile?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await fixtureFile.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join(''):null,inputs:fixture?'fixture':'deterministic v1',warmup,runs,userAgent:navigator.userAgent,hardwareConcurrency:navigator.hardwareConcurrency,deviceMemoryGB:navigator.deviceMemory??null,webgpuAvailable:!!navigator.gpu,webnnAvailable:!!navigator.ml,results:[]};
  $('status').textContent='Loading LiteRT.js…';
  if(!runtime){const lib=await import(CDN+'/+esm');await lib.loadLiteRt(CDN+'/wasm/');runtime=lib;}
  const {loadAndCompile,Tensor}=runtime;
  let baseline=null;
  for(const backend of choice==='both'?['wasm','webgpu']:[choice]){
   const result={backend,status:'pending'};let model;
   try{
    if(backend==='webgpu'&&!navigator.gpu)throw Error('WebGPU API unavailable');
    if(backend==='webnn'&&!navigator.ml)throw Error('WebNN API unavailable');
    $('status').textContent='Compiling '+backend+'…';const start=performance.now();
    model=await loadAndCompile(bytes,{accelerator:backend});result.compileMs=performance.now()-start;
    const inputs=model.getInputDetails(),outputs=model.getOutputDetails();
    result.inputDetails=inputs;result.outputDetails=outputs;
    if(inputs.length!==1||!['float32','Float32'].includes(inputs[0].dtype)||outputs.some(x=>!['float32','Float32'].includes(x.dtype)))throw Error('Lab v1 requires one float32 input and float32 outputs');
    const shape=Array.from(inputs[0].shape),input=inputFor(shape,fixture);
    $('contract').textContent=JSON.stringify({inputs,outputs},null,2);
    for(let i=0;i<warmup;i++)await runOnce(model,Tensor,input,shape);
    const samples=[];let last;
    for(let i=0;i<runs;i++){
     const t=performance.now();last=await runOnce(model,Tensor,input,shape);samples.push(performance.now()-t);
     if(i%10===0){$('status').textContent=backend+': '+(i+1)+' / '+runs;await new Promise(r=>setTimeout(r,0));}
    }
    const reference=fixture?.outputs;
    if(reference&&outputs.some((d,i)=>JSON.stringify(Array.from(d.shape))!==JSON.stringify(fixture.outputShapes?.[i])))throw Error('Fixture output shape mismatch');
    Object.assign(result,stats(samples),{samplesMs:samples,referenceDiff:maxDiff(last,reference),wasmDiff:maxDiff(last,baseline),status:'Completed (requested backend; delegation not verified)'});
    if(backend==='wasm')baseline=last;
   }catch(e){result.status='Failed: '+e.message;}
   finally{try{model?.delete();}catch(e){result.status+='; cleanup: '+e.message;}}
   report.results.push(result);row(result);
  }
  $('status').textContent='Finished. Export before leaving; failed backends are retained.';
 }catch(e){$('status').textContent='Error: '+e.message;if(report)report.error=e.message;}
 finally{running=false;$('run').disabled=false;$('save').disabled=!report;}
}
$('run').onclick=benchmark;
$('save').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='litert-benchmark-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};

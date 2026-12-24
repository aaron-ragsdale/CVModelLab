import {collectContext} from './hardware-probe.mjs';
try{const context=await collectContext(()=>new OffscreenCanvas(1,1));self.postMessage({available:true,...context});}
catch(e){self.postMessage({available:false,reason:e.message});}

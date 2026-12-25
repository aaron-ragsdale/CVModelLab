(function(root){
 function nextRect(local,points,w,h,cropped){
  const usable=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&(p.visibility??0)>=.55&&(p.presence??1)>=.5;
  // Require torso and both wrists so a tight crop cannot silently discard either hand.
  if(![11,12,15,16,23,24].every(i=>usable(local[i])))return null;
  const valid=local.filter(usable);
  if(cropped&&valid.some(p=>p.x<.08||p.x>.92||p.y<.08||p.y>.92))return null;
  const xs=points.filter(usable).map(p=>p.x*w),ys=points.filter(usable).map(p=>p.y*h);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  const pad=Math.max(Math.max(maxX-minX,maxY-minY)*.25,Math.min(w,h)*.10);
  const x=Math.max(0,Math.floor(minX-pad)),y=Math.max(0,Math.floor(minY-pad)),right=Math.min(w,Math.ceil(maxX+pad)),bottom=Math.min(h,Math.ceil(maxY+pad));
  if(right<=x||bottom<=y||(right-x)*(bottom-y)>.85*w*h)return null;
  return {x,y,w:right-x,h:bottom-y};
 }
 root.CaptureROICore={nextRect};
})(globalThis);

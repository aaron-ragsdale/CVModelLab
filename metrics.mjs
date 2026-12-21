// All times are browser observation times in milliseconds.
export function intervals(times) {
  return times.slice(1).map((t,i) => t-times[i]);
}

export function summarize(gaps) {
  if (!gaps.length) return {fps:null,p95:null};
  const ordered = [...gaps].sort((a,b)=>a-b);
  const elapsed = gaps.reduce((a,b)=>a+b,0);
  return {
    fps: elapsed>0 ? gaps.length*1000/elapsed : null,
    p95: ordered[Math.ceil(.95*ordered.length)-1]
  };
}

export function histogram(rgba) {
  const bins = Array(64).fill(0);
  let sum = 0;
  for (let i=0; i<rgba.length; i+=4) {
    const y = .2126*rgba[i] + .7152*rgba[i+1] + .0722*rgba[i+2];
    sum += y;
    bins[Math.floor(y/4)]++;
  }
  const count = rgba.length/4;
  return {bins, mean:sum/count, edges:100*(bins[0]+bins[63])/count};
}

export function pixelsPerCm(a,b,cm) {
  const distance = Math.hypot(b.x-a.x,b.y-a.y);
  return distance>0 && cm>0 && Number.isFinite(cm) ? distance/cm : null;
}

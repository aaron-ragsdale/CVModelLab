// The compact landmark array holds pose indices 15 through 22 in source pixels.
export function marker(points,side,kind,threshold) {
  const offsets=kind==='wrist' ? [0] : [2,4,6];
  const keep=offsets.map(i=>points[i+side]).filter(p=>p && p.visibility>=threshold &&
    (p.presence??1)>=.5 && p.inside);
  if (!keep.length) return null;
  const mean=axis=>keep.reduce((s,p)=>s+p[axis],0)/keep.length;
  return {x:mean('x'),y:mean('y'),count:keep.length};
}

export function stats(samples,side,kind,threshold) {
  const hold=[], counts=[0,0], missing=[0,0];
  let streak=0,longest=0;
  for (const row of samples) {
    const phase=Number(row.t>=2000);
    counts[phase]++;
    const point=marker(row.points,side,kind,threshold);
    if (!point) {
      missing[phase]++;
      longest=Math.max(longest,++streak);
    } else {
      streak=0;
      if (!phase) hold.push(point);
    }
  }
  const mean=axis=>hold.reduce((s,p)=>s+p[axis],0)/hold.length;
  const x=mean('x'),y=mean('y');
  const spread=hold.length<3 ? null :
    Math.sqrt(hold.reduce((s,p)=>s+(p.x-x)**2+(p.y-y)**2,0)/hold.length);
  return {spread,counts,missing,longest};
}

export function median(values) {
  if (!values.length) return null;
  const sorted=[...values].sort((a,b)=>a-b);
  const i=Math.floor(sorted.length/2);
  return (sorted[i]+sorted[sorted.length-1-i])/2;
}

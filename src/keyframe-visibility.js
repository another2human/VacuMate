// Display density is independent of stored data. Zooming reveals the omitted keys.
export function visibleKeyframes(points, viewport, width, selected = -1, spacing = 8) {
  const end=viewport.start+viewport.span;
  let first=0,last=points.length;
  while(first<last){const mid=(first+last)>>>1;if(points[mid].at<viewport.start)first=mid+1;else last=mid;}
  const begin=first;last=points.length;
  while(first<last){const mid=(first+last)>>>1;if(points[mid].at<=end)first=mid+1;else last=mid;}
  const finish=first,indices=new Set(),pixels=Math.max(1,width||800);let bucket=-1;
  for(let i=begin;i<finish;i++){const next=Math.floor((points[i].at-viewport.start)/viewport.span*pixels/spacing);if(next!==bucket){indices.add(i);bucket=next;}}
  if(finish>begin){indices.add(begin);indices.add(finish-1);}
  if(selected>=begin&&selected<finish)indices.add(selected);
  return {indices:[...indices].sort((a,b)=>a-b),omitted:finish-begin-indices.size};
}

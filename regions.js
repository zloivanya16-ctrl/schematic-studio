import {tick} from './geometry.js'

// Keep the topmost occupied cell per coarse voxel, so roofs and foliage remain visible from above.
export async function overview(source,progress) {
  const [w,h,d]=source.size
  const step=Math.max(2,Math.ceil(Math.cbrt(source.voxels.length/850000)))
  const size=source.size.map(n=>Math.ceil(n/step))
  const voxels=new Uint16Array(size[0]*size[1]*size[2])
  let count=0
  const columns=Array.from({length:w},(_,x)=>Math.floor(x/step))
  for(let y=0;y<h;y++) {
    const layer=Math.floor(y/step)*size[0]*size[2]
    for(let z=0;z<d;z++) {
      const input=(y*d+z)*w,output=layer+Math.floor(z/step)*size[0]
      for(let x=0;x<w;x++) {
        const id=source.voxels[input+x]
        if(id) {count++;voxels[output+columns[x]]=id}
      }
    }
    if(y%12===0) {progress(Math.round(y*100/h));await tick()}
  }
  return {size,voxels,palette:source.palette,step,count}
}

export function detail(source,centerX,centerZ,span=96) {
  const [w,h,d]=source.size
  const width=Math.min(span,w),depth=Math.min(span,d)
  const x=Math.min(w-width,Math.max(0,Math.floor(centerX-width/2)))
  const z=Math.min(d-depth,Math.max(0,Math.floor(centerZ-depth/2)))
  const voxels=new Uint16Array(width*h*depth)
  for(let y=0;y<h;y++) for(let dz=0;dz<depth;dz++) {
    const src=((y*d+z+dz)*w)+x
    voxels.set(source.voxels.subarray(src,src+width),(y*depth+dz)*width)
  }
  return {size:[width,h,depth],voxels,palette:source.palette,origin:[x,0,z]}
}


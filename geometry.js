import * as T from 'three'
import { BlockDefinition, BlockModel, BlockState, Identifier, SpecialRenderers } from 'deepslate'

export const tick=()=>new Promise(done=>setTimeout(done,0))


// Java Edition kept the properties of these blocks when it renamed their IDs.
const renamedBlocks = new Map([
  ['minecraft:grass', 'minecraft:short_grass'],
  ['minecraft:chain', 'minecraft:iron_chain']
])

const spriteNames = {
  'entity/banner/banner_base': 'entity/banner_base',
  ...Object.fromEntries(['exposed','weathered','oxidized'].map(age=>[
    'entity/copper_golem/copper_golem_'+age, 'entity/copper_golem/'+age+'_copper_golem'
  ]))
}

class SnapshotModel extends BlockModel {
  getElementMesh(element,atlas,cull,tint) {
    const rotation=element.rotation
    if(!rotation || rotation.axis) return super.getElementMesh(element,atlas,cull,tint)
    const {rotation:unused,...unrotated}=element
    const mesh=super.getElementMesh(unrotated,atlas,cull,tint)
    const [x,y,z]=rotation.origin
    const radians=T.MathUtils.degToRad
    const angles=new T.Euler(radians(rotation.x??0),radians(rotation.y??0),radians(rotation.z??0),'ZYX')
    const transform=new T.Matrix4().makeTranslation(x,y,z)
      .multiply(new T.Matrix4().makeRotationFromEuler(angles))
      .multiply(new T.Matrix4().makeTranslation(-x,-y,-z))
    return mesh.transform(transform.elements)
  }
}

export function modelLibrary([definitions,rawModels,rects,width,height,registry={}]) {
  const models=new Map()
  const provider={getBlockModel(id) {
    const key=id.path.replace(/^block\//,'')
    if(!models.has(key)) {
      if(!rawModels[key]) return null
      const raw=rawModels[key]
      const model=key.startsWith('snapshot/')
        ?new SnapshotModel(raw.parent?Identifier.parse(raw.parent):undefined,raw.textures,raw.elements,raw.display)
        :BlockModel.fromJson(raw)
      models.set(key,model)
      model.flatten(provider)
    }
    return models.get(key)
  }}
  const atlas={getTextureUV(id) {
    // Deepslate places the banner's base sheet alongside the pattern masks.
    const path=spriteNames[id.path]??id.path
    const [x,y,w,h]=rects[path]??rects.missing
    return [x/width,y/height,(x+w)/width,(y+h)/height]
  }}
  const cube=BlockModel.fromJson({parent:'minecraft:block/cube_all',textures:{all:'minecraft:missing'}})
  cube.flatten(provider)
  function template(text) {
    const stored=BlockState.parse(text)
    const renamed=renamedBlocks.get(stored.getName().toString())
    const id=renamed??stored.getName().toString()
    const defaults=id.startsWith('minecraft:')?registry[id.slice(10)]?.[1]:null
    const props={...defaults,...stored.getProperties()}
    const state=new BlockState(id,props)
    const name=state.getName()
    const raw=name.namespace==='minecraft' && definitions[name.path]
    let mesh=SpecialRenderers.getBlockMesh(state,undefined,atlas,{})
    if(name.namespace==='minecraft' && /_wall_(head|skull)$/.test(name.path)) {
      const [rotation,x,z]=({north:['8',0,.25],south:['0',0,-.25],west:['12',.25,0],east:['4',-.25,0]})[props.facing]??['0',0,0]
      const head=new BlockState(id.replace('_wall_','_'),{rotation})
      mesh=SpecialRenderers.getBlockMesh(head,undefined,atlas,{})
      mesh.transform(new T.Matrix4().makeTranslation(x,.25,z).elements)
    } else if(state.is('shulker_box')) {
      const undyed={getTextureUV:()=>atlas.getTextureUV({path:'entity/shulker/shulker'})}
      mesh=SpecialRenderers.getBlockMesh(new BlockState('minecraft:purple_shulker_box',props),undefined,undyed,{})
    } else if(state.is('end_portal') || state.is('end_gateway')) {
      const gateway=state.is('end_gateway')
      const sides=gateway?['up','down','north','south','east','west']:['up','down']
      const faces=Object.fromEntries(sides.map(side=>[side,{texture:'#sky'}]))
      const portal=BlockModel.fromJson({textures:{sky:'minecraft:environment/end_sky'},
        elements:[{from:[0,0,0],to:[16,gateway?16:12,16],faces}]})
      mesh=portal.getMesh(atlas,{}).transform(new T.Matrix4().makeScale(1/16,1/16,1/16).elements)
    }
    if(raw) {
      const definition=BlockDefinition.fromJson(raw)
      mesh.merge(definition.getMesh(name,props,atlas,provider,{}))
    }
    let fallback=false
    if(!mesh.quads.length && !raw) {
      fallback=true
      mesh=cube.getMesh(atlas,{})
    }
    const transparent=/^(water|ice|frosted_ice|slime_block|honey_block|.*glass.*)$/.test(name.path)
    const cutout=/(leaves|grate|spawner|roots|azalea|cobweb|bars)/.test(name.path)
    const fullSides=new Set()
    const faces=mesh.quads.map(quad=>{
      const n=quad.normal().components()
      const axis=n.findIndex(v=>Math.abs(v)>.9999)
      const light=.73+.27*Math.max(0,n[1])-.15*Math.max(0,-n[1])+.1*Math.abs(n[2])
      const verts=quad.vertices().map(v=>{
        const p=v.pos.components().map(c=>fallback?c/16:c)
        return [...p,...v.texture,...v.color.map(c=>Math.round(Math.min(1,c*light)*255))]
      })
      let side=-1
      if(axis>=0) {
        const end=n[axis]>0?1:0
        if(verts.every(v=>Math.abs(v[axis]-end)<.0001)) {
          side=axis*2+end
          const corners=new Set(verts.map(v=>[0,1,2].filter(i=>i!==axis).map(i=>Math.round(v[i])).join(',')))
          if(corners.size===4 && verts.every(v=>v.slice(0,3).every(c=>Math.abs(c-Math.round(c))<.0001 && c>-.001 && c<1.001))) fullSides.add(side)
        }
      }
      return {side,verts}
    })
    return {faces,solid:!transparent&&!cutout&&fullSides.size===6,transparent,fallback}
  }
  return {template,rects,width,height}
}

function append(batch,face,x,y,z,solidAt) {
  const start=batch.pos.length/3
  const axis=face.side>>1, direction=(face.side%2)*2-1
  for(const [px,py,pz,u,v,r,g,b] of face.verts) {
    let shade=1
    if(face.side>=0) {
      const dx=axis===0?direction:0,dy=axis===1?direction:0,dz=axis===2?direction:0
      const sx=px>.5?1:-1,sy=py>.5?1:-1,sz=pz>.5?1:-1
      const ax=axis!==0?sx:0,ay=axis===0?sy:0
      const by=axis===2?sy:0,bz=axis!==2?sz:0
      const nx=x+dx,ny=y+dy,nz=z+dz
      const a=solidAt(nx+ax,ny+ay,nz), b=solidAt(nx,ny+by,nz+bz)
      shade-=.12*(a&&b?3:a+b+solidAt(nx+ax,ny+ay+by,nz+bz))
    }
    batch.pos.push(px+x,py+y,pz+z)
    batch.uv.push(u,v)
    batch.color.push(r*shade,g*shade,b*shade)
  }
  batch.indices.push(start,start+1,start+2,start,start+2,start+3)
}
function makeMesh(batch,material) {
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(batch.pos,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(batch.uv,2))
  geometry.setAttribute('color',new T.Uint8BufferAttribute(batch.color,3,true))
  geometry.setIndex(batch.indices)
  geometry.computeBoundingSphere()
  return new T.Mesh(geometry,material)
}
export function dispose(group) {
  const geometries=new Set()
  group.traverse(object=>{if(object.geometry) geometries.add(object.geometry); if(object.isInstancedMesh) object.dispose()})
  for(const geometry of geometries) geometry.dispose()
  group.clear()
}

export async function buildGeometry({size:[w,h,d],voxels,palette},library,materials,progress) {
  const group=new T.Group()
  const templates=palette.map((state,i)=>i?library.template(state):{solid:false})
  const plane=w*d, neighbors=new Uint16Array(6)
  const solidAt=(x,y,z)=>x>=0&&x<w&&y>=0&&y<h&&z>=0&&z<d?+templates[voxels[y*plane+z*w+x]].solid:0
  if(voxels.length>1_000_000) return buildInstances(w,h,d,voxels,palette,templates,materials,progress)
  let count=0,faceCount=0,processed=0,last=performance.now()
  const total=Math.ceil(w/32)*Math.ceil(d/32)*Math.ceil(h/32)
  try {
    for(let cz=0;cz<d;cz+=32) for(let cx=0;cx<w;cx+=32) for(let cy=0;cy<h;cy+=32) {
      const batches=materials.map(()=>({pos:[],uv:[],color:[],indices:[]}))
      const endX=Math.min(cx+32,w),endY=Math.min(cy+32,h),endZ=Math.min(cz+32,d)
      for(let y=cy;y<endY;y++) for(let z=cz;z<endZ;z++) {
        let i=y*plane+z*w+cx
        for(let x=cx;x<endX;x++,i++) {
          const id=voxels[i]
          if(!id) continue
          count++
          const model=templates[id]
          neighbors[0]=x?voxels[i-1]:0
          neighbors[1]=x+1<w?voxels[i+1]:0
          neighbors[2]=y?voxels[i-plane]:0
          neighbors[3]=y+1<h?voxels[i+plane]:0
          neighbors[4]=z?voxels[i-w]:0
          neighbors[5]=z+1<d?voxels[i+w]:0
          for(const face of model.faces) {
            const side=face.side
            if(side>=0 && (templates[neighbors[side]].solid || (model.transparent && neighbors[side]===id))) continue
            faceCount++
            append(batches[+model.transparent],face,x,y,z,solidAt)
          }
        }
      }
      batches.forEach((batch,i)=>{if(batch.indices.length) group.add(makeMesh(batch,materials[i]))})
      processed++
      if(performance.now()-last>42) {
        progress(Math.round(100*processed/total))
        await tick()
        last=performance.now()
      }
    }
    return {group,count,faceCount,unknown:palette.filter((_,i)=>templates[i].fallback)}
  } catch(e) {
    dispose(group)
    throw e
  }
}



// Each instance is one original block. Reuse its visible face geometry across chunks.
async function buildInstances(w,h,d,voxels,palette,templates,materials,progress) {
  const group=new T.Group(), cache=new Map(), matrix=new T.Matrix4()
  const plane=w*d, stride=[-1,1,-plane,plane,-w,w], chunk=64
  const total=Math.ceil(w/chunk)*Math.ceil(h/chunk)*Math.ceil(d/chunk)
  let count=0, processed=0, last=performance.now()
  for(let z0=0;z0<d;z0+=chunk) for(let y0=0;y0<h;y0+=chunk) for(let x0=0;x0<w;x0+=chunk) {
    const placements=new Map()
    for(let y=y0;y<Math.min(y0+chunk,h);y++) for(let z=z0;z<Math.min(z0+chunk,d);z++) {
      for(let x=x0;x<Math.min(x0+chunk,w);x++) {
        const i=y*plane+z*w+x,id=voxels[i]
        if(!id) continue
        count++
        const model=templates[id]
        let mask=0
        for(let side=0;side<6;side++) {
          if((side===0&&!x)||(side===1&&x===w-1)||(side===2&&!y)||(side===3&&y===h-1)||(side===4&&!z)||(side===5&&z===d-1)) continue
          const neighbor=voxels[i+stride[side]]
          if(templates[neighbor].solid || (model.transparent && neighbor===id)) mask|=1<<side
        }
        const key=id*64+mask
        if(!cache.has(key)) {
          const batch={pos:[],uv:[],color:[],indices:[]}
          for(const face of model.faces) if(face.side<0 || !(mask&(1<<face.side))) append(batch,face,0,0,0,()=>0)
          cache.set(key,batch.indices.length?makeMesh(batch,materials[+model.transparent]).geometry:null)
        }
        if(!cache.get(key)) continue
        if(!placements.has(key)) placements.set(key,[])
        placements.get(key).push(i)
      }
    }
    for(const [key,positions] of placements) {
      const mesh=new T.InstancedMesh(cache.get(key),materials[+templates[Math.floor(key/64)].transparent],positions.length)
      positions.forEach((i,j)=>mesh.setMatrixAt(j,matrix.makeTranslation(i%w,Math.floor(i/plane),Math.floor(i/w)%d)))
      group.add(mesh)
    }
    processed++
    if(performance.now()-last>40) {progress(Math.round(100*processed/total));await tick();last=performance.now()}
  }
  return {group,count,unknown:palette.filter((_,i)=>templates[i].fallback)}
}

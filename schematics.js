const MAX_VOLUME = 145_000_000
const MAX_BYTES = 350_000_000
const decoder = new TextDecoder()
const bad = () => { throw new Error('Повреждённые или неполные данные схемы.') }

async function inflate(bytes) {
  if (bytes[0] !== 31 || bytes[1] !== 139) return bytes
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const parts = []
  let size = 0
  for (;;) {
    const {value, done} = await reader.read()
    if (done) break
    size += value.length
    if (size > MAX_BYTES) {
      await reader.cancel()
      throw new Error('Распакованный файл превышает 350 МБ.')
    }
    parts.push(value)
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer())
}

function nbt(bytes) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  let cursor = 0
  function take(n) {
    const pos = cursor
    if (n < 0 || (cursor += n) > view.byteLength) bad()
    return pos
  }
  const byte = () => view.getUint8(take(1))
  const int = () => view.getInt32(take(4))
  const string = () => {
    const size = view.getUint16(take(2)), pos = take(size)
    return decoder.decode(bytes.subarray(pos,pos+size))
  }
  function read(type,depth,keep=true) {
    if(depth>100) bad()
    switch(type) {
      case 1: return view.getInt8(take(1))
      case 2: return view.getInt16(take(2))
      case 3: return int()
      case 4: case 6: take(8); return
      case 5: take(4); return
      case 8: return string()
      case 7: case 11: case 12: {
        const length=int() * ({7:1,11:4,12:8}[type]), pos=take(length)
        return keep ? bytes.subarray(pos,pos+length) : undefined
      }
      case 9: {
        const tag=byte(), n=int()
        if(n<0 || n>bytes.length-cursor) bad()
        const result=[]
        for(let i=0;i<n;i++) {
          const value=read(tag,depth+1,keep)
          if(keep) result.push(value)
        }
        return result
      }
      case 10: {
        const obj=Object.create(null)
        for(let tag; (tag=byte());) {
          const key=string()
          const needed=keep && !['Entities','TileEntities','BlockEntities','PendingBlockTicks','PendingFluidTicks','Biomes','Metadata'].includes(key)
          const value=read(tag,depth+1,needed)
          if(needed) obj[key]=value
        }
        return obj
      }
      default: bad()
    }
  }
  if(byte()!==10) bad()
  string()
  return read(10,0)
}

function volume(size) {
  if(!size.every(v=>Number.isSafeInteger(v)&&v>0)) bad()
  const n=size[0]*size[1]*size[2]
  if(n>MAX_VOLUME) throw new Error('Объём схемы превышает 145 млн ячеек.')
  return n
}

function paletteTable() {
  const palette=['minecraft:air'], ids=new Map([[palette[0],0]])
  function id(state) {
    if(typeof state!=='string'||!state.length) bad()
    if (/^minecraft:(air|cave_air|void_air|structure_void|light)(\[|$)/.test(state)) return 0
    if(!ids.has(state)) {
      if(palette.length>=65536) throw new Error('В схеме больше 65 535 состояний блоков.')
      ids.set(state,palette.length)
      palette.push(state)
    }
    return ids.get(state)
  }
  return {palette,id}
}

function sponge(root) {
  if(![1,2,3].includes(root.Version)) throw new Error('Поддерживаются схемы Sponge версий 1, 2 и 3.')
  const size=[root.Width,root.Height,root.Length].map(x=>Number.isInteger(x)?x & 65535:0)
  const count=volume(size)
  const source=root.Blocks??root, data=source.Data??source.BlockData
  if(!source.Palette || !(data instanceof Uint8Array)) bad()
  const {palette,id}=paletteTable(), map=new Map()
  for(const [state,index] of Object.entries(source.Palette)) map.set(index,id(state))
  const voxels=palette.length<=256?new Uint8Array(count):new Uint16Array(count)
  let p=0
  for(let i=0;i<count;i++) {
    let value=0, shift=0, b
    do {
      if(p>=data.length || shift>28) bad()
      b=data[p++];value+=(b&127)*2**shift;shift+=7
    } while(b&128)
    const mapped=map.get(value)
    if(mapped===undefined) bad()
    voxels[i]=mapped
  }
  if(p!==data.length) bad()
  return {size,voxels,palette}
}

function litematic(root) {
  const {palette,id}=paletteTable()
  const regions=Object.values(root.Regions).map(r=>{
    const dims=['x','y','z'].map(k=>r.Size[k])
    const size=dims.map(Math.abs), count=volume(size)
    const origin=dims.map((v,i)=>r.Position[['x','y','z'][i]]+Math.min(0,v+1))
    if(!origin.every(Number.isSafeInteger) || !Array.isArray(r.BlockStatePalette)||!r.BlockStatePalette.length) bad()
    const map=r.BlockStatePalette.map(s=>{
      const props=Object.entries(s.Properties??{}).sort().map(([k,v])=>k+'='+v).join(',')
      return id(s.Name+(props?'['+props+']':''))
    })
    const bits=Math.max(2,Math.ceil(Math.log2(map.length)))
    if(!(r.BlockStates instanceof Uint8Array)||r.BlockStates.length!==Math.ceil(count*bits/64)*8) bad()
    const words=new DataView(r.BlockStates.buffer,r.BlockStates.byteOffset,r.BlockStates.length)
    return {size,origin,map,bits,words}
  })
  if(!regions.length) bad()
  const min=[0,1,2].map(i=>Math.min(...regions.map(r=>r.origin[i])))
  const size=min.map((m,i)=>Math.max(...regions.map(r=>r.origin[i]+r.size[i]))-m)
  const count=volume(size)
  const voxels=palette.length<=256?new Uint8Array(count):new Uint16Array(count)
  for(const {size:[w,h,d],origin,map,bits,words} of regions) {
    const [ox,oy,oz]=origin.map((v,i)=>v-min[i])
    const mask=2**bits-1
    let bit=0
    for(let y=0;y<h;y++) for(let z=0;z<d;z++) {
      let dest=ox+size[0]*(oz+z+size[2]*(oy+y))
      for(let x=0;x<w;x++,dest++,bit+=bits) {
        const word=Math.floor(bit/32), offset=bit%32
        let value=words.getUint32((word^1)*4)>>>offset
        if(offset+bits>32) value |= words.getUint32(((word+1)^1)*4)<<(32-offset)
        const mapped=map[value&mask]
        if(mapped===undefined) bad()
        if(mapped) voxels[dest]=mapped
      }
    }
  }
  return {size,voxels,palette}
}

export async function decode(bytes) {
  const root=nbt(await inflate(bytes))
  return root.Regions?litematic(root):sponge(root.Schematic??root)
}


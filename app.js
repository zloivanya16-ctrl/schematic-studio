import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {gunzipSync,unzipSync} from 'fflate'
import {decode} from './schematics.js'
import {overview,detail} from './regions.js'
import {modelLibrary,buildGeometry,dispose,tick,DetailLimit} from './geometry.js'

const $=id=>document.getElementById(id)
const original=document.documentElement.outerHTML
const from64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
function to64(bytes) {
  let s=''
  for(let i=0;i<bytes.length;i+=24576) s+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)))
  return s
}
function notice(s,error=false) {
  $('notice').hidden=!s
  $('notice').textContent=s
  $('notice').classList.toggle('error',error)
}
let active=null, busy=false, flight=false, textureName='', textureURL=''
let renderer,camera,orbit,scene,grid,materials,library,defaultURL
let keys=new Set(), lastFrame=0, gridSize=1, dirty=true
let picking=false
const changed=()=>{dirty=true}
const coarse=matchMedia('(pointer:coarse)').matches
const demo=JSON.parse($('project').textContent)
const eye=new T.Euler(0,0,0,'YXZ')
function setMode(fly) {
  if(!camera) return
  if(flight&&!fly) {
    const dir=camera.getWorldDirection(new T.Vector3())
    orbit.target.copy(camera.position).addScaledVector(dir,Math.max(2,gridSize*.15))
  }
  flight=fly
  keys.clear()
  orbit.enabled=!fly
  if(!fly) orbit.update()
  $('orbit').setAttribute('aria-pressed',String(!fly))
  $('fly').setAttribute('aria-pressed',String(fly))
  $('pad').hidden=!fly||!coarse
  $('hint').textContent=fly ? (coarse?'Проведи пальцем — осмотр · Стрелки — движение':'WASD — полёт · Тяни мышью — осмотр · Q / E — вниз / вверх · Shift — быстрее')
    : (coarse?'Палец — вращать · Два пальца — масштаб и сдвиг':'Мышь — вращать · Колесо — приблизить · Правая кнопка — сдвинуть')
  changed()
}
function frame() {
  if(!active) return
  setMode(false)
  const bounds=new T.Box3().setFromObject(active.group)
  if(bounds.isEmpty()) bounds.set(new T.Vector3(),new T.Vector3(...active.size))
  const [w,h,d]=bounds.getSize(new T.Vector3()).toArray()
  const radius=Math.hypot(w,h,d)/2
  const fovy=T.MathUtils.degToRad(camera.fov)
  const fov=Math.min(fovy,2*Math.atan(Math.tan(fovy/2)*camera.aspect))
  const distance=radius/Math.sin(fov/2)
  bounds.getCenter(orbit.target)
  camera.position.copy(orbit.target).addScaledVector(new T.Vector3(1,.83,1.15).normalize(),distance*.94)
  camera.near=.045
  camera.far=Math.max(3000,distance*12)
  camera.updateProjectionMatrix()
  orbit.maxDistance=distance*5
  orbit.update()
  changed()
}
function resize() {
  const {width,height}=$('canvas').getBoundingClientRect()
  renderer.setSize(width,height,false)
  camera.aspect=width/Math.max(1,height)
  camera.updateProjectionMatrix()
  changed()
}
function animate(now) {
  requestAnimationFrame(animate)
  const dt=Math.min((now-lastFrame)/1000,.06)
  lastFrame=now
  if(flight && keys.size) {
    const forward=camera.getWorldDirection(new T.Vector3())
    const side=new T.Vector3().crossVectors(forward,camera.up).normalize()
    const delta=new T.Vector3().addScaledVector(forward,+keys.has('KeyW')-+keys.has('KeyS'))
      .addScaledVector(side,+keys.has('KeyD')-+keys.has('KeyA'))
    delta.y+=+keys.has('KeyE')-+keys.has('KeyQ')
    const speed=Math.max(4,Math.min(30,gridSize/10))*(keys.has('ShiftLeft')||keys.has('ShiftRight')?3:1)
    camera.position.addScaledVector(delta.normalize(),dt*speed)
    changed()
  }
  if(dirty) {
    renderer.render(scene,camera)
    dirty=false
  }
}

function configureControls() {
  const canvas=$('canvas')
  let drag=null
  canvas.addEventListener('pointerdown',e=>{
    if(!picking||busy) return
    e.stopImmediatePropagation()
    const rect=canvas.getBoundingClientRect()
    const mouse=new T.Vector2(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height)
    const ray=new T.Raycaster()
    ray.setFromCamera(mouse,camera)
    const hit=ray.intersectObject(active.group)[0]
    if(hit) work(()=>showArea(hit.point.x,hit.point.z))
  },true)
  canvas.addEventListener('pointerdown',e=>{
    $('menu').hidden=true
    $('settings').setAttribute('aria-expanded','false')
    if(flight && !drag) {
      drag={id:e.pointerId,x:e.clientX,y:e.clientY}
      canvas.setPointerCapture(e.pointerId)
    }
  })
  canvas.addEventListener('pointermove',e=>{
    if(!flight || !drag || drag.id!==e.pointerId) return
    eye.setFromQuaternion(camera.quaternion,'YXZ')
    eye.y-=(e.clientX-drag.x)*.004
    eye.x=T.MathUtils.clamp(eye.x-(e.clientY-drag.y)*.004,-1.55,1.55)
    camera.quaternion.setFromEuler(eye)
    drag.x=e.clientX;drag.y=e.clientY
    changed()
  })
  canvas.addEventListener('lostpointercapture',()=>{drag=null})
  const movement=['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','ShiftLeft','ShiftRight']
  window.addEventListener('keydown',e=>{
    if(!flight || !movement.includes(e.code) || e.ctrlKey||e.metaKey||e.altKey||$('info').open) return
    keys.add(e.code);e.preventDefault()
  })
  window.addEventListener('keyup',e=>keys.delete(e.code))
  window.addEventListener('blur',()=>keys.clear())
  for(const button of $('pad').querySelectorAll('button')) {
    button.onpointerdown=e=>{button.setPointerCapture(e.pointerId);keys.add(button.dataset.key)}
    button.onlostpointercapture=()=>keys.delete(button.dataset.key)
  }
  $('fly').onclick=()=>setMode(true)
  $('orbit').onclick=()=>setMode(false)
  $('home').onclick=frame
  $('section').onclick=()=>{
    if(busy) return
    if(active.region) {showOverview();return}
    picking=!picking
    if(picking) setMode(false)
    $('section').textContent=picking?'Отмена':'Выбрать участок'
    notice(picking?'Нажми на постройку, чтобы открыть участок 96 × 96 блоков.':'')
  }
}
function useTexture(image) {
  const map=new T.Texture(image)
  map.magFilter=T.NearestFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy())
  map.flipY=false
  map.colorSpace=T.SRGBColorSpace
  map.needsUpdate=true
  const old=materials[0].map
  for(const material of materials) {material.map=map;material.needsUpdate=true}
  old?.dispose()
  changed()
}
async function imageFrom(url) {
  const img=new Image()
  img.src=url
  await img.decode()
  return img
}
function busyState(value) {
  busy=value
  for(const id of ['open','choosepack','resetpack']) $(id).disabled=value
  $('save').disabled=value||!active
}
async function work(job) {
  if(busy) return
  busyState(true)
  try {await job()} catch(e) {
    console.warn(e)
    notice('Не удалось открыть. '+(e.message||'Проверь файл.'),true)
  } finally {busyState(false)}
}

async function showArea(x,z,span=96) {
  picking=false
  const piece=detail(active.source,x,z,span)
  notice('Открываем участок…')
  let result
  try {
    result=await buildGeometry(piece,library,materials,n=>notice('Открываем участок · '+n+' %'))
  } catch(error) {
    if(error instanceof DetailLimit && span>12) return showArea(x,z,span/2)
    throw error
  }
  scene.remove(active.group)
  active.group=result.group
  active.group.position.fromArray(piece.origin)
  scene.add(active.group)
  active.region=[x,z]
  $('section').textContent='Вся схема'
  $('stats').textContent='Участок '+piece.size[0]+' × '+piece.size[2]+'  ·  '+result.count.toLocaleString('ru-RU')+' блоков'
  frame()
  notice('')
}
function showOverview() {
  scene.remove(active.group)
  dispose(active.group)
  active.group=active.overviewGroup
  scene.add(active.group)
  active.region=null
  $('stats').textContent=active.description
  $('section').textContent='Выбрать участок'
  frame()
}
async function load(bytes,name,view,region) {
  notice('Читаем схему…')
  await tick()
  const decoded=await decode(bytes)
  notice('Строим 3D-сцену…')
  await tick()
  let large=decoded.voxels.length>18_000_000
  const prepareOverview=()=>overview(decoded,n=>notice('Готовим общий вид · '+n+' %'))
  const render=model=>buildGeometry(model,library,materials,n=>notice('Строим 3D-сцену · '+n+' %'))
  let model=large?await prepareOverview():decoded
  let result
  try {
    result=await render(model)
  } catch(error) {
    if(large || !(error instanceof DetailLimit)) throw error
    large=true
    model=await prepareOverview()
    result=await render(model)
  }
  if(large) result.group.scale.setScalar(model.step)
  if(active?.region) dispose(active.overviewGroup)
  if(active) {scene.remove(active.group);dispose(active.group)}
  active={...result,size:decoded.size,bytes,name,source:large?decoded:null,overviewGroup:large?result.group:null}
  picking=false
  $('section').hidden=!large
  $('section').textContent='Выбрать участок'
  scene.add(result.group)
  $('welcome').hidden=true
  document.body.classList.remove('empty')
  if(grid) {scene.remove(grid);grid.geometry.dispose();grid.material.dispose()}
  gridSize=Math.max(...decoded.size)
  const span=Math.max(32,gridSize*2)
  grid=new T.GridHelper(span,64,0x7d9692,0x748985)
  grid.material.transparent=true;grid.material.opacity=.26
  grid.position.set(decoded.size[0]/2,-.12,decoded.size[2]/2)
  scene.add(grid)
  $('name').textContent=name.replace(/\.(litematic|schem)$/i,'')
  $('format').textContent=name.split('.').pop().toUpperCase()
  $('stats').textContent=decoded.size.join(' × ')+'  ·  '+(model.count??result.count).toLocaleString('ru-RU')+' блоков'
  if(large) $('stats').textContent+='  ·  общий вид 1:'+model.step
  if(result.unknown.length) $('stats').textContent+='  ·  упрощено типов: '+result.unknown.length
  $('stats').title=result.unknown.join('\n')
  active.description=$('stats').textContent
  frame()
  if(large && Array.isArray(region) && region.length===2 && region.every(Number.isFinite)) await showArea(...region)
  if(view && [view.pos,view.target,view.rot].every(a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite))) {
    camera.position.fromArray(view.pos)
    orbit.target.fromArray(view.target)
    orbit.update()
    if(view.fly) {setMode(true);camera.rotation.set(...view.rot,'YXZ')}
    changed()
  }
  notice('')
}
async function openFile(file) {
  if(!file) return
  await work(async()=>{
    if(!/\.(litematic|schem)$/i.test(file.name)) throw new Error('Выбери файл .litematic или .schem.')
    if(file.size>160_000_000) throw new Error('Файл превышает 160 МБ.')
    notice('Читаем файл…')
    await load(new Uint8Array(await file.arrayBuffer()),file.name)
  })
}
async function importTextures(file) {
  if(!file) return
  await work(async()=>{
    notice('Читаем текстуры…')
    await tick()
    const prefix='assets/minecraft/textures/'
    if(file.size>256_000_000) throw new Error('Архив текстур превышает 256 МБ.')
    let expandedBytes=0
    const entries=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:entry=>{
      const include=entry.originalSize<8_000_000 && entry.name.startsWith(prefix) && entry.name.endsWith('.png') &&
        Object.hasOwn(library.rects,entry.name.slice(prefix.length,-4))
      if(include) expandedBytes+=entry.originalSize
      if(expandedBytes>160_000_000) throw new Error('Объём текстур превышает 160 МБ.')
      return include
    }})
    if(!Object.keys(entries).length) throw new Error('В архиве нет подходящих текстур Minecraft.')
    const surface=document.createElement('canvas')
    surface.width=library.width;surface.height=library.height
    const ctx=surface.getContext('2d')
    ctx.imageSmoothingEnabled=false
    ctx.drawImage(await imageFrom(defaultURL),0,0)
    let loaded=0
    for(const [path,bytes] of Object.entries(entries)) {
      const key=path.slice(prefix.length,-4), [x,y,w,h]=library.rects[key]
      const img=await createImageBitmap(new Blob([bytes],{type:'image/png'}))
      const sourceH=key.startsWith('block/')?Math.min(img.width*h/w,img.height):img.height
      ctx.clearRect(x-8,y-8,w+16,h+16)
      ctx.drawImage(img,0,0,img.width,sourceH,x,y,w,h)
      ctx.drawImage(img,0,0,img.width,1,x,y-8,w,8)
      ctx.drawImage(img,0,sourceH-1,img.width,1,x,y+h,w,8)
      ctx.drawImage(img,0,0,1,sourceH,x-8,y,8,h)
      ctx.drawImage(img,img.width-1,0,1,sourceH,x+w,y,8,h)
      for(const [dx,sx] of [[-8,0],[w,img.width-1]]) for(const [dy,sy] of [[-8,0],[h,sourceH-1]])
        ctx.drawImage(img,sx,sy,1,1,x+dx,y+dy,8,8)
      img.close()
      if(++loaded%100===0) notice('Загружено текстур · '+loaded)
    }
    textureURL=surface.toDataURL('image/png')
    textureName=file.name
    useTexture(surface)
    $('packname').textContent=file.name
    $('resetpack').hidden=false
    $('menu').hidden=true
    notice('')
  })
}
function save() {
  if(!active || busy) return
  const template=new DOMParser().parseFromString(original,'text/html')
  const rotation=new T.Euler().setFromQuaternion(camera.quaternion,'YXZ')
  const project={name:active.name,bytes:to64(active.bytes),region:active.region,view:{pos:camera.position.toArray(),
    target:orbit.target.toArray(),rot:[rotation.x,rotation.y,rotation.z],fly:flight},textureURL,textureName}
  template.getElementById('project').textContent=JSON.stringify(project).replace(/</g,'\\u003c')
  template.title=active.name+' · Мастерская схем'
  const url=URL.createObjectURL(new Blob(['<!doctype html>\n',template.documentElement.outerHTML],{type:'text/html;charset=utf-8'}))
  const link=document.createElement('a');link.href=url;link.download=active.name.replace(/\.[^.]+$/,'')+'.html'
  document.body.append(link);link.click();link.remove()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}
async function start() {
  renderer=new T.WebGLRenderer({canvas:$('canvas'),alpha:true,antialias:true,powerPreference:'high-performance'})
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.75))
  scene=new T.Scene()
  camera=new T.PerspectiveCamera(48,1,.045,10000)
  orbit=new OrbitControls(camera,$('canvas'))
  orbit.minDistance=.2
  orbit.addEventListener('change',changed)
  configureControls()
  resize()
  new ResizeObserver(resize).observe($('stage'))
  requestAnimationFrame(animate)
  library=modelLibrary(JSON.parse(new TextDecoder().decode(gunzipSync(from64($('assets').textContent)))))
  defaultURL='data:image/png;base64,'+$('atlas').textContent
  materials=[new T.MeshBasicMaterial({vertexColors:true,alphaTest:.45}),
    new T.MeshBasicMaterial({vertexColors:true,transparent:true,alphaTest:.01,depthWrite:false,side:T.DoubleSide})]
  textureURL=demo.textureURL||'';textureName=demo.textureName||''
  useTexture(await imageFrom(textureURL||defaultURL))
  if(textureName) {$('packname').textContent=textureName;$('resetpack').hidden=false}
  $('open').onclick=()=>$('file').click()
  $('file').onchange=e=>{openFile(e.target.files[0]);e.target.value=''}
  $('save').onclick=save
  $('settings').onclick=()=>{$('menu').hidden=!$('menu').hidden;$('settings').setAttribute('aria-expanded',String(!$('menu').hidden))}
  $('choosepack').onclick=()=>$('pack').click()
  $('pack').onchange=e=>{importTextures(e.target.files[0]);e.target.value=''}
  $('resetpack').onclick=()=>work(async()=>{
    useTexture(await imageFrom(defaultURL));textureName='';textureURL='';$('packname').textContent='Pixel Perfection'
    $('resetpack').hidden=true;$('menu').hidden=true;notice('')
  })
  $('about').onclick=()=>$('info').showModal()
  $('closeinfo').onclick=()=>$('info').close()
  window.addEventListener('dragover',e=>{e.preventDefault();$('stage').classList.add('drag')})
  window.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('stage').classList.remove('drag')})
  window.addEventListener('drop',e=>{e.preventDefault();$('stage').classList.remove('drag');openFile(e.dataTransfer.files[0])})
  if(demo.bytes) {
    await work(()=>load(from64(demo.bytes),demo.name,demo.view,demo.region))
  } else {
    document.body.classList.add('empty')
    $('welcome').hidden=false
    $('pickfirst').onclick=()=>$('file').click()
    notice('')
  }
}
start().catch(e=>{console.error(e);notice('Не удалось запустить 3D. Открой файл в современном браузере с поддержкой WebGL 2. '+e.message,true)})


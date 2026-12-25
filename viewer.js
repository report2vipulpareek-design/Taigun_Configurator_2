import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {DRACOLoader} from 'three/addons/loaders/DRACOLoader.js';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import {paintMaterial,glassMaterial,lowBeamCookie,physical} from './optics.js';
import {rigUniforms,installRigMaterial,effectiveRig,rotationOf} from './lighting-rig.js';
import {floorReflection} from './floor-reflection.js';
const $=id=>document.getElementById(id);
const V=(a)=>new THREE.Vector3(...a);
const stage=$('stage'),canvas=$('viewport');
const authorPreview=new URLSearchParams(window.location?.search||'').get('studio')==='1';
if(authorPreview)document.documentElement?.classList.add('author-preview');
const state={heads:false,privacy:false,wheel:'Original',satin:false,spin:false,shadows:true,exposure:1,environment:1,shadowIntensity:.82,shadowSoftness:3,reflection:true,reflectionStrength:.36,autoSteer:true,manualSteer:0,doors:{DOOR_LEFT:0,DOOR_RIGHT:0},variants:{},materialStates:{}};
const cameraDefaults={start:'ACTIVE',front:'Y',zoomUnits:'RELATIVE',minDistance:.85,maxDistance:3.5,fov:38,useBlenderLens:true,minElevation:2,maxElevation:70,pan:false,orbitSpeed:.65,zoomSpeed:.8,savedViews:true,autoOrbit:true,autoSteer:true};
const lightDefaults={mode:"AUTO",cardIntensity:1,background:1,exposure:1,environment:1,ambientFill:.48,directStrength:1,shadows:true,shadowIntensity:.82,shadowSoftness:3,contactStrength:.82,reflection:true,reflectionStrength:.36,reflectionBlur:3.5};
const customerDefaults={environment:true,paint:true,finish:true,wheels:true,glass:true,lights:true,doors:true,variants:true,animations:true,steering:false};
let authorCamera,authorLight,customer,frontDirection,sideDirection;
let cardRT,cardTimer,cardSignature="",worldHDR,worldMode,studioRT,originalWorld,studioFloor,studioReflector,studioMode=false,originalGround=false;
const environmentObjects=new Set(),studioHidden=new Map();
let cfg,renderer,scene,camera,controls,model,pmrem,envRT,clock,mixer,activeAction,home,fitBox,target,span=4,dirty=true,flight=null;
const roleObjects=[],paints=[],glasses=[],wheels=[],emitters=[],lamps=[],lights=[],shadowLights=[],portals=[],variants=new Map(),mixQ=new THREE.Quaternion();
let floor=null,contact=null,reflector=null,paintColor=null,originalPaintColor=null,defaultCamera=null,defaultEnvironment=1,mainLight=null,lookAt=null,raf=0;
const materials=new Map(),rawNames=new Map(),buttons=[],directLights=[];
let ambientLight=null,areaProxy=null;const rigLights=new Map();let currentRig=[];
const materialRecords=new Map(),materialLinks=new WeakMap();
let appliedMaterialOverrides={},materialPick=false,pickedMaterial=null,pickDown=null,paintIsOriginal=true;
const matHex=c=>c&&c.isColor?'#'+c.getHexString().toUpperCase():'#FFFFFF';
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const materialPhysKeys=['clearcoat','coatRoughness','coatNormalStrength','ior','specularIntensity'];

function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n}
function status(s,p){$('load-message').textContent=s;if(p!=null)$('progress').style.width=p+'%'}
function fail(e){console.error(e);$('loading').classList.add('error');$('load-message').textContent='Unable to open the 3D scene. '+e.message+' — Use the local preview server, and make sure WebGL 2 is enabled.';$('status').textContent='Scene unavailable';$('loading').hidden=false}
function setup(){
 renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance',preserveDrawingBuffer:true});
 if(!renderer.capabilities.isWebGL2)throw new Error('WebGL 2 is required.');
 renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.75));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1;
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
 scene=new THREE.Scene();scene.background=new THREE.Color('#536471');
 camera=new THREE.PerspectiveCamera(38,1,.025,400);camera.position.set(6,2.3,8);
 controls=new OrbitControls(camera,canvas);controls.enableDamping=true;controls.dampingFactor=.075;controls.enablePan=authorCamera.pan;controls.rotateSpeed=authorCamera.orbitSpeed;controls.zoomSpeed=authorCamera.zoomSpeed;controls.autoRotateSpeed=.7;
 controls.addEventListener('start',()=>{flight=null;state.spin=false;controls.autoRotate=false;$('orbit').setAttribute('aria-pressed','false');clearViewSelection()});
 controls.addEventListener('change',()=>{dirty=true});
 pmrem=new THREE.PMREMGenerator(renderer);pmrem.compileEquirectangularShader();clock=new THREE.Clock();
 const resize=()=>{let w=stage.clientWidth,h=stage.clientHeight;if(w&&h){renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();dirty=true}};
 new ResizeObserver(resize).observe(stage);resize();
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();fail(new Error('Graphics context lost. Reload the page.'))});
}
async function tex(url){
 if(!url)return null;
 if(url.toLowerCase().endsWith('.hdr'))return new HDRLoader().setDataType(THREE.HalfFloatType).loadAsync(url).then(t=>{t.mapping=THREE.EquirectangularReflectionMapping;return t});
 const t=await new THREE.TextureLoader().loadAsync(url);t.mapping=THREE.EquirectangularReflectionMapping;t.colorSpace=THREE.SRGBColorSpace;return t;
}
const axisOf=(a)=>a==='X'?new THREE.Vector3(1,0,0):a==='Y'?new THREE.Vector3(0,0,-1):new THREE.Vector3(0,1,0);
function materialConvert(m){
 if(materials.has(m.uuid))return materials.get(m.uuid);
 const s=m.userData?.aw||cfg.materials.find(x=>x.name===m.name);
 let n=m;
 if(s){
  if(s.role==='PAINT'){
   n=paintMaterial(m,s);paints.push({mat:n,s,start: n.color.clone(),rough:n.roughness,coat:n.clearcoat});if(!originalPaintColor){originalPaintColor='#'+n.color.getHexString();paintColor=originalPaintColor;}
  }else if(s.role==='GLASS'||s.role==='GLASS_RED'){
   n=glassMaterial(m,s);glasses.push({mat:n,s,opacity:n.opacity});
  }else if(s.role==='TERRAIN'){
   // Distance fade based on actual mesh size, enabled after bounds are known.
   n.userData.awTerrain=true;
  }else if(s.role==='WHEEL'){
   wheels.push({mat:n,originalColor:n.color?.clone(),map:n.map,metal:n.metalness,rough:n.roughness,env:n.envMapIntensity});
  }else if(s.role==='HEADLIGHT'||s.role==='TAILLIGHT'){
   if(n.emissive){n.emissive.set(s.color);n.emissiveIntensity=0;emitters.push({mat:n,s})}
  }
 }
 for(const k of ['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap','clearcoatNormalMap']){
  if(n[k])n[k].anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
 }
 // The GLB extras retain the source name even when GLTFLoader sanitises it.
 const id=m.userData?.awMaterialKey||s?.name||m.name||('Material '+(materialRecords.size+1));
 const role=s?.role||'NONE';
 let rec=materialRecords.get(id);
 if(!rec){rec={id,name:cfg.materialCatalog?.find(c=>c.id===id)?.name||s?.name||m.name||id,role,instances:[],meshCount:0};materialRecords.set(id,rec)}
 const instance={mat:n,uses:[],base:null,record:rec,s};rec.instances.push(instance);materialLinks.set(n,instance);
 materials.set(m.uuid,n);return n;
}
function addRole(o,r){
 if(!r||r.role==='NONE')return;
 const a={o,r,base:o.quaternion.clone(),angle:0,axis:axisOf(r.axis),startVisible:o.visible};
 roleObjects.push(a);
 if(r.role==='CUTAWAY')portals.push(a);
 if(r.role==='VARIANT'){
  const key=r.group;let v=variants.get(key);if(!v){v=[];variants.set(key,v)}v.push(a);
 }
}
function isRole(o,r){
 for(let p=o;p&&p!==model;p=p.parent){if((p.userData?.aw||cfg.roles[p.userData?.name||p.name])?.role===r)return true}
 return false;
}
function initModel(gltf){
 model=gltf.scene;scene.add(model);model.updateMatrixWorld(true);
 model.traverse(o=>{
  const raw=o.userData?.name||o.name;rawNames.set(raw,o);
  const r=o.userData?.aw||cfg.roles[raw]||cfg.roles[o.name];if(r)addRole(o,r);
  if(o.isMesh){
   o.material=Array.isArray(o.material)?o.material.map(materialConvert):materialConvert(o.material);
   const mats=[].concat(o.material);
   mats.forEach((mat,index)=>{const link=materialLinks.get(mat);if(link){link.uses.push({object:o,index});link.record.meshCount++}});
   o.castShadow=mats.some(m=>!m.transparent)&&!isRole(o,'FLOOR');o.receiveShadow=true;
  }
 });
 let b=new THREE.Box3();const names=new Set(cfg.vehicleNodes||[]);
 const roots=roleObjects.filter(a=>a.r.role==='VEHICLE').map(a=>a.o);
 const configNodes=[...names].map(name=>rawNames.get(name)).filter(Boolean);
 const vehicleObjects=new Set();for(const o of [...roots,...configNodes])o.traverse(x=>vehicleObjects.add(x));
 // Hide authored architecture only when it is explicitly grouped or tagged.
 for(const name of cfg.environmentNodes||[]){const o=rawNames.get(name);if(o)o.traverse(x=>{if(x.isMesh&&!vehicleObjects.has(x))environmentObjects.add(x)})}
 for(const a of roleObjects)if(['FLOOR','CUTAWAY'].includes(a.r.role))a.o.traverse(x=>{if(x.isMesh&&!vehicleObjects.has(x))environmentObjects.add(x)});
 const explicit=roots.length||configNodes.length;
 if(explicit){
  for(const o of [...roots,...configNodes]){if(!isRole(o,'FLOOR'))b.union(new THREE.Box3().setFromObject(o,true))}
 }else{
  // No hierarchy naming convention is required. Choose ordinary solid meshes,
  // ignoring tagged ground and unusually large architectural geometry.
  const candidates=[];model.traverse(o=>{if(o.isMesh&&!isRole(o,'FLOOR')&&!isRole(o,'CUTAWAY')){
    const bb=new THREE.Box3().setFromObject(o,true),size=bb.getSize(new THREE.Vector3());
    if(!bb.isEmpty()&&Number.isFinite(size.length()))candidates.push({bb,size});
  }});
  const bounded=candidates.filter(x=>Math.max(x.size.x,x.size.z)<12&&x.size.y<7);
  for(const x of (bounded.length?bounded:candidates))b.union(x.bb);
 }
 if(b.isEmpty()||!Number.isFinite(b.min.x))b=new THREE.Box3().setFromObject(model,true);
 if(b.isEmpty())throw new Error('The exported asset has no visible mesh geometry.');
 fitBox=b;const size=b.getSize(new THREE.Vector3());target=b.getCenter(new THREE.Vector3());span=Math.max(size.x,size.z,size.y,.2);
 const focus=target.clone();focus.y=b.min.y+size.y*.46;lookAt=focus;controls.target.copy(focus);configureCamera();
 let hasFloor=false,floorBox=null;
 model.traverse(o=>{if(o.isMesh){
  const bb=new THREE.Box3().setFromObject(o);const sz=bb.getSize(new THREE.Vector3());const flat=sz.y<span*.055&&sz.x>span*.9&&sz.z>span*.9&&Math.abs(bb.max.y-b.min.y)<span*.10;
  if(isRole(o,'FLOOR')||flat){hasFloor=true;if(!vehicleObjects.has(o))environmentObjects.add(o)}
  if(flat&&(!floorBox||bb.max.y>floorBox.max.y))floorBox=bb;
  for(const m of [].concat(o.material))if(m.userData.awTerrain){
   const radius=Math.min(sz.x,sz.z)*.5;
   if(radius>span*2){if(!vehicleObjects.has(o))environmentObjects.add(o);
    m.transparent=true;m.depthWrite=true;o.renderOrder=-2;
    m.onBeforeCompile=sh=>{sh.uniforms.awTerrainCenter={value:target.clone()};sh.uniforms.awTerrainRadius={value:radius};
     sh.vertexShader='varying vec3 awTerrainP;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nawTerrainP=(modelMatrix*vec4(transformed,1.0)).xyz;');
     sh.fragmentShader='uniform vec3 awTerrainCenter; uniform float awTerrainRadius; varying vec3 awTerrainP;\n'+sh.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.a*=1.0-smoothstep(awTerrainRadius*.48,awTerrainRadius*.97,length(awTerrainP.xz-awTerrainCenter.xz));');
    };m.customProgramCacheKey=()=> 'awgl-terrain-fade';m.needsUpdate=true;
   }
  }
 }});
 
 if(!hasFloor&&cfg.studioFloor){
  floor=new THREE.Mesh(new THREE.PlaneGeometry(span*60,span*60),new THREE.MeshStandardMaterial({color:0x737e86,roughness:.26,metalness:.04}));
  floor.name='Generated studio floor';floor.rotation.x=-Math.PI/2;floor.position.set(target.x,b.min.y-.015,target.z);floor.receiveShadow=true;scene.add(floor);floorBox=new THREE.Box3().setFromObject(floor);
 }
 originalGround=Boolean(floor||hasFloor);
 if(floorBox&&(authorLight.reflection||authorPreview)&&renderer.extensions.has('EXT_color_buffer_float')){
  const fs=floorBox.getSize(new THREE.Vector3()),fc=floorBox.getCenter(new THREE.Vector3());
  const w=Math.min(fs.x,span*7),h=Math.min(fs.z,span*7);
  reflector=floorReflection(w,h,new THREE.Vector3(fc.x,floorBox.max.y+.006,fc.z),state.reflectionStrength);scene.add(reflector);
  reflector.material.uniforms.blur.value=authorLight.reflectionBlur;
 }
 // A small soft contact layer grounds models even on low-powered devices.
 const n=128,c=document.createElement('canvas');c.width=c.height=n;const ctx=c.getContext('2d');
 const g=ctx.createRadialGradient(n/2,n/2,0,n/2,n/2,n/2);g.addColorStop(0,'rgba(8,12,18,.6)');g.addColorStop(.48,'rgba(8,12,18,.37)');g.addColorStop(1,'rgba(8,12,18,0)');ctx.fillStyle=g;ctx.fillRect(0,0,n,n);
 const map=new THREE.CanvasTexture(c);map.colorSpace=THREE.SRGBColorSpace;
 if(customer.environment||authorPreview){
  // The alternate set is separate from the source floor so it never overlaps it.
  studioFloor=new THREE.Mesh(new THREE.PlaneGeometry(span*60,span*60),new THREE.MeshStandardMaterial({color:0x687079,roughness:.36,metalness:.02}));
  studioFloor.name='Neutral studio floor';studioFloor.rotation.x=-Math.PI/2;studioFloor.position.set(target.x,b.min.y-.016,target.z);studioFloor.receiveShadow=true;studioFloor.visible=false;scene.add(studioFloor);
  if((authorLight.reflection||authorPreview)&&renderer.extensions.has('EXT_color_buffer_float')){
   studioReflector=floorReflection(span*7,span*7,new THREE.Vector3(target.x,b.min.y-.01,target.z),state.reflectionStrength);
   studioReflector.material.uniforms.blur.value=authorLight.reflectionBlur;studioReflector.visible=false;scene.add(studioReflector);
  }
 }
 if(floor||hasFloor||studioFloor){contact=new THREE.Mesh(new THREE.PlaneGeometry(Math.max(size.x,span*.24)*1.25,Math.max(size.z,span*.24)*1.18),new THREE.MeshBasicMaterial({map,transparent:true,opacity:.72,depthWrite:false}));contact.rotation.x=-Math.PI/2;contact.position.set(target.x,b.min.y+.008,target.z);contact.renderOrder=2;scene.add(contact)}
 for(const v of cfg.variants){state.variants[v.name]=v.default;applyVariant(v.name)}
 mixer=gltf.animations.length?new THREE.AnimationMixer(model):null;cfg.animationClips=gltf.animations||[];
}
// Variant states reuse mesh bindings, shaders and hashed images.
const mapSlots=['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap','clearcoatNormalMap','clearcoatRoughnessMap'];
const mapSources=new Map(),mapCache=new Map(),pendingMapJobs=new Set(),mapErrors=new Map();
const lampRole=r=>r==='HEADLIGHT'||r==='TAILLIGHT';
function defaultPrivacy(rec){
 return rec.role==='GLASS'&&!/head.?lamp|head.?light|tail.?lamp|tail.?light|lens|fog|drl|mirror/i.test(rec.name)&&/window|wind.?screen|wind.?shield|glazing|side.?glass|rear.?glass|door.?glass/i.test(rec.name);
}
function privacyEligible(rec){return rec.role==='GLASS'&&(appliedMaterialOverrides[rec.id]?.privacyEligible??defaultPrivacy(rec))}
function stateChoices(rec){
 const list=[{id:'base',name:rec.role==='PAINT'?'Gloss / original':rec.role==='GLASS'?'Standard glass':rec.role==='WHEEL'?'Original alloy':lampRole(rec.role)?'Lights on':'Original material'}];
 if(rec.role==='PAINT')list.push({id:'satin',name:'Satin metallic'});
 if(privacyEligible(rec))list.push({id:'privacy',name:'Privacy glass'});
 if(rec.role==='WHEEL')list.push({id:'diamond',name:'Diamond cut'},{id:'graphite',name:'Graphite'});
 if(lampRole(rec.role))list.push({id:'off',name:'Lights off'});
 for(const key of Object.keys(appliedMaterialOverrides[rec.id]?.states||{}))if(key.startsWith('custom:'))list.push({id:key,name:key.slice(7)});
 return list;
}
function currentMaterialState(rec){
 const custom=state.materialStates[rec.id];if(custom&&appliedMaterialOverrides[rec.id]?.states?.[custom])return custom;
 if(rec.role==='PAINT'&&state.satin)return 'satin';
 if(privacyEligible(rec)&&state.privacy)return 'privacy';
 if(rec.role==='WHEEL'&&state.wheel!=='Original')return state.wheel==='Graphite'?'graphite':'diamond';
 if(lampRole(rec.role)&&!state.heads)return 'off';
 return 'base';
}
function captureMaterialBase(instance){
 const m=instance.mat,f=m.userData?.flake?.value,lamp=emitters.find(a=>a.mat===m);
 const v={color:matHex(m.color),opacity:m.opacity??1};
 if(m.isMeshStandardMaterial)Object.assign(v,{metallic:m.metalness??0,roughness:m.roughness??1,clearcoat:m.clearcoat??0,coatRoughness:m.clearcoatRoughness??0,reflectionIntensity:m.envMapIntensity??1,ior:m.ior??1.5,specularIntensity:m.specularIntensity??1,emissiveColor:matHex(m.emissive),emissiveStrength:lamp?lamp.s.strength:(m.emissiveIntensity??1),normalStrength:Math.abs(m.normalScale?.x??1),coatNormalStrength:Math.abs(m.clearcoatNormalScale?.x??1),aoIntensity:m.aoMapIntensity??1});
 if(f)Object.assign(v,{flakeSize:f.x,density:f.y*100,bump:f.z});
 instance.base={values:v,maps:Object.fromEntries(mapSlots.map(k=>[k,m[k]||null])),normal:m.normalScale?.clone(),coatNormal:m.clearcoatNormalScale?.clone(),transparent:m.transparent,depthWrite:m.depthWrite};
}
function effectiveMaterial(inst,key=currentMaterialState(inst.record)){
 const rec=inst.record,b=inst.base,root=appliedMaterialOverrides[rec.id]||{},alt=key==='base'?{}:root.states?.[key]||{};
 const values={...b.values,...root};delete values.maps;delete values.states;delete values.privacyEligible;
 const maps={...root.maps};
 if(key==='satin'){values.roughness=Math.max(.415,values.roughness);values.clearcoat=Math.min(.45,values.clearcoat);values.coatRoughness=.32}
 if(key==='privacy')values.opacity=Math.min(.65,values.opacity+.24);
 if(key==='diamond'||key==='graphite'){Object.assign(values,{color:key==='graphite'?'#717983':'#DCE0E4',metallic:key==='graphite'?.78:.86,roughness:key==='graphite'?.39:.31,reflectionIntensity:1.35});maps.map=null}
 if(key==='off')values.emissiveStrength=0;
 for(const [k,v] of Object.entries(alt))if(k!=='maps')values[k]=v;
 Object.assign(maps,alt.maps);return {values,maps};
}
function materialInfo(id,key){
 return [...materialRecords.values()].filter(r=>!id||r.id===id).map(rec=>{
  const inst=rec.instances[0],m=inst.mat,b=inst.base?.values||{},root=appliedMaterialOverrides[rec.id]||{},active=key||currentMaterialState(rec),effective=effectiveMaterial(inst,active),mapInfo={};
  for(const slot of mapSlots){const spec=effective.maps[slot];mapInfo[slot]={assigned:spec===undefined||spec==='source'?!!inst.base.maps[slot]:!!spec,source:!!inst.base.maps[slot],spec:spec===undefined||spec==='source'?null:spec,override:own(effective.maps,slot),error:mapErrors.get(rec.id+'|'+slot)||''}}
  const uv=inst.uses.every(u=>!!u.object.geometry?.attributes?.uv),uv1=inst.uses.every(u=>!!u.object.geometry?.attributes?.uv1);
  return {id:rec.id,name:rec.name,role:rec.role,meshCount:rec.meshCount,values:effective.values,defaults:{...b},edited:active==='base'?Object.keys(root).some(k=>k!=='states'):!!root.states?.[active],states:stateChoices(rec),activeState:active,privacyEligible:privacyEligible(rec),maps:mapInfo,uv,uv1,pbr:!!m.isMeshStandardMaterial,normalMap:mapInfo.normalMap.assigned,coatNormalMap:mapInfo.clearcoatNormalMap.assigned,baseMap:mapInfo.map.assigned,roughnessMap:mapInfo.roughnessMap.assigned,metalnessMap:mapInfo.metalnessMap.assigned,flakes:!!m.userData?.flake,glass:rec.role==='GLASS'||rec.role==='GLASS_RED'};
 }).sort((a,b)=>a.name.localeCompare(b.name));
}
function changeToPhysical(inst){
 const old=inst.mat;if(!old.isMeshStandardMaterial||old.isMeshPhysicalMaterial)return old;
 const m=physical(old);m.name=old.name;m.onBeforeCompile=old.onBeforeCompile;m.customProgramCacheKey=old.customProgramCacheKey;
 for(const {object,index} of inst.uses){if(Array.isArray(object.material))object.material[index]=m;else object.material=m;}
 for(const arr of [paints,glasses,wheels,emitters])for(const item of arr)if(item.mat===old)item.mat=m;
 for(const [key,value] of materials)if(value===old)materials.set(key,m);
 materialLinks.set(m,inst);inst.mat=m;return m;
}
function mapTexture(slot,spec){
 const srgb=slot==='map'||slot==='emissiveMap',signature=JSON.stringify([spec.asset,srgb,spec.repeatX,spec.repeatY,spec.offsetX,spec.offsetY,spec.rotation,spec.uv]);
 if(mapCache.has(signature)){const item=mapCache.get(signature);item.last=Date.now();return item.promise}
 if(!/^[0-9a-f]{64}\.(png|jpg|webp)$/.test(spec.asset))return Promise.reject(Error('Invalid texture asset'));
 let source=mapSources.get(spec.asset);
 if(!source){source=new THREE.TextureLoader().loadAsync('assets/studio-textures/'+spec.asset).catch(e=>{mapSources.delete(spec.asset);throw e});mapSources.set(spec.asset,source)}
 const item={asset:spec.asset,last:Date.now(),tex:null};
 item.promise=source.then(src=>{
  const t=src.clone();t.flipY=false;t.colorSpace=srgb?THREE.SRGBColorSpace:THREE.NoColorSpace;
  t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(spec.repeatX??1,spec.repeatY??1);t.offset.set(spec.offsetX??0,spec.offsetY??0);t.rotation=THREE.MathUtils.degToRad(spec.rotation??0);t.center.set(.5,.5);t.channel=spec.uv??0;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());t.needsUpdate=true;item.tex=t;return t;
 }).catch(e=>{mapCache.delete(signature);throw e});
 mapCache.set(signature,item);return item.promise;
}
function trimTextureCache(){
 const used=new Set();for(const rec of materialRecords.values())for(const inst of rec.instances)for(const slot of mapSlots)if(inst.mat[slot])used.add(inst.mat[slot]);
 const limit=Math.max(12,used.size+4);if(mapCache.size<=limit)return;
 for(const [key,item] of [...mapCache.entries()].sort((a,b)=>a[1].last-b[1].last)){
  if(mapCache.size<=limit)break;if(item.tex&&!used.has(item.tex)){item.tex.dispose();mapCache.delete(key)}
 }
 const assets=new Set([...mapCache.values()].map(i=>i.asset));
 for(const [asset,promise] of mapSources)if(!assets.has(asset)){mapSources.delete(asset);promise.then(t=>t.dispose()).catch(()=>{})}
}
function setMap(inst,slot,texture){
 const m=inst.mat,previous=m[slot];if(previous===texture)return;
 m[slot]=texture;if(!!previous!==!!texture||previous?.channel!==texture?.channel)m.needsUpdate=true;dirty=true;
}
function applyMaps(inst,maps){
 for(const slot of mapSlots){
  if(slot!=='map'&&!inst.mat.isMeshStandardMaterial)continue;
  if(slot.startsWith('clearcoat')&&!inst.mat.isMeshPhysicalMaterial)continue;
  const value=maps[slot],sig=value===undefined?'source':value===null?'removed':JSON.stringify(value);
  inst.mapSignatures??={};if(inst.mapSignatures[slot]===sig)continue;
  inst.mapSignatures[slot]=sig;mapErrors.delete(inst.record.id+'|'+slot);
  if(value===undefined||value==='source'){setMap(inst,slot,inst.base.maps[slot]||null);continue}
  if(value===null){setMap(inst,slot,null);continue}
  const job=mapTexture(slot,value).then(texture=>{if(inst.mapSignatures[slot]===sig){setMap(inst,slot,texture)}}).catch(e=>{
   if(inst.mapSignatures[slot]===sig){mapErrors.set(inst.record.id+'|'+slot,'Texture load failed');console.warn('Material texture could not load',e);delete inst.mapSignatures[slot];delete inst.renderSig}
  });
  pendingMapJobs.add(job);job.finally(()=>{pendingMapJobs.delete(job);if(!pendingMapJobs.size)trimTextureCache()});
 }
}
function applyMaterialInstance(inst){
 const b=inst.base;if(!b)return;
 const {values:v,maps}=effectiveMaterial(inst);let m=inst.mat;
 const sig=JSON.stringify([v,maps,inst.record.role==='PAINT'&&!paintIsOriginal?paintColor:'']);
 if(inst.renderSig===sig)return;inst.renderSig=sig;
 if(m.isMeshStandardMaterial&&!m.isMeshPhysicalMaterial&&(v.clearcoat>0||v.coatRoughness>0||v.ior!==1.5||v.specularIntensity!==1||maps.clearcoatNormalMap||maps.clearcoatRoughnessMap))m=changeToPhysical(inst);
 if(m.color)m.color.set(inst.record.role==='PAINT'&&!paintIsOriginal?paintColor:v.color);
 if(m.isMeshStandardMaterial){
  m.metalness=v.metallic;m.roughness=v.roughness;m.envMapIntensity=v.reflectionIntensity;m.aoMapIntensity=v.aoIntensity??1;
  if(m.isMeshPhysicalMaterial){const before=m.clearcoat>0;m.clearcoat=v.clearcoat;m.clearcoatRoughness=v.coatRoughness;m.ior=v.ior;m.specularIntensity=v.specularIntensity;if(before!==(m.clearcoat>0))m.needsUpdate=true}
  m.emissive?.set(v.emissiveColor);m.emissiveIntensity=v.emissiveStrength;
  for(const [slot,scale,k,prior] of [['normalMap','normalScale','normalStrength',b.normal],['clearcoatNormalMap','clearcoatNormalScale','coatNormalStrength',b.coatNormal]]){
   if(!m[scale])continue;const a=v[k]??1,spec=typeof maps[slot]==='object'&&maps[slot],sign=spec?(spec.normal==='DIRECTX'?-1:1):(prior?.y<0?-1:1),ratio=spec?1:(prior&&Math.abs(prior.x)>1e-6?Math.abs(prior.y/prior.x):1);
   m[scale].set(spec?a:(prior?.x<0?-a:a),sign*a*ratio)
  }
 }
 if(m.userData?.flake)m.userData.flake.value.set(v.flakeSize,v.density/100,v.bump);
 if(m.userData?.awGlassF0){const f=((v.ior-1)/(v.ior+1))**2,baseline=((1.48-1)/(1.48+1))**2;m.userData.awGlassF0.value=THREE.MathUtils.clamp(m.userData.awGlassBaseF0*f/baseline,0,.5)}
 const wasTransparent=m.transparent;m.opacity=v.opacity;m.transparent=b.transparent||v.opacity<.999;m.depthWrite=b.depthWrite&&(!m.transparent||b.transparent);
 if(wasTransparent!==m.transparent){m.needsUpdate=true;for(const {object} of inst.uses)object.castShadow=[].concat(object.material).some(x=>!x.transparent)&&!isRole(object,'FLOOR')}
 applyMaps(inst,maps);if(!pendingMapJobs.size)trimTextureCache();dirty=true;
}
function refreshMaterial(rec){for(const inst of rec.instances)applyMaterialInstance(inst)}
function refreshRole(roles,clearCustom=false){for(const rec of materialRecords.values())if(roles.includes(rec.role)){if(clearCustom)delete state.materialStates[rec.id];refreshMaterial(rec)}}
function applyMaterialOverrides(next,initial=false){
 if(!next||typeof next!=='object')next={};
 const keys=new Set([...Object.keys(appliedMaterialOverrides),...Object.keys(next)]),old=appliedMaterialOverrides;
 appliedMaterialOverrides=JSON.parse(JSON.stringify(next));let rebuild=false;
 for(const key of keys){
  if(JSON.stringify(old[key]||{})===JSON.stringify(next[key]||{}))continue;
  const rec=materialRecords.get(key);if(!rec)continue;
  if(!next[key]?.states?.[state.materialStates[key]])delete state.materialStates[key];
  if(rec.role==='PAINT'&&paints.length&&rec.instances.some(i=>i.mat===paints[0].mat)){
   const prev=originalPaintColor;originalPaintColor=effectiveMaterial(rec.instances[0],'base').values.color.toLowerCase();if(paintIsOriginal)paintColor=originalPaintColor;if(prev!==originalPaintColor)rebuild=true;
  }
  if(JSON.stringify(Object.keys(old[key]?.states||{}))!==JSON.stringify(Object.keys(next[key]?.states||{}))||old[key]?.privacyEligible!==next[key]?.privacyEligible)rebuild=true;
  refreshMaterial(rec);
 }
 if(initial)for(const rec of materialRecords.values())refreshMaterial(rec);
 if(!initial&&rebuild)controlsUI();return Promise.all([...pendingMapJobs]);
}
function previewMaterialState(id,key){
 const rec=materialRecords.get(id);if(!rec||!stateChoices(rec).some(s=>s.id===key))return false;
 if(key.startsWith('custom:')){state.materialStates[id]=key;if(rec.role==='PAINT')paintIsOriginal=true;refreshMaterial(rec)}
 else{
  delete state.materialStates[id];
  if(rec.role==='PAINT'){paintIsOriginal=true;state.satin=key==='satin';applyFinish()}
  else if(rec.role==='GLASS'){state.privacy=key==='privacy';applyGlass()}
  else if(rec.role==='WHEEL'){state.wheel=key==='graphite'?'Graphite':key==='diamond'?'Diamond cut':'Original';applyWheel()}
  else if(lampRole(rec.role)){state.heads=key!=='off';applyHeadlights()}
  else refreshMaterial(rec);
 }
 controlsUI();return true;
}
function startMaterialPick(){
 materialPick=true;pickedMaterial=null;canvas.style.cursor='crosshair';return true;
}
function stopMaterialPick(){materialPick=false;canvas.style.cursor=''}
function wireMaterialPicker(){
 if(!authorPreview)return;
 canvas.addEventListener('pointerdown',e=>{if(materialPick)pickDown={x:e.clientX,y:e.clientY}});
 canvas.addEventListener('pointerup',e=>{
  if(!materialPick||!pickDown)return;
  const d=Math.hypot(e.clientX-pickDown.x,e.clientY-pickDown.y);pickDown=null;if(d>6)return;
  const rect=canvas.getBoundingClientRect(),ray=new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1),camera);
  for(const hit of ray.intersectObject(model,true)){
   let visible=true;for(let o=hit.object;o;o=o.parent)if(!o.visible){visible=false;break}
   if(!visible)continue;
   const mat=Array.isArray(hit.object.material)?hit.object.material[hit.face?.materialIndex??0]:hit.object.material,link=materialLinks.get(mat);
   if(link){pickedMaterial=link.record.id;stopMaterialPick();break}
  }
 });
}
function configureCamera(){
 const factor=authorCamera.zoomUnits==='ABSOLUTE'?1:span;
 controls.minDistance=Math.max(.02,authorCamera.minDistance*factor);
 controls.maxDistance=Math.max(controls.minDistance+.01,authorCamera.maxDistance*factor);
 controls.minPolarAngle=THREE.MathUtils.degToRad(90-authorCamera.maxElevation);controls.maxPolarAngle=THREE.MathUtils.degToRad(90-authorCamera.minElevation);
 camera.near=Math.max(.002,Math.min(span/250,controls.minDistance/120));camera.far=Math.max(300,span*50,controls.maxDistance*3);camera.updateProjectionMatrix();
 frontDirection=({Y:new THREE.Vector3(0,0,-1),'-Y':new THREE.Vector3(0,0,1),X:new THREE.Vector3(1,0,0),'-X':new THREE.Vector3(-1,0,0)})[authorCamera.front]||new THREE.Vector3(0,0,-1);
 sideDirection=new THREE.Vector3(frontDirection.z,0,-frontDirection.x);
 const dir=sideDirection.clone().multiplyScalar(.72).addScaledVector(frontDirection,.96).add(new THREE.Vector3(0,.31,0)).normalize();
 const dist=THREE.MathUtils.clamp(span*1.65,controls.minDistance,controls.maxDistance);
 home={pos:lookAt.clone().addScaledVector(dir,dist),target:lookAt.clone(),fov:authorCamera.fov};

 controls.enablePan=authorCamera.pan;controls.rotateSpeed=authorCamera.orbitSpeed;controls.zoomSpeed=authorCamera.zoomSpeed;
}
function findCamera(name){return cfg.cameras.find(c=>c.name===name)}
function cameraPose(c){
 const p=V(c.position),d=V(c.direction).normalize();
 const projection=Math.max(span*.2,target.clone().sub(p).dot(d));
 const t=p.clone().addScaledVector(d,projection);
 return {pos:p,target:t,fov:authorCamera.useBlenderLens?THREE.MathUtils.clamp(c.fov||authorCamera.fov,10,120):authorCamera.fov};
}
function clampPose(p){
 const offset=p.pos.clone().sub(p.target),sph=new THREE.Spherical().setFromVector3(offset);
 sph.radius=THREE.MathUtils.clamp(sph.radius,controls.minDistance,controls.maxDistance);
 sph.phi=THREE.MathUtils.clamp(sph.phi,controls.minPolarAngle,controls.maxPolarAngle);
 return {...p,pos:p.target.clone().add(new THREE.Vector3().setFromSpherical(sph))};
}
function poseView(p,smooth=true){
 if(!p)return;p=clampPose(p);controls.autoRotate=false;state.spin=false;$('orbit').setAttribute('aria-pressed','false');
 if(!smooth){camera.position.copy(p.pos);controls.target.copy(p.target);camera.fov=p.fov??authorCamera.fov;camera.updateProjectionMatrix();controls.update();dirty=true;return}
 const from=new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)),to=new THREE.Spherical().setFromVector3(p.pos.clone().sub(p.target));
 to.theta=from.theta+THREE.MathUtils.euclideanModulo(to.theta-from.theta+Math.PI,2*Math.PI)-Math.PI;
 flight={from,to,t0:controls.target.clone(),t1:p.target.clone(),f0:camera.fov,f1:p.fov??authorCamera.fov,t:performance.now()};
}
function clearViewSelection(){for(const b of $('views').querySelectorAll('button'))b.classList.remove('active')}
function viewButton(name,p){
 const b=el('button','',name);b.onclick=()=>{clearViewSelection();b.classList.add('active');poseView(p)};$('views').append(b);return b;
}
function views(reset=true){
 $('views').replaceChildren();
 const dist=THREE.MathUtils.clamp(span*1.65,controls.minDistance,controls.maxDistance),add=(side,y,front)=>({pos:lookAt.clone().addScaledVector(sideDirection.clone().multiplyScalar(side).addScaledVector(frontDirection,front).add(new THREE.Vector3(0,y,0)).normalize(),dist),target:lookAt.clone(),fov:authorCamera.fov});
 viewButton('Front ¾',home).classList.add('active');viewButton('Front',add(0,.25,1));viewButton('Side',add(1,.27,0));viewButton('Rear ¾',add(.7,.3,-.95));viewButton('Rear',add(0,.25,-1));
 if(authorCamera.savedViews)for(const c of cfg.cameras.slice(0,12)){const b=viewButton(c.name,cameraPose(c));b.title=c.name}
 if(authorCamera.start==='ACTIVE'&&cfg.activeCamera&&findCamera(cfg.activeCamera)){defaultCamera=cameraPose(findCamera(cfg.activeCamera));if(reset)poseView(defaultCamera,false);clearViewSelection();const b=[...$('views').children].find(b=>b.textContent===cfg.activeCamera);b?.classList.add('active')}
 else{defaultCamera=home;if(reset)poseView(home,false)}
 $('orbit').hidden=!authorCamera.autoOrbit;
}
function rebuildWorld(){
 const mode=authorLight.mode||'AUTO';if(worldMode===mode&&envRT)return;worldMode=mode;
 const env=new THREE.Scene();env.background=worldHDR||new THREE.Color(mode==='MANUAL'?0x000000:0x75828e);env.backgroundIntensity=worldHDR?Math.max(0,defaultEnvironment):1;env.backgroundRotation.set(0,cfg.world?.rotation||0,0);
 const studio=new THREE.Scene();studio.background=new THREE.Color(mode==='MANUAL'?0x000000:0x85919e);
 const old=envRT,oldS=studioRT;
 envRT=pmrem.fromScene(env,.025,.05,Math.max(100,span*20),{size:256});
 studioRT=pmrem.fromScene(studio,.025,.05,Math.max(100,span*20),{size:256});
 if(originalWorld)applyEnvironment(studioMode);
 old?.dispose?.();oldS?.dispose?.();
}
function rebuildCards(){
 const active=currentRig.filter(s=>s.type==='CARD'&&s.enabled&&s.power>0);
 const sig=JSON.stringify(active.map(({position,rotation,width,height,color,power})=>({position,rotation,width,height,color,power})));
 if(sig===cardSignature&&cardRT)return;cardSignature=sig;
 const capture=new THREE.Scene();capture.background=new THREE.Color(0x000000);
 for(const s of active){
  const m=new THREE.MeshBasicMaterial({color:new THREE.Color(s.color).multiplyScalar(Math.min(64,s.power)),side:THREE.DoubleSide,toneMapped:false});
  const o=new THREE.Mesh(new THREE.PlaneGeometry(s.width,s.height),m);o.position.copy(V(s.position).sub(target));o.rotation.copy(rotationOf(s));capture.add(o);
 }
 const next=pmrem.fromScene(capture,0,.05,Math.max(100,span*20),{size:256});
 capture.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose()}});
 const previous=cardRT;cardRT=next;rigUniforms.awCardMap.value=cardRT.texture;rigUniforms.awCardIntensity.value=active.length?(authorLight.cardIntensity??1):0;previous?.dispose?.();dirty=true;
}
async function environment(){
 const w=cfg.world||{};defaultEnvironment=w.strength??.7;let hdr,back;
 const results=await Promise.allSettled([tex(w.image),tex(w.backdrop)]);
 if(results[0].status==='fulfilled')hdr=results[0].value;else console.warn('World image could not load',results[0].reason);
 if(results[1].status==='fulfilled')back=results[1].value;else console.warn('Backdrop could not load',results[1].reason);
 worldHDR=hdr;originalWorld={background:back||hdr||new THREE.Color(w.background||'#75828e'),backgroundIntensity:back?(w.backgroundStrength??1):(hdr?.7:1),rotation:w.rotation||0,blurriness:hdr&&!back?.04:0};
 rebuildWorld();rebuildCards();
 scene.traverse(o=>{if(o.isMesh)for(const m of [].concat(o.material))installRigMaterial(m)});
 applyEnvironment(false);
}
function applyEnvironment(useStudio){
 const next=Boolean(useStudio&&studioRT);
 if(next!==studioMode){
  if(next){for(const o of environmentObjects){studioHidden.set(o,o.visible);o.visible=false}}
  else{for(const [o,visible] of studioHidden)o.visible=visible;studioHidden.clear()}
 }
 studioMode=next;
 scene.environment=studioMode?studioRT.texture:envRT.texture;
 scene.background=studioMode?new THREE.Color(0x687079):originalWorld.background;
 scene.backgroundIntensity=(studioMode?1:originalWorld.backgroundIntensity)*(authorLight.background??1);
 scene.backgroundRotation.set(0,studioMode?0:originalWorld.rotation,0);
 scene.backgroundBlurriness=studioMode?0:originalWorld.blurriness;
 scene.environmentIntensity=authorLight.environment;
 if(floor)floor.visible=!studioMode;
 if(studioFloor)studioFloor.visible=studioMode;
 applyLight();dirty=true;
}
function removeRigLight(entry){scene.remove(entry.light);if(entry.light.target)scene.remove(entry.light.target);entry.light.shadow?.dispose();entry.light.dispose?.()}
function createRigLight(type,role){
 let l;
 if(type==='AREA'&&!['HEADLIGHT','TAILLIGHT'].includes(role))l=new THREE.RectAreaLight(0xffffff,0,1,1);
 else if(type==='SUN')l=new THREE.DirectionalLight(0xffffff,0);
 else if(type==='POINT')l=new THREE.PointLight(0xffffff,0,Math.max(span*12,30),2);
 else l=new THREE.SpotLight(0xffffff,0,Math.max(span*8,20),.5,.65,2);
 if(l.target)scene.add(l.target);scene.add(l);if(role==='HEADLIGHT'&&l.isSpotLight)l.map=lowBeamCookie();return l;
}
function configureShadow(l){
 l.castShadow=state.shadows;l.shadow.mapSize.set(1536,1536);l.shadow.bias=-.00006;l.shadow.normalBias=span*.0013;l.shadow.radius=state.shadowSoftness;l.shadow.intensity=state.shadowIntensity;
 if(l.isDirectionalLight){const reach=span*1.2;Object.assign(l.shadow.camera,{left:-reach,right:reach,top:reach,bottom:-reach,near:.1,far:span*20});l.shadow.camera.updateProjectionMatrix()}
}
function updateRig(overrides=cfg.rigOverrides||{},initial=false){
 const serialized=JSON.stringify(overrides);
 const mode=authorLight.mode||'AUTO';const signature=mode+serialized;
 if(!initial&&updateRig.signature===signature)return;
 updateRig.signature=signature;cfg.rigOverrides=overrides;
 currentRig=effectiveRig(cfg,mode,target,span);
 const wanted=new Set(currentRig.filter(s=>s.type!=='CARD').map(s=>s.id));
 for(const [id,entry] of rigLights)if(!wanted.has(id)){removeRigLight(entry);rigLights.delete(id)}
 directLights.length=0;lamps.length=0;lights.length=0;shadowLights.length=0;
 for(const s of currentRig.filter(s=>s.type!=='CARD')){
  let entry=rigLights.get(s.id);if(entry&&entry.type!==s.type){removeRigLight(entry);rigLights.delete(s.id);entry=null}
  if(!entry){entry={light:createRigLight(s.type,s.role),type:s.type};rigLights.set(s.id,entry)}
  const l=entry.light,isLamp=['HEADLIGHT','TAILLIGHT'].includes(s.role),enabled=s.enabled!==false;
  l.name=s.name;l.position.copy(V(s.position));l.rotation.copy(rotationOf(s));l.color.set(s.color);
  const direction=new THREE.Vector3(0,0,-1).applyQuaternion(l.quaternion);
  if(l.target)l.target.position.copy(l.position).add(direction);
  if(l.isRectAreaLight){l.width=Math.max(.01,s.width);l.height=Math.max(.01,s.height)}
  if(l.isSpotLight){l.angle=THREE.MathUtils.clamp(s.spotAngle/2,.025,1.55);l.penumbra=s.spotBlend}
  let pow=l.isRectAreaLight?s.power*.65/(Math.PI*l.width*l.height):l.isDirectionalLight?s.power*.75:l.isPointLight?s.power*.38:s.power*.62;
  if(isLamp&&pow<.005&&!Object.hasOwn(overrides[s.id]||{},'power'))pow=s.role==='HEADLIGHT'?180:4;
  pow=enabled?Math.max(0,pow):0;l.castShadow=false;lights.push({light:l,pow});
  if(isLamp){lamps.push({light:l,pow});l.intensity=state.heads?pow:0}
  else{directLights.push({light:l,pow});l.intensity=pow*authorLight.directStrength;if(s.shadow&&pow>0&&(l.isRectAreaLight||l.isDirectionalLight||l.isSpotLight||l.isPointLight))shadowLights.push({light:l,pow,kind:s.type,source:s})}
 }
 const chosen=shadowLights.find(x=>x.kind==='SUN')||shadowLights.slice().sort((a,b)=>b.pow-a.pow)[0];
 mainLight=null;rigUniforms.awAreaShadowIndex.value=-1;
 if(areaProxy){areaProxy.castShadow=false;areaProxy.visible=false}
 if(chosen){
  if(chosen.light.isRectAreaLight){
   if(!areaProxy){areaProxy=new THREE.SpotLight(0xffffff,0,0,Math.PI/3,.5,2);areaProxy.name='Area shadow proxy (zero illumination)';scene.add(areaProxy,areaProxy.target)}
   areaProxy.visible=true;areaProxy.position.copy(chosen.light.position);areaProxy.target.position.copy(lookAt);
   const distance=areaProxy.position.distanceTo(lookAt);areaProxy.angle=Math.min(1.35,Math.max(.25,Math.atan2(span*.95,Math.max(.1,distance))));
   areaProxy.shadow.camera.far=Math.max(span*12,30);mainLight=areaProxy;
   let i=0;scene.traverse(o=>{if(o.isRectAreaLight){if(o===chosen.light)rigUniforms.awAreaShadowIndex.value=i;i++}});
  }else mainLight=chosen.light;
  configureShadow(mainLight);
 }
 if(!ambientLight){ambientLight=new THREE.HemisphereLight(0xe5f1ff,0x818184,0);scene.add(ambientLight)}
 if(!initial){if(originalWorld)rebuildWorld();clearTimeout(cardTimer);cardTimer=setTimeout(rebuildCards,100);applyLight()}
}
function lighting(){updateRig(cfg.rigOverrides||{},true)}
function applyPaint(hex){paintIsOriginal=!hex;paintColor=hex||originalPaintColor;refreshRole(['PAINT']);dirty=true}
function applyFinish(){refreshRole(['PAINT']);dirty=true}
function applyWheel(){refreshRole(['WHEEL']);dirty=true}
function applyGlass(){refreshRole(['GLASS','GLASS_RED']);dirty=true}
function applyHeadlights(){
 refreshRole(['HEADLIGHT','TAILLIGHT']);
 for(const a of lamps)a.light.intensity=state.heads?a.pow:0;
 for(const a of roleObjects)if(a.r.role==='HEADLIGHT'||a.r.role==='TAILLIGHT')a.o.visible=state.heads;
 dirty=true;
}
function applyVariant(group){
 const a=variants.get(group)||[];
 for(const e of a)e.o.visible=e.r.option===state.variants[group];
 dirty=true;
}
function applyLight(){
 renderer.toneMappingExposure=state.exposure;scene.environmentIntensity=state.environment;
 if(ambientLight)ambientLight.intensity=authorLight.ambientFill;
 scene.backgroundIntensity=(studioMode?1:originalWorld?.backgroundIntensity??1)*(authorLight.background??1);
 rigUniforms.awCardIntensity.value=currentRig.some(s=>s.type==="CARD"&&s.enabled&&s.power>0)?(authorLight.cardIntensity??1):0;
 for(const {light,pow} of directLights)light.intensity=pow*authorLight.directStrength;
 if(mainLight){mainLight.castShadow=state.shadows;mainLight.shadow.intensity=state.shadowIntensity;mainLight.shadow.radius=state.shadowSoftness;}
 if(contact){contact.visible=studioMode||originalGround;contact.material.opacity=state.shadows?state.shadowIntensity*authorLight.contactStrength:0;}
 if(reflector){reflector.visible=!studioMode&&state.reflection;reflector.material.uniforms.strength.value=state.reflectionStrength;reflector.material.uniforms.blur.value=authorLight.reflectionBlur;}
 if(studioReflector){studioReflector.visible=studioMode&&state.reflection;studioReflector.material.uniforms.strength.value=state.reflectionStrength;studioReflector.material.uniforms.blur.value=authorLight.reflectionBlur;}
 dirty=true;
}
function section(parent,title){const s=el('section','section');s.append(el('h2','',title));parent.append(s);return s}
function choices(s,options,selected,on){
 const g=el('div','choice-grid');for(const o of options){
  const label=typeof o==='string'?o:o.label,value=typeof o==='string'?o:o.value;
  const b=el('button','choice',label);b.classList.toggle('active',value===selected);b.onclick=()=>{for(const x of g.children)x.classList.remove('active');b.classList.add('active');on(value)};g.append(b);
 }s.append(g);
}
function toggle(s,name,value,on){
 const r=el('div','control');r.append(el('span','',name));const b=el('button','toggle');b.setAttribute('aria-label',name);b.setAttribute('aria-pressed',String(value));b.onclick=()=>{let v=b.getAttribute('aria-pressed')!=='true';b.setAttribute('aria-pressed',String(v));on(v)};r.append(b);s.append(r);return b;
}
function range(s,name,v,min,max,step,on,fmt=x=>x.toFixed(2)){
 const wrap=el('div','range'),label=el('label','',name),out=el('output','',fmt(v)),input=el('input');input.type='range';input.min=min;input.max=max;input.step=step;input.value=v;input.setAttribute('aria-label',name);label.append(out);input.oninput=()=>{const n=Number(input.value);out.textContent=fmt(n);on(n)};wrap.append(label,input);s.append(wrap);return input;
}
function controlsUI(){
 const p=$('configure');p.replaceChildren();
 if(customer.environment&&studioRT){const s=section(p,'Environment');choices(s,['Original scene','Neutral studio'],studioMode?'Neutral studio':'Original scene',v=>applyEnvironment(v==='Neutral studio'))}
 if(customer.paint&&paints.length){
  const s=section(p,'Exterior colour');const row=el('div','swatches');const originalOption=cfg.colors.find(c=>c.hex.toLowerCase()===(originalPaintColor||'').toLowerCase());const opts=[{name:originalOption?.name||'Original',hex:originalPaintColor||'#c59a2e'},...cfg.colors.filter(c=>c.hex.toLowerCase()!==(originalPaintColor||'').toLowerCase())];const current=paintColor||originalPaintColor;const selected=opts.findIndex(c=>c.hex.toLowerCase()===(current||'').toLowerCase());const label=el('p','',opts[Math.max(0,selected)]?.name||'Original');
  for(let i=0;i<opts.length;i++){
   const c=opts[i],b=el('button','swatch');b.style.setProperty('--c',c.hex);b.setAttribute('aria-label',c.name);b.title=c.name;b.classList.toggle('active',i===Math.max(0,selected));
   b.onclick=()=>{for(const x of row.children)x.classList.remove('active');b.classList.add('active');label.textContent=c.name;applyPaint(i===0?null:c.hex)};row.append(b);
  }s.append(row,label);
 }
 if(customer.finish&&paints.length){const finish=section(p,'Finish');choices(finish,['Original finish','Satin metallic'],state.satin?'Satin metallic':'Original finish',v=>{state.satin=v==='Satin metallic';refreshRole(['PAINT'],true);applyFinish()});}
 if(customer.wheels&&wheels.length){const s=section(p,'Alloy wheel finish');choices(s,['Original','Diamond cut','Graphite'],state.wheel,v=>{state.wheel=v;refreshRole(['WHEEL'],true);applyWheel()})}
 if(customer.glass&&[...materialRecords.values()].some(privacyEligible)){const s=section(p,'Optical glass');toggle(s,'Privacy tint',state.privacy,v=>{state.privacy=v;refreshRole(['GLASS'],true);applyGlass()})}
 if(customer.variants&&cfg.variants.length)for(const v of cfg.variants){const s=section(p,v.name);choices(s,v.options,state.variants[v.name],x=>{state.variants[v.name]=x;applyVariant(v.name)})}
 if(customer.variants)for(const rec of materialRecords.values()){
  const custom=stateChoices(rec).filter(s=>s.id.startsWith('custom:'));if(!custom.length)continue;
  const sec=section(p,rec.name),opts=[{value:'base',label:'Original'},...custom.map(x=>({value:x.id,label:x.name}))];
  choices(sec,opts,state.materialStates[rec.id]||'base',key=>{if(key==='base')delete state.materialStates[rec.id];else state.materialStates[rec.id]=key;refreshMaterial(rec);controlsUI()});
 }
 if(customer.lights&&(emitters.length||lamps.length||roleObjects.some(x=>['HEADLIGHT','TAILLIGHT'].includes(x.r.role)))){const s=section(p,'Vehicle lights');toggle(s,'Headlights and tail lights',state.heads,v=>{state.heads=v;refreshRole(['HEADLIGHT','TAILLIGHT'],true);applyHeadlights()})}
 if(customer.doors&&roleObjects.some(a=>a.r.role.startsWith('DOOR_'))){const s=section(p,'Opening parts');for(const r of ['DOOR_LEFT','DOOR_RIGHT'])if(roleObjects.some(a=>a.r.role===r))toggle(s,r==='DOOR_LEFT'?'Left front door':'Right front door',Boolean(state.doors[r]),v=>{state.doors[r]=v?1:0;dirty=true})}
 if(customer.steering&&roleObjects.some(a=>a.r.role==='STEER')){const s=section(p,'Steering');const auto=toggle(s,'Follow orbit camera',state.autoSteer,v=>{state.autoSteer=v;dirty=true});range(s,'Manual angle',state.manualSteer,-27,27,1,v=>{state.manualSteer=v;state.autoSteer=false;auto.setAttribute('aria-pressed','false');dirty=true},x=>x+'°')}
 if(customer.animations&&cfg.animationClips.length){const s=section(p,'Imported animations');const select=el('select','clip');select.setAttribute('aria-label','Animation clip');const o=el('option','','None');o.value='';select.append(o);for(let i=0;i<cfg.animationClips.length;i++){const op=el('option','',cfg.animationClips[i].name||'Animation '+(i+1));op.value=String(i);select.append(op)}select.onchange=()=>{if(activeAction)activeAction.stop();activeAction=select.value===''?null:mixer.clipAction(cfg.animationClips[Number(select.value)]);activeAction?.reset().play();dirty=true};s.append(select)}
 if(!p.children.length)p.append(el('p','empty-note','Drag to explore the vehicle.'));
}
function tick(){
 raf=requestAnimationFrame(tick);const dt=Math.min(clock.getDelta(),.1);
 if(flight){const t=Math.min(1,(performance.now()-flight.t)/550),a=t*t*(3-2*t);controls.target.lerpVectors(flight.t0,flight.t1,a);
 const interp=new THREE.Spherical(THREE.MathUtils.lerp(flight.from.radius,flight.to.radius,a),THREE.MathUtils.lerp(flight.from.phi,flight.to.phi,a),THREE.MathUtils.lerp(flight.from.theta,flight.to.theta,a));
 camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(interp));camera.fov=THREE.MathUtils.lerp(flight.f0,flight.f1,a);camera.updateProjectionMatrix();dirty=true;if(t===1)flight=null}
 controls.update();
 if(activeAction){mixer.update(dt);dirty=true}
 const offset=camera.position.clone().sub(target),rr=offset.x*offset.x+offset.z*offset.z;
 const angle=rr>span*span*.12?-2*offset.dot(sideDirection)*offset.dot(frontDirection)/rr:0;
 for(const a of roleObjects){
  const role=a.r.role;if(role!=='STEER'&&role!=='DOOR_LEFT'&&role!=='DOOR_RIGHT')continue;
  let dest;
  if(role==='STEER')dest=((state.autoSteer?angle*(a.r.maxAngle||27):state.manualSteer)-(a.r.baseAngle||0))*(a.r.sign||1);
  else dest=(state.doors[role]||0)*(a.r.maxAngle||52)*(a.r.sign||1);
  const radians=THREE.MathUtils.degToRad(dest);const next=role==='STEER'&&state.autoSteer?radians:THREE.MathUtils.damp(a.angle,radians,11,dt);
  if(Math.abs(next-a.angle)>.0001){a.angle=next;mixQ.setFromAxisAngle(a.axis,next);a.o.quaternion.copy(a.base).multiply(mixQ);dirty=true}
 }
 for(const a of portals){
  if(studioMode&&environmentObjects.size)continue;
  const p=a.o.getWorldPosition(new THREE.Vector3()).sub(target);p.y=0;
  const c=offset.clone();c.y=0;let visible=true;if(p.lengthSq()>.01&&c.lengthSq()>span*span*.16)visible=p.normalize().dot(c.normalize())<.2;
  if(a.o.visible!==visible){a.o.visible=visible;dirty=true}
 }
 if(dirty||state.spin||flight||activeAction){renderer.render(scene,camera);dirty=false}
}
function wire(){

 $('orbit').onclick=()=>{flight=null;state.spin=!state.spin;controls.autoRotate=state.spin;$('orbit').setAttribute('aria-pressed',String(state.spin));if(state.spin){clearViewSelection();dirty=true}};
 $('fit').onclick=()=>{clearViewSelection();poseView(home)};
 $('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await stage.requestFullscreen()}catch(e){console.warn(e)}};
 $('capture').onclick=()=>{renderer.render(scene,camera);canvas.toBlob(b=>{if(!b)return;const a=el('a');a.href=URL.createObjectURL(b);a.download='vehicle-view.png';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)},'image/png')};
 $('reset').onclick=()=>{
  Object.assign(state,{heads:false,privacy:false,wheel:'Original',satin:false,spin:false,materialStates:{},autoSteer:authorCamera.autoSteer,manualSteer:0,doors:{DOOR_LEFT:0,DOOR_RIGHT:0}});
  if(activeAction){activeAction.stop();activeAction=null}
  for(const v of cfg.variants){state.variants[v.name]=v.default;applyVariant(v.name)}
  applyPaint(null);applyFinish();applyWheel();applyGlass();applyHeadlights();for(const rec of materialRecords.values())refreshMaterial(rec);applyEnvironment(false);controlsUI();clearViewSelection();poseView(defaultCamera||home);dirty=true
 };
}
// Private studio API. The static customer page never creates these controls.
function liveAuthoring(next,meta={}){
 const oldC=authorCamera,oldL=authorLight,oldCustomer=customer;
 const nextC={...cameraDefaults,...next.camera},nextL={...lightDefaults,...next.lighting},nextCustomer={...customerDefaults,...next.customer};
 const cameraChanged=JSON.stringify(nextC)!==JSON.stringify(oldC),lightChanged=JSON.stringify(nextL)!==JSON.stringify(oldL),customerChanged=JSON.stringify(nextCustomer)!==JSON.stringify(oldCustomer);
 authorCamera=nextC;authorLight=nextL;customer=nextCustomer;
 if(lightChanged){Object.assign(state,authorLight);if(oldL.mode!==authorLight.mode)updateRig(cfg.rigOverrides||{});applyLight()}
 if(cameraChanged){
  flight=null;state.autoSteer=authorCamera.autoSteer;configureCamera();
  if(oldC.start!==authorCamera.start||oldC.front!==authorCamera.front){views(true)}
  else {
   views(false);
   if(oldC.useBlenderLens!==authorCamera.useBlenderLens&&authorCamera.useBlenderLens&&authorCamera.start==='ACTIVE'&&cfg.activeCamera&&findCamera(cfg.activeCamera))poseView(defaultCamera,false);
   else if(oldC.fov!==authorCamera.fov||oldC.useBlenderLens!==authorCamera.useBlenderLens)camera.fov=authorCamera.fov;
   camera.updateProjectionMatrix();controls.update();clearViewSelection();
  }
  if(!authorCamera.autoOrbit){state.spin=false;controls.autoRotate=false;$('orbit').setAttribute('aria-pressed','false')}
  dirty=true;
 }
 if(customerChanged){
  if(!customer.environment&&studioMode)applyEnvironment(false);
  if(!customer.paint)applyPaint(null);
  if(!customer.finish){state.satin=false;applyFinish()}
  if(!customer.wheels){state.wheel='Original';applyWheel()}
  if(!customer.glass){state.privacy=false;applyGlass()}
  if(!customer.variants){state.materialStates={};for(const rec of materialRecords.values())refreshMaterial(rec)}
  if(!customer.lights){state.heads=false;applyHeadlights()}
  if(!customer.doors){state.doors={DOOR_LEFT:0,DOOR_RIGHT:0}}
  if(!customer.variants)for(const v of cfg.variants){state.variants[v.name]=v.default;applyVariant(v.name)}
  if(!customer.animations&&activeAction){activeAction.stop();activeAction=null}
  if(!customer.steering){state.autoSteer=authorCamera.autoSteer;state.manualSteer=0}
  controlsUI();dirty=true;
 }
 if(meta.title!==undefined&&meta.title!==cfg.title){cfg.title=meta.title;$('title').textContent=cfg.title||'Automotive Configurator';document.title=$('title').textContent}
 if(Array.isArray(meta.colors)&&JSON.stringify(meta.colors)!==JSON.stringify(cfg.colors)){
  cfg.colors=meta.colors;
  if(paintColor&&paintColor.toLowerCase()!==(originalPaintColor||'').toLowerCase()&&!cfg.colors.some(c=>c.hex.toLowerCase()===paintColor.toLowerCase()))applyPaint(null);
  controlsUI();
 }
 cfg.authoring={camera:authorCamera,lighting:authorLight,customer};
}
function liveCameraTest(which){
 if(which==='home'){poseView(defaultCamera||home);return}
 if(which==='fit'){poseView(home);return}
 if(!['near','far','low','high'].includes(which))return;
 const offset=camera.position.clone().sub(controls.target),sph=new THREE.Spherical().setFromVector3(offset);
 if(which==='near')sph.radius=controls.minDistance;
 if(which==='far')sph.radius=controls.maxDistance;
 if(which==='low')sph.phi=controls.maxPolarAngle;
 if(which==='high')sph.phi=controls.minPolarAngle;
 poseView({pos:controls.target.clone().add(new THREE.Vector3().setFromSpherical(sph)),target:controls.target.clone(),fov:camera.fov});
}
// Author preview state is separate from saved settings and never exported as
// customer defaults. Preserve the current view and selections across a refresh.
function capturePreviewState(){
 const size=Math.max(.001,span),offset=camera.position.clone().sub(controls.target).divideScalar(size),pan=controls.target.clone().sub(lookAt).divideScalar(size);
 return {camera:{offset:offset.toArray(),pan:pan.toArray(),fov:camera.fov},paint:paintIsOriginal?null:paintColor,satin:state.satin,wheel:state.wheel,privacy:state.privacy,heads:state.heads,
  spin:state.spin,studioMode,autoSteer:state.autoSteer,manualSteer:state.manualSteer,doors:{...state.doors},variants:{...state.variants},materialStates:{...state.materialStates}};
}
function restorePreviewState(saved,{restoreCamera=true}={}){
 if(!saved)return false;
 state.satin=!!saved.satin;state.wheel=['Original','Diamond cut','Graphite'].includes(saved.wheel)?saved.wheel:'Original';
 state.privacy=!!saved.privacy;state.heads=!!saved.heads;state.autoSteer=!!saved.autoSteer;state.manualSteer=THREE.MathUtils.clamp(Number(saved.manualSteer)||0,-27,27);
 state.doors=Object.fromEntries(['DOOR_LEFT','DOOR_RIGHT'].map(k=>[k,saved.doors?.[k]?1:0]));
 state.materialStates={};
 for(const [id,key] of Object.entries(saved.materialStates||{})){const rec=materialRecords.get(id);if(rec&&stateChoices(rec).some(x=>x.id===key&&key.startsWith('custom:')))state.materialStates[id]=key}
 for(const variant of cfg.variants){if(variant.options.includes(saved.variants?.[variant.name]))state.variants[variant.name]=saved.variants[variant.name];applyVariant(variant.name)}
 applyPaint(saved.paint&&cfg.colors.some(c=>c.hex.toLowerCase()===saved.paint.toLowerCase())?saved.paint:null);
 applyFinish();applyWheel();applyGlass();applyHeadlights();for(const rec of materialRecords.values())refreshMaterial(rec);
 applyEnvironment(!!saved.studioMode);
 const good=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite);
 if(restoreCamera&&good(saved.camera?.offset)&&good(saved.camera?.pan)){
  const size=Math.max(.001,span),t=lookAt.clone().add(V(saved.camera.pan).multiplyScalar(size));
  flight=null;clearViewSelection();poseView({pos:t.clone().add(V(saved.camera.offset).multiplyScalar(size)),target:t,fov:THREE.MathUtils.clamp(Number(saved.camera.fov)||authorCamera.fov,10,120)},false);
 }
 state.spin=!!saved.spin&&authorCamera.autoOrbit;controls.autoRotate=state.spin;$('orbit').setAttribute('aria-pressed',String(state.spin));controlsUI();dirty=true;return true;
}
function liveCameraInfo(){
 return {distance:camera.position.distanceTo(controls.target),min:controls.minDistance,max:controls.maxDistance,elevation:90-THREE.MathUtils.radToDeg(controls.getPolarAngle()),fov:camera.fov,vehicleLength:span,reflectionSupported:!!(reflector||studioReflector)};
}
async function boot(){
 status('Opening export…',5);
 const res=await fetch('./config.json');if(!res.ok)throw new Error('config.json could not be loaded.');cfg=await res.json();
 for(const k of ['materials','lights','cameras','variants','colors'])cfg[k]??=[];cfg.roles??={};cfg.vehicleNodes??=[];cfg.environmentNodes??=[];
 authorCamera={...cameraDefaults,...cfg.authoring?.camera};authorLight={...lightDefaults,...cfg.authoring?.lighting};customer={...customerDefaults,...cfg.authoring?.customer};
 Object.assign(state,authorLight,{autoSteer:authorCamera.autoSteer});
 $('title').textContent=cfg.title||'Automotive Configurator';document.title=$('title').textContent;
 setup();status('Downloading scene and textures…',16);
 const draco=new DRACOLoader().setDecoderPath('./vendor/draco/');const loader=new GLTFLoader().setDRACOLoader(draco);
 const gltf=await loader.loadAsync(cfg.model,e=>{if(e.total)status('Downloading 3D assets…',16+Math.min(1,e.loaded/e.total)*49)});
 status('Preparing materials and lighting…',70);initModel(gltf);lighting();await environment();
 for(const rec of materialRecords.values())for(const inst of rec.instances)captureMaterialBase(inst);
 await applyMaterialOverrides(cfg.materialOverrides||{},true);wireMaterialPicker();
 views();controlsUI();wire();applyHeadlights();applyLight();
 status('Compiling shaders…',94);if(renderer.compileAsync)await renderer.compileAsync(scene,camera);
 $('status').textContent='Configure your vehicle';$('loading').hidden=true;draco.dispose();tick();
 // Minimal read-only test/diagnostic interface. No network or account access.
 window.AWGL={ready:true,renderer,scene,camera,controls,model,config:cfg,state,paints:paints.length,glasses:glasses.length,lights:lamps.length,roleObjects:roleObjects.length};
 if(authorPreview)Object.assign(window.AWGL,{rigInfo:()=>currentRig.map(s=>({...s})),updateAuthoring:liveAuthoring,materialInfo,updateMaterials:applyMaterialOverrides,previewMaterialState,capturePreviewState,restorePreviewState,textureStatus:()=>Object.fromEntries(mapErrors),pickMaterial:startMaterialPick,cancelMaterialPick:stopMaterialPick,takePickedMaterial:()=>{const id=pickedMaterial;pickedMaterial=null;return id},previewPaint:hex=>{if(!paints.length||!/^#[0-9a-fA-F]{6}$/.test(hex))return false;applyPaint(hex);controlsUI();return true},cameraTest:liveCameraTest,cameraInfo:liveCameraInfo,showCustomer:show=>document.documentElement?.classList.toggle('customer-preview',!!show)});
}
boot().catch(fail);

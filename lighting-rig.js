import * as THREE from 'three';

// Native rectangular emitters, using a finite-polygon cosine integral with
// an analytic roughness-scaled specular lobe instead of external LTC LUTs.
export const rigUniforms={awCardMap:{value:null},awCardIntensity:{value:0},awAreaShadowIndex:{value:-1}};
const chunks=THREE.ShaderChunk;
if(!chunks.lights_physical_pars_fragment.includes('awRectSpecular')){
 const src=chunks.lights_physical_pars_fragment;
 const a=src.indexOf('void RE_Direct_RectArea_Physical('),b=src.indexOf('\n#endif\nvoid RE_Direct_Physical',a);
 if(a<0||b<0)throw Error('Unsupported Three.js rectangular light shader');
 chunks.lights_physical_pars_fragment=src.slice(0,a)+`
 vec3 awTangentRef(vec3 n){ return abs(n.y)<0.9 ? vec3(0.,1.,0.) : vec3(1.,0.,0.); }
 vec3 awRectSpecular(vec3 n, vec3 v, vec3 p, float rough, vec3 rc[4]){
   vec3 r=normalize(reflect(-v,n));
   float s=1.0/max(0.035,rough*rough);
   mat3 invLobe=mat3(vec3(s,0.,0.),vec3(0.,s,0.),vec3(0.,0.,1.));
   return LTC_Evaluate(r,awTangentRef(r),p,invLobe,rc);
 }
 void RE_Direct_RectArea_Physical(const in RectAreaLight rectAreaLight,const in vec3 geometryPosition,const in vec3 geometryNormal,const in vec3 geometryViewDir,const in vec3 geometryClearcoatNormal,const in PhysicalMaterial material,inout ReflectedLight reflectedLight){
   vec3 p=rectAreaLight.position, w=rectAreaLight.halfWidth, h=rectAreaLight.halfHeight;
   vec3 rc[4]; rc[0]=p+w-h;rc[1]=p-w-h;rc[2]=p-w+h;rc[3]=p+w+h;
   vec3 n=geometryNormal,v=geometryViewDir;
   vec3 form=LTC_Evaluate(n,awTangentRef(n),geometryPosition,mat3(1.0),rc);
   float nv=clamp(dot(n,v),0.,1.);
   vec3 fresnel=mix(material.specularColor,vec3(material.specularF90),pow(1.-nv,5.));
   reflectedLight.directDiffuse+=rectAreaLight.color*material.diffuseColor*form;
   if(form.x>0.000001){
     reflectedLight.directSpecular+=rectAreaLight.color*fresnel*awRectSpecular(n,v,geometryPosition,material.roughness,rc);
     #ifdef USE_CLEARCOAT
       float cnv=clamp(dot(geometryClearcoatNormal,v),0.,1.);
       clearcoatSpecularDirect+=rectAreaLight.color*mix(vec3(0.04),vec3(1.),pow(1.-cnv,5.))*awRectSpecular(geometryClearcoatNormal,v,geometryPosition,material.clearcoatRoughness,rc);
     #endif
   }
 }
 `+src.slice(b);
 chunks.envmap_physical_pars_fragment='uniform sampler2D awCardMap; uniform float awCardIntensity;\n'+chunks.envmap_physical_pars_fragment.replace('return envMapColor.rgb * envMapIntensity;','return envMapColor.rgb * envMapIntensity + (awCardIntensity > 0.0 ? textureCubeUV(awCardMap,reflectVec,roughness).rgb * awCardIntensity : vec3(0.0));');
 chunks.lights_pars_begin='uniform float awAreaShadowIndex;\n'+chunks.lights_pars_begin;
 chunks.lights_fragment_begin=chunks.lights_fragment_begin.replace('rectAreaLight = rectAreaLights[ i ];',`rectAreaLight = rectAreaLights[ i ];
 #if defined(USE_SHADOWMAP) && NUM_SPOT_LIGHT_SHADOWS > 0
 if(float(UNROLLED_LOOP_INDEX)==awAreaShadowIndex && receiveShadow){
   SpotLightShadow awSh=spotLightShadows[0];
   rectAreaLight.color*=getShadow(spotShadowMap[0],awSh.shadowMapSize,awSh.shadowIntensity,awSh.shadowBias,awSh.shadowRadius,vSpotLightCoord[0]);
 }
 #endif`);
}
export function installRigMaterial(m){
 if(!m?.isMeshStandardMaterial||m.userData.awRigShader)return;
 const hook=m.onBeforeCompile, key=m.customProgramCacheKey;
 m.onBeforeCompile=function(shader,renderer){hook.call(this,shader,renderer);Object.assign(shader.uniforms,rigUniforms)};
 const oldKey=key.call(m);m.customProgramCacheKey=()=>oldKey+'|awgl-rect-cards-v1';
 m.userData.awRigShader=true;m.needsUpdate=true;
}
const D=180/Math.PI,R=Math.PI/180;
export function aimRotation(p,target){
 const pos=new THREE.Vector3(...p),to=new THREE.Vector3(...target);
 if(pos.distanceToSquared(to)<.000001)return [0,0,0];
 const q=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(pos,to,new THREE.Vector3(0,1,0)));
 return new THREE.Euler().setFromQuaternion(q,'XYZ').toArray().slice(0,3).map(x=>x*D);
}
export function normalizedSource(s){
 const rotation=s.rotation||(s.quaternion?new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...s.quaternion),'XYZ').toArray().slice(0,3).map(x=>x*D):aimRotation(s.position,s.position.map((x,i)=>x+(s.direction||[0,-1,0])[i])));
 const color=typeof s.color==='string'?s.color:'#'+new THREE.Color().setRGB(...(s.color||[1,1,1])).getHexString();
 return {...s,id:s.id||(s.type==='CARD'?'card:':'light:')+s.name,rotation,color,enabled:s.enabled!==false,shadow:!!s.shadow,width:s.width??s.size??1,height:s.height??(s.shape==='RECTANGLE'?s.sizeY:s.size)??1,spotAngle:s.spotAngle??Math.PI/3,spotBlend:s.spotBlend??.65};
}
export function rotationOf(s){return new THREE.Euler(...s.rotation.map(x=>x*R),'XYZ')}
export function makeSource(type,target,span){
 const p=target.clone().add(new THREE.Vector3(-span*.8,span*.85,span*.65)).toArray();
 return {type,name:type==='CARD'?'Reflection card':type==='AREA'?'Area light':type==='SUN'?'Sun':type==='POINT'?'Point light':'Spot light',position:p,rotation:aimRotation(p,target.toArray()),enabled:true,shadow:type!=='CARD',power:type==='CARD'?3:type==='SUN'?2:500,color:'#FFFFFF',width:span*.8,height:span*.35,spotAngle:Math.PI/3,spotBlend:.65};
}
export function effectiveRig(cfg,mode,target,span){
 const src=[...(cfg.lights||[]),...(cfg.cards||[])].map(normalizedSource);
 const output=src.map(s=>({...s,source:true})); // Blender is the only authored source.
 if(mode!=='MANUAL'){
  if(!output.some(s=>s.type!=='CARD'&&!['HEADLIGHT','TAILLIGHT'].includes(s.role))){
   for(const [id,name,offset,power,color] of [['key','Automatic key',[-1,1.6,-1],2.3,'#FFF5E6'],['fill','Automatic fill',[1,.8,1],1,'#C9E6FF']]){
    const p=target.clone().add(new THREE.Vector3(...offset).multiplyScalar(span)).toArray();
    output.push({...makeSource('SUN',target,span),id:'auto:'+id,name,power,color,position:p,rotation:aimRotation(p,target.toArray()),shadow:id==='key',automatic:true});
   }
  }
  if(!output.some(s=>s.type==='CARD')){
   // Independent automatic softboxes only when there are no authored rectangles.
   // Every explicit AREA already has its own physically shaped specular response.
   const area=output.some(s=>s.type==='AREA'&&!['HEADLIGHT','TAILLIGHT'].includes(s.role));
   if(!area) for(const [id,name,offset,w,h,power,color] of [['top','Automatic overhead',[0,.9,0],1.5,.5,3.2,'#FFF5E9'],['left','Automatic left strip',[-.9,.5,0],1.7,.5,2.4,'#E5F3FF'],['right','Automatic right strip',[.9,.6,.2],1.4,.42,2.4,'#FFF0E4']]){
    const p=target.clone().add(new THREE.Vector3(...offset).multiplyScalar(span)).toArray();output.push({...makeSource('CARD',target,span),id:'auto:'+id,name,position:p,rotation:aimRotation(p,target.toArray()),width:w*span,height:h*span,power,color,automatic:true});
   }
  }
 }
 return output;
}

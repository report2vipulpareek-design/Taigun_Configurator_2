import * as THREE from 'three';
let flakeVolume;
function volume(){
 if(flakeVolume)return flakeVolume;
 // The 64³ texture encodes random micro-flake orientations and stable density
 // ranks. Mipmapping limits sparkle aliasing as the camera moves away.
 const n=64, data=new Uint8Array(n*n*n*4);let seed=874513;
 const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 for(let i=0;i<data.length;i+=4){const z=2*rng()-1,r=Math.sqrt(1-z*z),a=rng()*Math.PI*2;data[i]=Math.round(127.5*(1+r*Math.cos(a)));data[i+1]=Math.round(127.5*(1+r*Math.sin(a)));data[i+2]=Math.round(127.5*(1+z));data[i+3]=Math.floor(rng()*256)}
 flakeVolume=new THREE.Data3DTexture(data,n,n,n);flakeVolume.format=THREE.RGBAFormat;flakeVolume.type=THREE.UnsignedByteType;
 flakeVolume.wrapS=flakeVolume.wrapT=flakeVolume.wrapR=THREE.RepeatWrapping;flakeVolume.minFilter=THREE.LinearMipmapLinearFilter;flakeVolume.magFilter=THREE.LinearFilter;flakeVolume.generateMipmaps=true;flakeVolume.needsUpdate=true;return flakeVolume;
}
export function physical(source){
 if(source.isMeshPhysicalMaterial)return source;
 const m=new THREE.MeshPhysicalMaterial();
 if(source.isMeshStandardMaterial){THREE.MeshStandardMaterial.prototype.copy.call(m,source);m.defines={STANDARD:'',PHYSICAL:''};}
 else {m.name=source.name;m.color.copy(source.color??new THREE.Color(0x888888));m.map=source.map??null;}
 return m;
}
export function paintMaterial(source,s){
 const m=physical(source);m.name=source.name;m.color.set(s.color||'#c59a2e');m.metalness=s.metallic??.69;m.roughness=s.roughness??.245;
 m.clearcoat=s.clearcoat??1;m.clearcoatRoughness=s.coatRoughness??.069;m.envMapIntensity=1.08;
 // Preserve actual glTF base and normal maps, but make the explicit metallic
 // paint preset values authoritative instead of multiplying arbitrary maps.
 m.metalnessMap=null;m.roughnessMap=null;
 const uniform={value:new THREE.Vector3(Math.max(.05,s.flakeSize??.55),THREE.MathUtils.clamp((s.density??8)/100,0,1),s.bump??.5)};
 m.onBeforeCompile=shader=>{
  shader.uniforms.awFlake=uniform;shader.uniforms.awVolume={value:volume()};
  shader.vertexShader='uniform vec3 awFlake; varying vec3 awCoord; varying vec3 awX; varying vec3 awY;\n'+shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n awCoord=position/(0.144*awFlake.x);awX=normalize(normalMatrix[0]);awY=normalize(normalMatrix[1]);');
  shader.fragmentShader='uniform vec3 awFlake;uniform highp sampler3D awVolume;varying vec3 awCoord;varying vec3 awX;varying vec3 awY;\n'+shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
    vec4 awG=texture(awVolume,awCoord);
    float awFoot=max(length(dFdx(awCoord)),length(dFdy(awCoord)))*64.0;
    float awDetail=1.0-smoothstep(1.2,4.5,awFoot);
    float awCoverage=(1.0-smoothstep(awFlake.y-.015,awFlake.y+.015,awG.a))*awDetail;
    vec3 awTilt=mat3(awX,awY,cross(awX,awY))*(awG.rgb*2.0-1.0);
    normal=normalize(normal+awTilt*(.035+.18*awCoverage)*awFlake.z*awDetail);
    roughnessFactor=clamp(roughnessFactor-awCoverage*.07,0.,1.);
    diffuseColor.rgb*=1.0+awCoverage*.11;
  `);
 };
 m.customProgramCacheKey=()=> 'awgl-native-flakes-1';m.userData.flake=uniform;m.needsUpdate=true;return m;
}
export function glassMaterial(source,s){
 const m=new THREE.MeshPhysicalMaterial({name:source.name,color:s.color||'#91a9b5',metalness:0,roughness:s.roughness??.023,ior:1.48,transparent:true,opacity:s.opacity??.075,transmission:0,thickness:0,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,envMapIntensity:1.1});
 const f0=s.role==='GLASS_RED'?.045:.085,edge=s.role==='GLASS_RED'?.62:.82;
 const fresnel={value:f0};m.userData.awGlassF0=fresnel;m.userData.awGlassBaseF0=f0;
 m.onBeforeCompile=shader=>{
  shader.uniforms.awF0=fresnel;shader.uniforms.awEdge={value:edge};
  shader.fragmentShader='uniform float awF0;uniform float awEdge;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`vec3 av=normalize(vViewPosition);vec3 an=normalize(normal);
   float af=mix(awF0,awEdge,pow(1.0-clamp(abs(dot(an,av)),0.0,1.0),5.0));
   float tint=clamp(diffuseColor.a,0.,.95);float alpha=af+(1.-af)*tint;vec3 refl=vec3(0.);
   #ifdef USE_ENVMAP
    refl=getIBLRadiance(av,an,.072);
   #endif
   outgoingLight=(refl*af+diffuseColor.rgb*tint*(1.-af)+reflectedLight.directSpecular*.10)/max(alpha,.001);
   diffuseColor.a=alpha;
   #include <opaque_fragment>`);
 };
 m.customProgramCacheKey=()=> 'awgl-clear-sheet-1';m.needsUpdate=true;return m;
}
export function lowBeamCookie(){
 const n=128,data=new Uint8Array(n*n*4),smooth=THREE.MathUtils.smoothstep;
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const u=(x+.5)/n*2-1,v=(y+.5)/n*2-1;
  const cutoff=.16+.055*(1-smooth(u,-.23,.18));
  const core=Math.exp(-Math.pow(u/.44,2)-Math.pow((v-.1)/.31,2));
  const spread=Math.exp(-Math.pow(u/.71,4)-Math.pow((v+.1)/.55,2));
  const a=(1-smooth(v,cutoff-.012,cutoff+.035))*smooth(v,-.96,-.43)*(1-smooth(Math.abs(u),.78,.99))*(.72*core+.28*spread);
  const i=(y*n+x)*4;data[i]=data[i+1]=data[i+2]=Math.round(255*a);data[i+3]=255;
 }
 const t=new THREE.DataTexture(data,n,n);t.needsUpdate=true;t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;return t;
}

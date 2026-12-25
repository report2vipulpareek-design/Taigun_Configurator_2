import * as THREE from 'three';
import {Reflector} from 'three/addons/objects/Reflector.js';
// A single mip-filtered mirrored view; fades naturally at the physical floor edge.
// This is a planar reflection approximation, not Cycles ray tracing.
export function floorReflection(w,h,position,strength=.34){
 const size=window.innerWidth<800?512:1024;
 const shader={
  name:'AWGLFloorReflection',
  uniforms:{color:{value:new THREE.Color(0xffffff)},tDiffuse:{value:null},textureMatrix:{value:null},strength:{value:strength},blur:{value:3.5}},
  vertexShader:`
   uniform mat4 textureMatrix; varying vec4 vReflect; varying vec3 vWorld; varying vec2 vUV;
   void main(){vReflect=textureMatrix*vec4(position,1.0);vWorld=(modelMatrix*vec4(position,1.0)).xyz;vUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}
  `,
  fragmentShader:`
   uniform sampler2D tDiffuse;uniform vec3 color;uniform float strength;uniform float blur;
   varying vec4 vReflect;varying vec3 vWorld;varying vec2 vUV;
   void main(){
    vec2 uv=vReflect.xy/vReflect.w;
    if(uv.x<0.0||uv.x>1.0||uv.y<0.0||uv.y>1.0)discard;
    vec3 viewDir=normalize(cameraPosition-vWorld);
    float fresnel=pow(1.0-clamp(viewDir.y,0.0,1.0),3.0);
    float lod=clamp(log2(max(blur,1.0))-.55,0.,3.5);
    vec3 refl=textureLod(tDiffuse,uv,lod).rgb;
    vec2 edge=abs(vUV-.5)*2.;
    float fade=1.-smoothstep(.78,.995,max(edge.x,edge.y));
    gl_FragColor=vec4(refl*color,strength*(.24+.76*fresnel)*fade);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
 };
 const r=new Reflector(new THREE.PlaneGeometry(w,h),{textureWidth:size,textureHeight:size,clipBias:.002,color:0xdce3e8,shader,multisample:0});
 r.getRenderTarget().texture.generateMipmaps=true;r.getRenderTarget().texture.minFilter=THREE.LinearMipmapLinearFilter;
 r.rotation.x=-Math.PI/2;r.position.copy(position);r.material.transparent=true;r.material.depthWrite=false;r.renderOrder=-.8;r.name='Planar floor reflection';return r;
}

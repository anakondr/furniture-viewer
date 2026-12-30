import {settings,checkSawSizes,checkMargins,sawCuts,drawCuts} from './manufacturing.mjs?v=storage-197';
import * as THREE from 'three';
import {CameraPreferences} from './camera.js?v=layout-106';
import {VisibilityPreferences,visibilityRows} from './visibility.js?v=layout-105';
import {OrbitControls} from './vendor/OrbitControls.js';
import {ScrewOverlay} from './joinery.js?v=supports-192';
import {renderMaterials} from './materials.js?v=support-178';
const $ = id => document.getElementById(id);
const status = message => { $('status').textContent=message; $('status').classList.remove('error'); };
const fail = error => {console.error(error); status(error.message); $('status').classList.add('error');};
async function json(url){const r=await fetch(url,{cache:'no-cache'});if(!r.ok)throw Error(`Cannot load ${url}: ${r.status}`);return r.json();}
let project, projectBase;
function assetUrl(path) {
 const url = new URL(path, projectBase);
 url.searchParams.set('snapshot', manifest.modelSha256 + '-' + manifest.built);
 return url.href;
}
const cached=new Map();
function data(url){url=assetUrl(url);if(!cached.has(url))cached.set(url,json(url).catch(e=>{cached.delete(url);throw e;}));return cached.get(url);}
const renderer=new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
renderer.outputColorSpace=THREE.SRGBColorSpace;
$('canvas').append(renderer.domElement);
const scene=new THREE.Scene();scene.background=new THREE.Color('#f4f1eb');
scene.add(new THREE.HemisphereLight(0xffffff,0xaaa69f,2));
const light=new THREE.DirectionalLight(0xffffff,2);light.position.set(1,2,3);scene.add(light);
const perspectiveCamera=new THREE.PerspectiveCamera(35,1,.1,100000);
const orthographicCamera=new THREE.OrthographicCamera(-1,1,1,-1,.1,100000);
let camera=perspectiveCamera;
let viewMode='isometric',viewHeight=2;
function selectCamera(){camera=viewMode==='isometric'?perspectiveCamera:orthographicCamera;}
camera.up.set(0,1,0);
let controls=new OrbitControls(camera,renderer.domElement);
function configureControls(){
 const target=controls.target.clone();controls.dispose();controls=new OrbitControls(camera,renderer.domElement);
 controls.target.copy(target);controls.enableDamping=true;controls.zoomToCursor=true;
 controls.enableRotate=viewMode==='isometric';controls.mouseButtons.LEFT=controls.enableRotate?THREE.MOUSE.ROTATE:THREE.MOUSE.PAN;
 controls.addEventListener('end',()=>{if(isAssemblyTab(tab)&&objects.size)savePreviewCamera();});
 controls.update();
 document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===viewMode)));
}
configureControls();
const assembly=new THREE.Group(), fileGroup=new THREE.Group();scene.add(assembly,fileGroup);fileGroup.visible=false;
let tab=null, source=null, manifest, rows=[], objects=new Map(), values=[], collapsed=new Set(), visibility=new Map(), sourceRequest=0, fileRequest=0, selectedFile=null;
let visibilityPreferences, cameraPreferences, previewCameras, previewAssembly;
window.addEventListener('pagehide',()=>{if(isAssemblyTab(tab)&&objects.size)savePreviewCamera();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&isAssemblyTab(tab)&&objects.size)savePreviewCamera();});
function isAssemblyTab(name){return project?.scenes.some(scene=>scene.id===name);}
const groupsByScene=new Map();
function sceneGroups(id) {return groupsByScene.get(id)||[];}
function inAssembly(id) {
 if(id==='/clamp-reference'||id.startsWith('/clamp-reference/'))return previewAssembly==='clamps';
 return sceneGroups(previewAssembly).some(group=>group.roots.some(root=>id===root||id.startsWith(root+'/')));
}
function isReference(id) {
 if(manifest.wallFit && id==='/wall')return true;
 const root=manifest.reference?.root;
 return root && (id===root || id.startsWith(root+'/'));
}
function sceneStatus() {
 const count = rows.filter(row=>!row.group && inAssembly(row.id) && !isReference(row.id)).length;
 status(source ? (source==='python'?'Python':source.toUpperCase())+' · '+count+' part instances'+(manifest.reference?' · '+manifest.reference.name+' (reference)':'')+' · Millimetres' : 'Loading assembly…');
}
function savePreviewCamera(){previewCameras.set(tab,{position:camera.position.toArray(),target:controls.target.toArray(),up:camera.up.toArray(),near:camera.near,far:camera.far,zoom:camera.zoom,viewMode,viewHeight});cameraPreferences.save(previewCameras);}
function restorePreviewCamera(){const saved=previewCameras.get(tab);if(!saved){viewMode='isometric';fit(assembly);return;}viewMode=saved.viewMode;selectCamera();viewHeight=saved.viewHeight;camera.position.fromArray(saved.position);camera.up.fromArray(saved.up);camera.zoom=saved.zoom;camera.near=saved.near;camera.far=saved.far;controls.target.fromArray(saved.target);resize();configureControls();}
const geometryCache=new Map(),ghostGeometryCache=new Map();
const walnutEnabled={value:0},finishEnabled={value:0},joineryEnabled={value:0};
let screws;
function colorAttribute(bytes){
 const a=new Float32Array(bytes.length);const c=new THREE.Color();
 for(let i=0;i<bytes.length;i+=3){c.setRGB(bytes[i]/255,bytes[i+1]/255,bytes[i+2]/255,THREE.SRGBColorSpace);a.set([c.r,c.g,c.b],i);}
 return new THREE.BufferAttribute(a,3);
}
// Unroll a veneer along its centreline so the grain crosses both tangents
// continuously. Left and right have opposite local X directions.
function veneerGeometry(g,mask,finish){
 const {tangent,outerRadius:r}=finish.veneer,mid=r-finish.thickness/2;
 const p=g.getAttribute('position'),uv=new Float32Array(2*p.count);
 for(let i=0;i<p.count;i++){
  const x=Math.abs(p.getX(i)),y=p.getY(i);
  const distance=x<=tangent?x:y>=r?tangent+mid*Math.PI/2+y-r:tangent+mid*Math.atan2(x-tangent,r-y);
  uv[2*i]=distance;uv[2*i+1]=p.getZ(i);
 }
 g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
 mask.fill(3);
}
function geometries(payload,url,timber){
 const result={};
 if(payload.positions?.length){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(payload.positions,3));g.setAttribute('color',colorAttribute(payload.colors));if(payload.normals)g.setAttribute('normal',new THREE.Float32BufferAttribute(payload.normals,3));else g.computeVertexNormals();const marker=manifest.walnutColor||[89,82,53],oak=manifest.oakColor||[241,229,172],isOak=(manifest.oakMeshes||[]).includes(url);const ply=manifest.plywoodColor;const mask=new Float32Array(payload.colors.length/3);for(let i=0;i<mask.length;i++)mask[i]=marker.every((v,c)=>Math.abs(payload.colors[i*3+c]-v)<=1)?1:(isOak&&oak.every((v,c)=>Math.abs(payload.colors[i*3+c]-v)<=1)?2:(ply&&ply.every((v,c)=>Math.abs(payload.colors[i*3+c]-v)<=1)?4:0));g.setAttribute('walnutMask',new THREE.BufferAttribute(mask,1));
 const finish=manifest.finishMeshes?.[url],fm=new Float32Array(mask.length).fill(-1),fc=new Float32Array(payload.colors.length),colour=new THREE.Color();
 if(timber||finish?.plank)mask.fill(4);
 if(finish?.veneer)veneerGeometry(g,mask,finish);
 if(finish)for(let i=0;i<mask.length;i+=3){const zs=[payload.positions[i*3+2],payload.positions[(i+1)*3+2],payload.positions[(i+2)*3+2]];const side=zs.every(z=>Math.abs(z-finish.thickness)<1e-5)?'A':zs.every(z=>Math.abs(z)<1e-5)?'B':null;const value=side?finish[side]:(finish.A||finish.B);const paint=value?.split('|')[0];const state=!value?0:paint==='pu'?1:2;if(state===2)colour.set(paint);for(let j=0;j<3;j++){fm[i+j]=state;if(state===2)fc.set([colour.r,colour.g,colour.b],(i+j)*3);}}
 g.setAttribute('finishMask',new THREE.BufferAttribute(fm,1));g.setAttribute('finishColour',new THREE.BufferAttribute(fc,3));result.surface=g;}
 if(payload.lines?.length){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(payload.lines,3));g.setAttribute('color',colorAttribute(payload.lineColors));result.edges=g;}
 return result;
}
function ghostGeometries(gs,url,timber){
 if(ghostGeometryCache.has(url))return ghostGeometryCache.get(url);
 const result={...gs};
 const fade=timber ? .24 : .65;
 if(gs.surface){const g=gs.surface.clone(),c=g.getAttribute('color');for(let i=0;i<c.array.length;i++)c.array[i]=c.array[i]*(1-fade)+fade;
 g.getAttribute('walnutMask').array.fill(0);g.getAttribute('finishMask').array.fill(-1);result.surface=g;}
 if(gs.edges){const lines=new THREE.LineSegments(gs.edges.clone());lines.computeLineDistances();result.edges=lines.geometry;lines.material.dispose();}
 ghostGeometryCache.set(url,result);return result;
}
async function mesh(url,ghost=false,fullColourGhost=false,reference=false){
 const timber=reference && manifest.reference?.material==='pine';
 if(!geometryCache.has(url))geometryCache.set(url,data(url).then(payload=>geometries(payload,url,timber)));
 const base=await geometryCache.get(url),gs=ghost?ghostGeometries(base,url,timber):base;
 const group=new THREE.Group();
 // A slope-based depth bias can move the thin skin behind the plywood edges.
 if(gs.surface)group.add(new THREE.Mesh(gs.surface,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.8,metalness:0,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:manifest.finishMeshes?.[url]?.veneer?0:1,polygonOffsetUnits:1})));
 if(gs.edges){const lines=new THREE.LineSegments(gs.edges,ghost?new THREE.LineDashedMaterial({color:timber?0x8b603e:0x9baaa3,dashSize:6,gapSize:4}):new THREE.LineBasicMaterial({vertexColors:true}));group.add(lines);}
 if(fullColourGhost||timber)for(const child of group.children)if(child.isMesh)child.userData.ghostAppearances={preview:gs.surface,colour:base.surface};
 group.traverse(o=>{if(o.material)prepareTransparency(o.material);});
 return group;
}
function clear(group){for(const child of [...group.children]){child.traverse(o=>o.material?.dispose());group.remove(child);}}
function fit(group=tab==='files'?fileGroup:assembly){
 const box=new THREE.Box3();group.updateMatrixWorld(true);
 if(group===assembly){for(const [id,obj] of objects)if(inAssembly(id)&&obj.visible)box.expandByObject(obj);}else box.setFromObject(group);
 if(box.isEmpty())return;selectCamera();
 const center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3()),radius=size.length()/2;
 const assemblyView=group===assembly && (manifest.view || manifest.reference?.view);
 const perspective=assemblyView || [1,.65,1];
 const direction=new THREE.Vector3(...({isometric:perspective,front:[0,0,1],side:[1,0,0],top:[0,1,0]}[viewMode])).normalize();
 camera.up.set(...(viewMode==='top'?[0,0,-1]:[0,1,0]));
 const right=new THREE.Vector3().crossVectors(camera.up,direction).normalize(),up=new THREE.Vector3().crossVectors(direction,right);
 const rect=$('canvas').getBoundingClientRect(),aspect=rect.width/rect.height||1;
 let width=0,height=0,frameDistance=0;
 const tangent=Math.tan(THREE.MathUtils.degToRad(perspectiveCamera.fov/2));
 for(const x of [-.5,.5])for(const y of [-.5,.5])for(const z of [-.5,.5]){
  const corner=new THREE.Vector3(size.x*x,size.y*y,size.z*z);
  const dx=Math.abs(corner.dot(right)),dy=Math.abs(corner.dot(up));
  width=Math.max(width,2*dx);height=Math.max(height,2*dy);
  // Allow for foreshortening and leave space for the toolbar above the frame.
  frameDistance=Math.max(frameDistance,corner.dot(direction)+Math.max(dx*1.14/aspect,dy*1.3)/tangent);
 }
 viewHeight=Math.max(height,width/aspect,1)*1.18;camera.zoom=1;
 const distance=!camera.isPerspectiveCamera?Math.max(radius*3,100):assemblyView?frameDistance:
  radius/Math.sin(THREE.MathUtils.degToRad(camera.fov/2))/Math.min(1,aspect)*1.12;
 controls.target.copy(center);camera.position.copy(center).addScaledVector(direction,distance);
 camera.near=Math.max(.01,radius/1000);camera.far=Math.max(10000,distance*20);resize();configureControls();
}
// Peel the nearest surface exactly, then blend the remaining transparent layers.
// No random pixel discard and no whole-object depth ordering are involved.
const transparencyPass={value:0}, transparencyDistance={value:1},transparencyRange={value:new THREE.Vector2()},transparencyOrthographic={value:0};
const accumulation=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,depthBuffer:false});
const revealage=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,depthBuffer:false});
const frontSurface=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType});
frontSurface.depthTexture=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);
const frontDepth={value:null}, transparencySize={value:new THREE.Vector2(1,1)};
const compositeScene=new THREE.Scene();
const compositeCamera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
const compositeMaterial=new THREE.ShaderMaterial({
 uniforms:{frontSurface:{value:frontSurface.texture},accumulation:{value:accumulation.texture},revealage:{value:revealage.texture},background:{value:scene.background.clone()}},
 vertexShader:'varying vec2 uvScreen; void main(){uvScreen=uv;gl_Position=vec4(position.xy,0.,1.);}',
 fragmentShader:`uniform sampler2D frontSurface;uniform sampler2D accumulation;uniform sampler2D revealage;uniform vec3 background;varying vec2 uvScreen;
 void main(){vec4 a=texture2D(accumulation,uvScreen);float r=clamp(texture2D(revealage,uvScreen).r,0.,1.);
 vec3 colour=a.rgb/max(a.a,0.00001);vec4 front=texture2D(frontSurface,uvScreen);gl_FragColor=vec4(mix(mix(colour,background,r),front.rgb,front.a),1.);
 #include <colorspace_fragment>
 }`,depthTest:false,depthWrite:false});
compositeScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2,2),compositeMaterial));
function prepareTransparency(material){
 material.forceSinglePass=true;
 material.onBeforeCompile=shader=>{
  if(material.isMeshStandardMaterial){
   shader.uniforms.walnutEnabled=walnutEnabled;shader.uniforms.finishEnabled=finishEnabled;
   shader.vertexShader='attribute float finishMask;attribute vec3 finishColour;varying float finishFace;varying vec3 finishTint;attribute float walnutMask;varying float walnutFace;varying vec3 walnutPosition;varying vec3 walnutNormal;\n'+shader.vertexShader;
   shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
    finishFace=finishMask;finishTint=finishColour;walnutFace=walnutMask;walnutPosition=position;walnutNormal=normal;
    if(walnutMask>2.5&&walnutMask<3.5){walnutFace=1.;walnutPosition=vec3(uv,0.);walnutNormal=vec3(0.,0.,1.);}`);
   shader.fragmentShader=`uniform float finishEnabled;varying float finishFace;varying vec3 finishTint;uniform float walnutEnabled;varying float walnutFace;varying vec3 walnutPosition;varying vec3 walnutNormal;
    float walnutHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float walnutNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(walnutHash(i),walnutHash(i+vec2(1,0)),f.x),mix(walnutHash(i+vec2(0,1)),walnutHash(i+vec2(1,1)),f.x),f.y);}
    float walnutFbm(vec2 p){return .57*walnutNoise(p)+.28*walnutNoise(p*2.03)+.15*walnutNoise(p*4.09);}
    vec3 walnutColour(vec3 p,vec3 n){
     vec2 uv=abs(n.z)>.5?p.xy:(abs(n.y)>.5?p.xz:p.yz);
     float warp=walnutFbm(vec2(uv.x*.004,uv.y*.015));
     float crown=pow(sin(uv.x*.0025+warp*.65),2.0)*22.0;
     float across=uv.y+crown+warp*12.0;
     float broad=walnutFbm(vec2(uv.x*.008,across*.055));
     float phase=across*.85+walnutNoise(uv*vec2(.01,.09))*3.0;
     float rings=.5+.5*sin(phase);
     float grain=pow(rings,12.0)*(1.0-smoothstep(.6,2.0,fwidth(phase)));
     float fibres=walnutNoise(vec2(uv.x*.035,across*2.5));
     float tone=clamp(.35+.5*broad+.12*fibres-.25*grain,0.0,1.0);
     return mix(vec3(.055,.021,.009),vec3(.29,.145,.065),tone);
    }
    vec3 oakColour(vec3 p,vec3 n){
     vec2 uv=abs(n.z)>.5?p.xy:(abs(n.y)>.5?p.xz:p.yz);
     float warp=walnutFbm(uv*vec2(.005,.02));
     float across=uv.y+warp*10.0+pow(sin(uv.x*.003),2.0)*16.0;
     float phase=across*.6+walnutNoise(uv*vec2(.009,.07))*2.5;
     float pores=pow(.5+.5*sin(phase),18.0)*(1.0-smoothstep(.7,2.0,fwidth(phase)));
     float rays=smoothstep(.83,.98,walnutNoise(uv*vec2(.15,.018)))*.13;
     float tone=clamp(.48+.35*walnutFbm(vec2(uv.x*.014,across*.15))-.23*pores+rays,0.,1.);
     return mix(vec3(.23,.12,.047),vec3(.65,.45,.23),tone);
    }
   `+shader.fragmentShader;
   shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif(walnutEnabled>.5&&walnutFace>3.5){vec2 p=abs(walnutNormal.y)>.5?walnutPosition.xz:walnutPosition.xy;float grain=walnutFbm(vec2(p.x*.012,p.y*.24+walnutNoise(p*.013)*2.5));diffuseColor.rgb*=.79+.4*grain;}else if(walnutEnabled>.5&&walnutFace>.99){diffuseColor.rgb=walnutFace>1.5?oakColour(walnutPosition,normalize(walnutNormal)):walnutColour(walnutPosition,normalize(walnutNormal));}\nif(finishEnabled>.5&&finishFace>-.5){if(finishFace<.5)diffuseColor.rgb=vec3(.0284,.2159,.8469);else if(finishFace>1.5)diffuseColor.rgb=finishTint;}');
   shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif(walnutEnabled>.5&&walnutFace>.99){roughnessFactor=(walnutFace>1.5?.62:.48)+.12*walnutNoise(walnutPosition.xy*vec2(.02,.8));}\nif(finishEnabled>.5&&finishFace>-.5){roughnessFactor=finishFace>.5?.25:.9;}');
  }
  shader.uniforms.joineryEnabled=joineryEnabled;
  // Blend the lit Preview colour into a neutral grey before display conversion.
  // Screws are drawn separately, so their size colours stay fully saturated.
  const joineryGrey=material.isMeshStandardMaterial
    ? 'vec3(.81) * (.86 + .18 * dot(normal,normalize(vec3(.4,.7,1.))))'
    : 'vec3(.38)';
  shader.fragmentShader='uniform float joineryEnabled;\n'+shader.fragmentShader.replace(
   '#include <colorspace_fragment>',
   `if(joineryEnabled>.5)gl_FragColor.rgb=mix(${joineryGrey},gl_FragColor.rgb,.5);\n#include <colorspace_fragment>`);
  shader.uniforms.transparencyPass=transparencyPass;
  shader.uniforms.transparencyDistance=transparencyDistance;shader.uniforms.transparencyRange=transparencyRange;shader.uniforms.transparencyOrthographic=transparencyOrthographic;
  shader.uniforms.frontDepth=frontDepth;shader.uniforms.transparencySize=transparencySize;
  shader.fragmentShader='uniform sampler2D frontDepth;uniform vec2 transparencySize;uniform int transparencyPass;uniform float transparencyDistance;uniform vec2 transparencyRange;uniform float transparencyOrthographic;\n'+shader.fragmentShader;
  const end=shader.fragmentShader.lastIndexOf('}');
  shader.fragmentShader=shader.fragmentShader.slice(0,end)+`
   if(transparencyPass==1||transparencyPass==2){
    float nearest=texture2D(frontDepth,gl_FragCoord.xy/transparencySize).r;
    if(gl_FragCoord.z<=nearest+0.0000001)discard;
   }
   if(transparencyPass==3){gl_FragColor.a=opacity;}
   else if(transparencyPass==1){
    float alpha=opacity;
    float depth=transparencyOrthographic>.5?mix(transparencyRange.x,transparencyRange.y,gl_FragCoord.z):1.0/gl_FragCoord.w;
    float weight=clamp(pow(transparencyDistance/max(depth,0.001),4.0),0.01,100.0);
    gl_FragColor=vec4(gl_FragColor.rgb*alpha,alpha)*weight;
   }else if(transparencyPass==2){gl_FragColor=vec4(opacity);}
  `+shader.fragmentShader.slice(end);
 };
 material.customProgramCacheKey=()=> 'furniture-wood-transparency-v4';
}
function opacity(material,value){
 material.opacity=value;
 material.alphaHash=false;
 material.transparent=value<1;
 material.depthWrite=value>=1;
}
function renderView(){
 // Preserve sub-millimetre depth precision as the camera moves around the desk.
 if(camera.isPerspectiveCamera){
  const near=Math.max(.01,Math.min(100,camera.position.distanceTo(controls.target)/60));
  if(Math.abs(near-camera.near)>1e-5){camera.near=near;camera.updateProjectionMatrix();}
 }
 const active=tab==='files'?fileGroup:assembly;
 const translucent=(tab==='files'?+$('file-alpha').value:+$('alpha').value)<1;
 const materials=[];active.traverse(o=>{if(o.material)materials.push(o.material);});
 if(!translucent){
  transparencyPass.value=0;
  for(const m of materials){m.blending=THREE.NormalBlending;m.transparent=false;m.depthWrite=true;}
  renderer.render(scene,camera);return;
 }
 const size=renderer.getDrawingBufferSize(new THREE.Vector2());
 if(accumulation.width!==size.x||accumulation.height!==size.y){accumulation.setSize(size.x,size.y);revealage.setSize(size.x,size.y);frontSurface.setSize(size.x,size.y);}
 transparencyDistance.value=camera.position.distanceTo(controls.target);transparencyRange.value.set(camera.near,camera.far);transparencyOrthographic.value=camera.isOrthographicCamera?1:0;
 const background=scene.background;scene.background=null;
 transparencySize.value.copy(size);
 // Do not sample a depth texture while it is attached to the drawing target.
 frontDepth.value=null;
 for(const m of materials){m.transparent=false;m.depthWrite=true;m.blending=THREE.NoBlending;}
 transparencyPass.value=3;renderer.setRenderTarget(frontSurface);renderer.setClearColor(0x000000,0);renderer.clear();renderer.render(scene,camera);
 frontDepth.value=frontSurface.depthTexture;
 for(const m of materials){m.transparent=true;m.depthWrite=false;m.blending=THREE.CustomBlending;m.blendEquation=THREE.AddEquation;m.blendSrc=THREE.OneFactor;m.blendDst=THREE.OneFactor;}
 transparencyPass.value=1;renderer.setRenderTarget(accumulation);renderer.setClearColor(0x000000,0);renderer.clear();renderer.render(scene,camera);
 for(const m of materials){m.blendSrc=THREE.ZeroFactor;m.blendDst=THREE.OneMinusSrcAlphaFactor;}
 transparencyPass.value=2;renderer.setRenderTarget(revealage);renderer.setClearColor(0xffffff,1);renderer.clear();renderer.render(scene,camera);
 renderer.setRenderTarget(null);renderer.render(compositeScene,compositeCamera);
 scene.background=background;transparencyPass.value=0;
}
function style(){const alpha=+$('alpha').value;for(const [id,obj] of objects){obj.visible=inAssembly(id)&&(visibility.get(id)??true);for(const child of obj.children){if(child.userData.ghostAppearances)child.geometry=child.userData.ghostAppearances[walnutEnabled.value&&!finishEnabled.value?'colour':'preview'];child.visible=!child.isLineSegments||$('edges').checked;opacity(child.material,child.isLineSegments?Math.min(1,alpha*1.5):alpha);}}$('alpha-value').value=`${Math.round(alpha*100)}%`;}
function motion(){for(const row of rows){if(row.group)continue;const obj=objects.get(row.id),m=[...row.matrix];for(const [index,track] of Object.entries(row.tracks)){const p=track[Math.round(values[+index]*100)];for(let j=0;j<3;j++)m[12+j]+=p[j];}obj.matrix.fromArray(m);const hinged=manifest.storageChestPreview;if(hinged?.moving.includes(row.id)){const [x,y,z]=hinged.pivot;const turn=new THREE.Matrix4().makeTranslation(x,y,z).multiply(new THREE.Matrix4().makeRotationX(-Number($('lid-angle').value)*Math.PI/180)).multiply(new THREE.Matrix4().makeTranslation(-x,-y,-z));obj.matrix.premultiply(turn);}obj.matrixWorldNeedsUpdate=true;}}
function withClampReference(sourceRows){
 const layout=manifest.clampPreview;if(!layout)return sourceRows;
 const root=layout.referenceRoot,copyRoot='/clamp-reference';
 const rootRow=sourceRows.find(r=>r.id===root);
 if(!rootRow)return sourceRows;
 const copies=sourceRows.filter(r=>r.id===root||r.id.startsWith(root+'/')).map(r=>({...r,id:copyRoot+r.id.slice(root.length),name:r.id===root?layout.referenceName:r.name,depth:r.depth-rootRow.depth,ghost:layout.ghost===true,matrix:layout.matrices[r.id]||r.matrix,tracks:{}}));
 return [...sourceRows.map(r=>layout.matrices[r.id]&&!(r.id===root||r.id.startsWith(root+'/'))?{...r,matrix:layout.matrices[r.id],tracks:{}}:r),...copies];
}
async function switchSource(next){const request=++sourceRequest;status(`Loading ${next.toUpperCase()} assembly…`);try{const nextRows=withClampReference(await data(manifest.sources[next]));const built=await Promise.all(nextRows.filter(r=>!r.group).map(async r=>[r.id,await mesh(r.mesh,r.ghost,r.fullColourGhost,isReference(r.id))]));if(request!==sourceRequest){for(const [,o] of built)o.traverse(x=>x.material?.dispose());return;}const firstLoad=objects.size===0;clear(assembly);objects=new Map(built);rows=nextRows;if(firstLoad)collapsed=new Set(visibilityRows(rows).filter(r=>r.group).map(r=>r.id));visibility=visibilityPreferences.restore(rows);for(const row of rows){if(!row.group){const o=objects.get(row.id);o.matrixAutoUpdate=false;assembly.add(o);}}source=next;motion();style();tree();$('python').setAttribute('aria-pressed',String(next==='python'));$('dxf').setAttribute('aria-pressed',String(next==='dxf'));$('stp').setAttribute('aria-pressed',String(next==='stp'));if(isAssemblyTab(tab)){if(firstLoad)restorePreviewCamera();sceneStatus();}}catch(e){if(request===sourceRequest){if(!objects.size)sourceRequest=0;fail(e);}}}
function tree(){const root=$('tree');root.replaceChildren();const displayRows=visibilityRows(rows.filter(r=>inAssembly(r.id)));for(const row of displayRows){if([...collapsed].some(id=>row.displayParent===id||(!row.displayParent&&row.id.startsWith(id+'/'))))continue;const div=document.createElement('div');div.className='tree-row';div.style.paddingLeft=`${row.depth*12}px`;const toggle=document.createElement('button');toggle.textContent=row.group?(collapsed.has(row.id)?'▸':'▾'):'';toggle.disabled=!row.group;toggle.setAttribute('aria-label',`${collapsed.has(row.id)?'Expand':'Collapse'} ${row.name}`);toggle.onclick=()=>{collapsed.has(row.id)?collapsed.delete(row.id):collapsed.add(row.id);tree();};div.append(toggle);const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';const descendants=row.members||(row.group?displayRows.filter(r=>!r.group&&!r.displayParent&&r.id.startsWith(row.id+'/')):[row]);check.checked=descendants.every(r=>visibility.get(r.id));check.indeterminate=!check.checked&&descendants.some(r=>visibility.get(r.id));check.onchange=()=>{for(const d of descendants)visibility.set(d.id,check.checked);visibilityPreferences.save(rows,visibility);style();tree();};label.append(check,document.createTextNode(row.name));div.append(label);root.append(div);}}
function revealActiveTab(){
 const active=document.querySelector('nav [aria-pressed=true]');
 if(active)active.scrollIntoView({block:'nearest',inline:'nearest'});
}
new ResizeObserver(revealActiveTab).observe(document.querySelector('nav'));
function showTab(next){
 const previous=tab;if(objects.size&&isAssemblyTab(previous)&&next!==previous)savePreviewCamera();tab=next;if(tab==='files')viewMode='isometric';
 const preview=isAssemblyTab(tab);if(preview)previewAssembly=tab;
 $('excluded-notice').hidden=!preview||!sceneGroups(tab).some(g=>g.included===false);
 document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===tab)));
 revealActiveTab();
 $('assembly-panel').hidden=!preview;
 $('viewport').classList.toggle('show-scene',preview);
 const wallFit=manifest.wallFit && (tab==='assembly'||tab==='settings');
 if(manifest.wallFit){
  $('appearance-joinery').hidden=wallFit;
  if(wallFit && joineryEnabled.value)setAppearance('preview');
  $('design-note').querySelector('strong').textContent=wallFit?manifest.description:'Original 600 mm design';
  $('design-note').querySelector('span').textContent=wallFit?manifest.designNote:'The angled layout is a preview. All three bays and both face panels need revised fabrication files.';
 }
 $('positions').hidden=!(tab==='assembly'||tab==='original')||!manifest.labels.length;
 $('storage-positions').hidden=tab!=='storage'||!manifest.storageChestPreview;
 $('files-panel').hidden=tab!=='files';
 $('viewport').hidden=!preview&&tab!=='files';$('source-control').hidden=!preview;$('projection-control').hidden=!preview;
 $('appearance-control').hidden=!preview&&!(tab==='files'&&selectedFile&&['stp','step','stl'].includes(selectedFile.kind));
 $('screw-control').hidden=true;
 $('measurements').hidden=tab!=='measurements';
 $('instructions').hidden=tab!=='instructions';
 $('comparison').hidden=tab!=='comparison';$('settings').hidden=tab!=='settings';$('plans').hidden=tab!=='plans';$('materials').hidden=tab!=='materials';$('parts').hidden=tab!=='parts';
 assembly.visible=preview;fileGroup.visible=tab==='files'&&selectedFile&&['stp','step','stl'].includes(selectedFile.kind);
 $('file-toolbar').hidden=tab!=='files'||!selectedFile;$('document').hidden=tab!=='files'||selectedFile?.kind!=='csv';$('dxf-view').hidden=tab!=='files'||selectedFile?.kind!=='dxf';$('fit').hidden=tab==='files'&&!fileGroup.visible;
 if(preview){
  style();tree();sceneStatus();
  if(!objects.size&&!sourceRequest)switchSource('python');
 }else if(tab==='files')status(selectedFile?.name||'Choose an exported file to preview.');
 else if(tab==='instructions')status('Under-bed Drawers · Assembly guide · All dimensions in mm');
 else if(tab==='settings')status(project.name+' · Project settings · Read only');
 else if(tab==='plans')status(project.name+' · '+project.sheets+(project.sheets===1?' sheet':' sheets')+
  (project.planks?' · '+project.planks+(project.planks===1?' plank':' planks'):'')+' · Millimetres');
 else if(tab==='measurements')status('Existing bed frame · Millimetres · Preview only. Cutting plans stay unchanged.');
 else if(tab==='materials' && manifest.materials.items.every(item=>item.price==null))status(project.name+' · Enter your own prices');
 else if(tab==='materials')status(project.name+' · UK retail estimates · '+new Date(manifest.materials.checked+'T00:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}));
 else if(tab==='parts')status(project.name+' · '+project.pieces+' pieces · Millimetres');
 else status(project.name+' · DXF reconstruction compared with Python');
 if(preview||tab==='files'){resize();if(preview&&objects.size&&previous!==tab)restorePreviewCamera();else if(fileGroup.visible)fit();}
 if(tab==='files'&&selectedFile?.kind==='dxf')drawDxf();
}
function table(rows){const t=document.createElement('table');rows.forEach((row,i)=>{const tr=document.createElement('tr');for(const value of row){const cell=document.createElement(i?'td':'th');cell.textContent=value;tr.append(cell);}t.append(tr);});return t;}
let selectedPart=null;
const navigationScrollIds=['instructions','settings','plans','materials','materials-scroll','parts-table-wrap','files-panel','comparison','measurements'];
function navigationState(){return {tab,part:selectedPart,file:selectedFile?.url,partsFilter:$('parts-filter').value,fileFilter:$('filter').value,scroll:Object.fromEntries(navigationScrollIds.map(id=>[id,[$(id).scrollLeft,$(id).scrollTop]]))};}
function navigationUrl(state){const hash=new URLSearchParams({tab:state.tab});if(state.part)hash.set('part',state.part);if(state.file&&state.tab==='files')hash.set('file',state.file);return location.pathname+location.search+'#'+hash;}
function rememberNavigation(){const state=navigationState();history.replaceState(state,'',navigationUrl(state));}
function pushNavigation(state){rememberNavigation();history.pushState(state,'',navigationUrl(state));}
function navigationFromUrl(){const hash=new URLSearchParams(location.hash.slice(1));return {tab:hash.get('tab')||'assembly',part:hash.get('part'),file:hash.get('file')};}
function navigateTab(next){
 if(!manifest||next===tab)return;
 if(next==='files'&&!selectedFile&&cuttingLists.size){
  openFile(cuttingLists.keys().next().value);
  return;
 }
 ++fileRequest;pushNavigation({...navigationState(),tab:next});showTab(next);syncPartSelection();
}
async function restoreNavigation(state){
 if(!manifest)return;++fileRequest;
 state=state||navigationFromUrl();const next=isAssemblyTab(state.tab)||['settings','plans','materials','parts','files','comparison'].includes(state.tab)
   || (state.tab==='instructions' && project.id==='plywood-box')
   || (state.tab==='measurements'&&manifest.reference?.measurements) ? state.tab : project.scenes[0].id;
 if(next==='plans'&&tab==='parts'&&selectedPart){state={...state,part:selectedPart};history.replaceState(state,'',navigationUrl(state));}
 $('parts-filter').value=state.partsFilter||'';$('filter').value=state.fileFilter||'';selectedPart=manifest.parts.some(p=>p.downloads.dxf==='exports/cnc/'+state.part)?state.part:null;
 if(next==='parts'&&selectedPart){openPlanPart(selectedPart,false,true);}
 else if(next==='files'){
  const file=manifest.files.find(f=>f.url===state.file) || (!state.file&&cuttingLists.keys().next().value);
  if(file)await openFile(file,false);
  else{selectedFile=null;files();showTab('files');}
 }
 else{partsList();files();showTab(next);}
 syncPartSelection();
 if(state.scroll)requestAnimationFrame(()=>{for(const [id,pos] of Object.entries(state.scroll)){if(navigationScrollIds.includes(id))$(id).scrollTo(pos[0],pos[1]);}});
}
window.addEventListener('popstate',e=>restoreNavigation(e.state));
function syncPartSelection(){
 const url=selectedPart?'exports/cnc/'+selectedPart:null;
 for(const row of $('parts-table-wrap').querySelectorAll('tbody tr[data-part]')){const active=row.dataset.part===url;row.classList.toggle('part-selected',active);row.setAttribute('aria-selected',String(active));}
 for(const hit of $('plans').querySelectorAll('.plan-part-hit')){const active=hit.dataset.part===selectedPart;hit.classList.toggle('plan-part-selected',active);}
}
function selectPartRow(path){
 const part=manifest.parts.find(p=>p.downloads.dxf==='exports/cnc/'+path);if(!part)return;
 selectedPart=path;rememberNavigation();syncPartSelection();status(part.name);
}
function openPlanPart(path,recordHistory=true,preserveFilter=false){
 const url='exports/cnc/'+path,part=manifest.parts.find(p=>p.downloads.dxf===url);if(!part)return;
 ++fileRequest;if(recordHistory)pushNavigation({tab:'parts',part:path});selectedPart=path;
 if(!preserveFilter)$('parts-filter').value='';partsList();showTab('parts');syncPartSelection();
 const row=[...$('parts-table-wrap').querySelectorAll('tbody tr')].find(r=>r.dataset.part===url);
 if(row){row.classList.add('part-selected');requestAnimationFrame(()=>{if(tab==='parts'&&selectedPart===path){row.scrollIntoView({block:'center'});row.focus({preventScroll:true});}});}status(part.name);
}
function fittingDiagrams(){
 const section=document.createElement('section');
 section.className='fitting';
 const title=document.createElement('h2');
 title.textContent='Fitting diagrams';
 const controls=document.createElement('div');
 controls.className='fitting-controls';
 const open=document.createElement('a');
 open.target='_blank';open.rel='noopener';open.textContent='Open full size ↗';
 const diagram=document.createElement('img');
 const scroll=document.createElement('div');
 scroll.className='fitting-scroll';
 scroll.append(diagram);
 const views=manifest.fittingViews || [['front','Drawer front'],['posts','Backing planks'],['support','Fixed runner'],['side','Moving runner'],['cleats','Cleats']];
 for(const [file,label] of views){
  const button=document.createElement('button');
  button.textContent=label;
  button.onclick=()=>{
   for(const b of controls.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b===button));
   diagram.alt=label+' fitting dimensions in millimetres';
   open.href=diagram.src=assetUrl('exports/fitting/'+file+'.svg');
   scroll.scrollLeft=0;
  };
  controls.append(button);
 }
 controls.firstChild.click();
 controls.append(open);
 section.append(title,controls,scroll);
 return section;
}
function plankPlan(plan){
 const card=document.createElement('article');card.className='plank-plan';
 const cuts=plan.boards.flatMap(board=>board.cuts);
 const toolbar=document.createElement('div');toolbar.className='plan-toolbar';
 const title=document.createElement('strong'),description=document.createElement('span');
 title.textContent=plan.material.replace(/(\d)x(\d)/,'$1 × $2')+' mm';
 description.textContent=`${plan.stockLength} mm stock · ${plan.kerf} mm saw kerf`;
 toolbar.append(title,description);card.append(toolbar);
 for(const [i,board] of plan.boards.entries()){
  const row=document.createElement('div'),label=document.createElement('strong'),bar=document.createElement('div');
  row.className='plank-row';label.textContent='Plank '+(i+1);bar.className='plank-bar';
  const compact=board.cuts.length>2;
  if(compact){
   const summary=new Map();
   for(const cut of board.cuts){
    const item=cut.name+' ('+cut.length+' mm)';
    summary.set(item,(summary.get(item)||0)+1);
   }
   for(const [item,quantity] of summary){
    const part=document.createElement('span');
    part.textContent=quantity+' × '+item;label.append(part);
   }
   if(board.offcut){
    const rest=document.createElement('span');
    rest.textContent='Offcut '+board.offcut+' mm';label.append(rest);
   }
   row.classList.add('short-cuts');
  }
  function segment(node,start,length,name){
   node.style.left=(start/plan.stockLength*100)+'%';
   node.style.width=(length/plan.stockLength*100)+'%';
   node.title=name+' · '+length+' mm';
   if(compact){
    node.setAttribute('aria-label',node.title);
    // Equal-length pieces can have different drilling patterns across boards.
    if(node.tagName==='BUTTON'&&cuts.some(c=>c.length===length&&c.name!==name)){
     const hand=document.createElement('span');hand.textContent=name.split(' ').at(-1);node.append(hand);
    }
   }
   else{
    const caption=document.createElement('span');caption.textContent=name;node.append(caption);
   }
   if(!compact || (node.tagName==='BUTTON' && length/plan.stockLength>=0.065))node.append(length+' mm');
   bar.append(node);
  }
  for(const cut of board.cuts){
   const button=document.createElement('button');button.type='button';
   button.className='plan-part-hit plank-cut';button.dataset.part=cut.part;
   button.onclick=()=>openPlanPart(cut.part);
   segment(button,cut.start,cut.length,cut.name);
   if(project.parameters?.manufacturingType==='Saw cutting' && cut.start+cut.length<plan.stockLength){
    const line=document.createElement('i');
    line.className='plank-kerf';
    line.style.left=(cut.start+cut.length)/plan.stockLength*100+'%';
    line.style.width=plan.kerf/plan.stockLength*100+'%';
    bar.append(line);
   }
  }
  if(board.offcut)segment(document.createElement('div'),plan.stockLength-board.offcut,board.offcut,'Offcut');
  row.append(label,bar);card.append(row);
 }
 return card;
}
function cuttingPlan(url,index,cuts){
 const card=document.createElement('article');card.className='cutting-plan';
 const toolbar=document.createElement('div');toolbar.className='plan-toolbar';
 const title=document.createElement('strong');title.textContent=`Cutting plan ${index+1}`;
 const minus=document.createElement('button'),plus=document.createElement('button'),fitButton=document.createElement('button'),percent=document.createElement('span'),hint=document.createElement('span');
 minus.textContent='−';minus.setAttribute('aria-label',`Zoom out cutting plan ${index+1}`);plus.textContent='+';plus.setAttribute('aria-label',`Zoom in cutting plan ${index+1}`);fitButton.textContent='Fit plan';percent.className='plan-zoom';hint.textContent='Hover for name · click for part · drag to pan';hint.className='plan-hint';toolbar.append(title,minus,plus,fitButton,percent,hint);
 const sheetFile=manifest.files.find(f=>f.url===url.replace(/\.svg$/,'.dxf'));if(sheetFile){title.textContent=sheetFile.name.split('/').pop().replace(/\.dxf$/,'').replaceAll('_',' ');const preview=document.createElement('button');preview.textContent='Preview DXF';preview.onclick=()=>{$('filter').value='';openFile(sheetFile);};const download=document.createElement('a');download.textContent='Download DXF';download.href=assetUrl(sheetFile.url);download.download=sheetFile.name.split('/').pop();toolbar.append(preview,download);}
 const viewport=document.createElement('div');viewport.className='plan-viewport';viewport.tabIndex=0;viewport.setAttribute('aria-label',`Cutting plan ${index+1}. Use plus or minus to zoom, arrow keys to pan, and 0 to fit.`);
 const tooltip=document.createElement('div');tooltip.className='plan-part-tooltip';tooltip.hidden=true;viewport.append(tooltip);
 let svg=null,planWidth=0,planHeight=0;card.append(toolbar,viewport);
 const layout=(manifest.sheetLayouts||[]).find(s=>'exports/'+s.file===sheetFile?.url);if(layout){const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent=`Parts on this sheet (${layout.placements.length})`;details.append(summary,table([['Label','Part','Rotated'],...layout.placements.map(p=>[p.label,p.part.split('/').pop().replace(/\.dxf$/,''),p.rotated?'Yes':'No'])]));card.append(details);}
 fetch(assetUrl(url)).then(r=>{if(!r.ok)throw Error('Cannot load cutting plan');return r.text();}).then(text=>{const doc=new DOMParser().parseFromString(text,'image/svg+xml');svg=doc.documentElement;if(svg.localName!=='svg')throw Error('Invalid cutting plan SVG');const box=svg.viewBox.baseVal;planWidth=box.width;planHeight=box.height;svg.removeAttribute('width');svg.removeAttribute('height');svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('role','group');svg.setAttribute('aria-label',`Cutting layout ${index+1}`);viewport.append(svg);
 if(cuts)drawCuts(svg,viewport,layout,cuts,project.parameters.sawWidth);
 syncPartSelection();fitPlan();}).catch(fail);
 let scale=1,x=0,y=0,base=0,lastWidth=0,lastHeight=0,drag=null;
 function draw(){if(svg&&base)svg.setAttribute('viewBox',`${-x/scale} ${-y/scale} ${viewport.clientWidth/scale} ${viewport.clientHeight/scale}`);percent.textContent=base?`${Math.round(scale/base*100)}%`:'';}
 function fitPlan(){if(!planWidth||!viewport.clientWidth)return;lastWidth=viewport.clientWidth;lastHeight=viewport.clientHeight;base=Math.min(lastWidth/planWidth,lastHeight/planHeight);scale=base;x=(lastWidth-planWidth*scale)/2;y=(lastHeight-planHeight*scale)/2;draw();}
 function zoomPlan(factor,px=viewport.clientWidth/2,py=viewport.clientHeight/2){if(!base)return;const next=Math.max(base*.25,Math.min(base*32,scale*factor)),ratio=next/scale;x=px+(x-px)*ratio;y=py+(y-py)*ratio;scale=next;draw();}
 minus.onclick=()=>zoomPlan(1/1.25);plus.onclick=()=>zoomPlan(1.25);fitButton.onclick=fitPlan;
 viewport.addEventListener('wheel',e=>{if(!base)return;e.preventDefault();const box=viewport.getBoundingClientRect(),delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?viewport.clientHeight:1);zoomPlan(Math.exp(-Math.max(-100,Math.min(100,delta))*.002),e.clientX-box.left,e.clientY-box.top);},{passive:false});
 viewport.onpointerdown=e=>{if(e.button!==0)return;viewport.focus({preventScroll:true});tooltip.hidden=true;drag={id:e.pointerId,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,moved:false,part:e.target.closest('[data-part]')?.dataset.part};viewport.setPointerCapture(e.pointerId);viewport.classList.add('dragging');};
 viewport.onpointermove=e=>{if(!drag){const hit=e.target.closest('[data-part]');tooltip.hidden=!hit;if(hit){tooltip.textContent=manifest.parts.find(p=>p.downloads.dxf==='exports/cnc/'+hit.dataset.part)?.name||hit.dataset.part;const box=viewport.getBoundingClientRect();tooltip.style.left=Math.max(8,Math.min(e.clientX-box.left+12,viewport.clientWidth-tooltip.offsetWidth-8))+'px';tooltip.style.top=Math.max(8,Math.min(e.clientY-box.top+14,viewport.clientHeight-tooltip.offsetHeight-8))+'px';}return;}if(drag.id!==e.pointerId)return;drag.moved ||= Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)>5;x+=e.clientX-drag.x;y+=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;draw();};
 viewport.onpointerleave=()=>tooltip.hidden=true;
 viewport.onpointerup=e=>{const part=drag?.part,clicked=drag&&!drag.moved&&Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)<=5;drag=null;viewport.classList.remove('dragging');if(clicked&&part)openPlanPart(part);};
 viewport.onpointercancel=viewport.onlostpointercapture=()=>{drag=null;viewport.classList.remove('dragging');};
 viewport.onkeydown=e=>{const hit=e.target.closest('[data-part]');if(hit&&['Enter',' '].includes(e.key)){e.preventDefault();openPlanPart(hit.dataset.part);return;}if(['+','=','-','0','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();if(e.key==='0')fitPlan();else if(e.key==='+'||e.key==='=')zoomPlan(1.25);else if(e.key==='-')zoomPlan(1/1.25);else{x+=e.key==='ArrowLeft'?40:e.key==='ArrowRight'?-40:0;y+=e.key==='ArrowUp'?40:e.key==='ArrowDown'?-40:0;draw();}}};
 new ResizeObserver(()=>{if(viewport.clientWidth&&(viewport.clientWidth!==lastWidth||viewport.clientHeight!==lastHeight))fitPlan();}).observe(viewport);
 return card;
}
function partsList(){
 const query=$('parts-filter').value.trim().toLowerCase(), all=manifest.parts||[];
 const parts=all.filter(p=>(p.name+' '+p.sheet).toLowerCase().includes(query));
 $('parts-count').textContent=`${parts.length} unique parts · ${parts.reduce((n,p)=>n+p.quantity,0)} pieces required`;
 const table=document.createElement('table');table.className='parts-table';table.setAttribute('aria-label','Manufacturing parts');
 const diameters=[...new Set(all.flatMap(p=>Object.keys(p.edgeDrilling||{})))].sort((a,b)=>Number(a)-Number(b));
 const stock=manifest.plankPlans?.length?'Material':'Sheet';
 $('parts-filter').placeholder='Part name or '+stock.toLowerCase();
 const head=table.createTHead().insertRow();for(const label of ['Name',stock,'Finish','Finished L × W (mm)','Cutting L × W (mm)','Quantity required','Image','Can rotate','Preview','Downloads',...diameters.map(d=>`Edge drilling Ø ${d} mm`)]){const th=document.createElement('th');th.scope='col';th.textContent=label;head.append(th);}
 const body=table.createTBody();
 for(const p of parts){const row=body.insertRow(),name=document.createElement('th');name.scope='row';name.textContent=p.name;row.dataset.part=p.downloads.dxf;row.tabIndex=0;row.append(name);const partPath=p.downloads.dxf.slice('exports/cnc/'.length);row.onclick=e=>{if(!e.target.closest('a,button,input'))selectPartRow(partPath);};row.onkeydown=e=>{if(e.target===row&&['Enter',' '].includes(e.key)){e.preventDefault();selectPartRow(partPath);}};
 if(p.reviewNote){const note=document.createElement('span');note.className='part-review';note.textContent=p.reviewNote;name.append(note);}
 row.insertCell().textContent=p.sheet;const finish=row.insertCell();finish.textContent=p.finish||'';finish.title='Face A, face B';finish.className='part-finish';for(const [key,description] of [['finishedDimensions','Finished design dimensions, before external machining overruns.'],['cuttingDimensions','Machining bounds including groove and facing overruns; excludes the inter-part gap and minimum blank-size allowance.']]){const cell=row.insertCell();cell.className='part-dimensions';cell.textContent=p[key].map(v=>Number(v.toFixed(3)).toLocaleString('en-GB',{maximumFractionDigits:3})).join(' × ');cell.title=description;}const quantity=row.insertCell();quantity.textContent=p.quantity;quantity.className='part-quantity';
 const img=document.createElement('img');img.src=assetUrl(p.thumbnail);img.alt=p.name+' preview';img.loading='lazy';img.width=144;img.height=88;row.insertCell().append(img);
 row.insertCell().textContent=p.canRotate?'Yes':'No';
 const previews=document.createElement('div');previews.className='part-downloads';for(const kind of ['stp','stl','dxf']){const file=manifest.files.find(f=>f.url===p.downloads[kind]);const button=document.createElement('button');button.type='button';button.textContent=kind.toUpperCase();button.setAttribute('aria-label',`Preview ${p.name} as ${kind.toUpperCase()}`);button.disabled=!file;button.onclick=()=>{$('filter').value='';openFile(file);};previews.append(button);}row.insertCell().append(previews);
 const links=document.createElement('div');links.className='part-downloads';for(const kind of ['stp','stl','dxf']){const a=document.createElement('a');a.href=assetUrl(p.downloads[kind]);a.download=p.downloads[kind].split('/').pop();a.textContent=kind.toUpperCase();a.setAttribute('aria-label',`Download ${p.name} as ${kind.toUpperCase()}`);links.append(a);}
 row.insertCell().append(links);
 for(const diameter of diameters){const cell=row.insertCell(),drilling=p.edgeDrilling?.[diameter];cell.className='part-drilling';if(!drilling){cell.textContent='—';continue;}const a=document.createElement('a');a.href=assetUrl(drilling.image);a.target='_blank';a.rel='noopener';a.title='Open full-size drilling instructions';const image=document.createElement('img');image.src=assetUrl(drilling.image);image.loading='lazy';image.alt=`${p.name}: Ø ${diameter} mm edge drilling on ${Object.keys(drilling.edges).join(', ')}, dimensions in millimetres`;a.append(image);const caption=document.createElement('span');caption.textContent=Object.keys(drilling.edges).join(' · ')+' — open full size';a.append(caption);cell.append(a);}}

 if(!parts.length){const cell=body.insertRow().insertCell();cell.colSpan=10+diameters.length;cell.textContent='No parts match your search.';}
 $('parts-table-wrap').replaceChildren(table);syncPartSelection();
}
const cuttingLists=new Map();
function indexCuttingLists(){
 for(const [material,url] of Object.entries(project.sheetCuttingLists||{})){
  const file=manifest.files.find(f=>f.url===url&&f.kind==='csv');
  if(!file)continue;
  const sheets=manifest.sheetLayouts.filter(s=>s.material===material);
  const stock=manifest.materials.items.find(item=>item.id.startsWith('sheet:'+material+':'));
  const label=stock?.name||material;
  const pieces=sheets.reduce((n,s)=>n+s.placements.length,0);
  const summary=`${pieces} ${pieces===1?'piece':'pieces'} · ${sheets.length} ${sheets.length===1?'sheet':'sheets'}`;
  cuttingLists.set(file,{material,label,summary});
 }
}
function files(){
 const filter=$('filter').value.trim().toLowerCase();
 const visible=manifest.files.filter(f=>{
  const info=cuttingLists.get(f);
  return (info?'Sheet cutting list '+info.label+' '+info.material+' '+f.name:f.name).toLowerCase().includes(filter);
 });
 $('file-count').textContent=`${visible.length} exported ${visible.length===1?'file':'files'}`;
 const list=$('file-list');
 list.replaceChildren();
 const lists=visible.filter(f=>cuttingLists.has(f)),other=visible.filter(f=>!cuttingLists.has(f));
 function heading(text){
  const h=document.createElement('h2');h.textContent=text;list.append(h);
 }
 function fileButton(f){
  const button=document.createElement('button');
  button.textContent=f.name;
  button.classList.toggle('selected',selectedFile===f);
  if(selectedFile===f)button.setAttribute('aria-current','true');
  button.onclick=()=>openFile(f);
  return button;
 }
 if(lists.length)heading('Sheet cutting lists');
 for(const f of lists){
  const {label,summary}=cuttingLists.get(f);
  const row=document.createElement('div');row.className='cut-list-file';
  const button=fileButton(f),meta=document.createElement('small');
  button.textContent=label;
  meta.textContent=summary;button.append(meta);button.title=f.name;
  button.setAttribute('aria-label','Preview cutting list for '+label);
  const link=document.createElement('a');
  link.href=assetUrl(f.url);link.download=f.name;link.textContent='CSV';
  link.title='Download '+f.name;link.setAttribute('aria-label','Download '+f.name);
  row.append(button,link);list.append(row);
 }
 if(other.length&&lists.length)heading('Other exports');
 for(const f of other)list.append(fileButton(f));
}
function cuttingListPreview(info,rows){
 const wrap=document.createElement('section');
 wrap.className='cut-list-preview';
 const title=document.createElement('h2'),summary=document.createElement('p');
 title.textContent=info.label;
 summary.textContent='Cutting list · '+info.summary;
 const values=rows.slice(1).map(([length,width,qty,name,banding,finish,rotate])=>{
  const edges=banding.split(',').map((v,i)=>v&&['L1','L2','W1','W2'][i]+' '+v).filter(Boolean);
  return [name,length,width,qty,edges.join(', ')||'—',finish||'—',rotate==='Y'?'Yes':'No'];
 });
 const grid=table([['Part','Length (mm)','Width (mm)','Qty','Banding','Finish','Can rotate'],...values]);
 grid.setAttribute('aria-label','Cutting list for '+info.label);
 const scroll=document.createElement('div');scroll.className='cut-list-scroll';scroll.append(grid);
 wrap.append(title,summary,scroll);
 return wrap;
}
async function openFile(f,recordHistory=true){
 if(recordHistory)pushNavigation({...navigationState(),tab:'files',file:f.url});
 const request=++fileRequest;status(`Loading ${f.name}…`);
 try{
  const payload=await data(f.preview);
  let object;
  if(['stp','step','stl'].includes(f.kind))object=await mesh(f.preview);
  if(request!==fileRequest){object?.traverse(o=>o.material?.dispose());return;}
  selectedFile=f;clear(fileGroup);
  const info=cuttingLists.get(f);
  if(object){fileGroup.add(object);fileOpacity();}
  else if(f.kind==='dxf')setupDxf(payload);
  else{
   $('document').replaceChildren(info?cuttingListPreview(info,payload):table(payload));
   $('document').scrollTo(0,0);
  }
  $('download').href=assetUrl(f.url);$('download').download=f.name.split('/').pop();
  $('download').textContent=info?'Download CSV':'Download original';
  $('file-alpha').parentElement.hidden=!object;
  files();showTab('files');status(f.name);
 }catch(e){fail(e);}
}
function fileOpacity(){fileGroup.traverse(o=>{if(o.material){opacity(o.material,+$('file-alpha').value);}});}
// DXF layers share one viewBox; wheel zoom preserves the world point under the pointer.
let dxf=null, svg=null, full=null, view=null, drag=null;
function setupDxf(payload){dxf=payload;full=payload.viewBox.split(/\s+/).map(Number);view=[...full];const ns='http://www.w3.org/2000/svg';svg=document.createElementNS(ns,'svg');svg.setAttribute('aria-label','DXF drawing');svg.setAttribute('role','img');$('layers').replaceChildren();for(const layer of payload.layers){const parsed=new DOMParser().parseFromString(layer.svg,'image/svg+xml');const nested=document.importNode(parsed.documentElement,true);nested.setAttribute('x',full[0]);nested.setAttribute('y',full[1]);nested.setAttribute('width',full[2]);nested.setAttribute('height',full[3]);svg.append(nested);const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=true;check.onchange=()=>nested.style.display=check.checked?'':'none';label.append(check,document.createTextNode(layer.name));$('layers').append(label);} $('drawing').replaceChildren(svg);drawDxf();}
function drawDxf(){if(!svg)return;svg.setAttribute('viewBox',view.join(' '));$('zoom-value').textContent=`${Math.round(full[2]/view[2]*100)}%`;requestAnimationFrame(()=>{if(!$('dxf-view').hidden){const m=svg.getScreenCTM();if(!m)return;const pxPerMm=Math.hypot(m.a,m.b)*dxf.unitsPerMm;const target=100/pxPerMm;const power=10**Math.floor(Math.log10(target));const nice=[1,2,5,10].filter(n=>n*power<=target).pop()*power;$('scale-bar').style.width=`${nice*pxPerMm}px`;$('scale-label').textContent=`${Number(nice.toPrecision(4))} mm`;}});}
function point(x,y){return new DOMPoint(x,y).matrixTransform(svg.getScreenCTM().inverse());}
function zoom(factor,x,y){if(!svg)return;const old=view[2];const width=Math.min(full[2]*4,Math.max(full[2]/64,old*factor));factor=width/old;const p=x===undefined?{x:view[0]+view[2]/2,y:view[1]+view[3]/2}:point(x,y);view=[p.x+(view[0]-p.x)*factor,p.y+(view[1]-p.y)*factor,width,view[3]*factor];drawDxf();}
$('drawing').addEventListener('wheel',e=>{if(!svg)return;e.preventDefault();zoom(Math.exp(Math.max(-100,Math.min(100,e.deltaY*(e.deltaMode===1?16:1)))*.002),e.clientX,e.clientY);},{passive:false});
$('drawing').onpointerdown=e=>{if(!svg)return;drag=point(e.clientX,e.clientY);$('drawing').setPointerCapture(e.pointerId);};$('drawing').onpointermove=e=>{if(!drag)return;const p=point(e.clientX,e.clientY);view[0]+=drag.x-p.x;view[1]+=drag.y-p.y;drawDxf();};$('drawing').onpointerup=$('drawing').onpointercancel=()=>drag=null;
$('zoom-in').onclick=()=>zoom(1/1.25);$('zoom-out').onclick=()=>zoom(1.25);$('zoom-fit').onclick=()=>{view=[...full];drawDxf();};for(const [id,checked] of [['layers-all',true],['layers-none',false]])$(id).onclick=()=>{for(const c of $('layers').querySelectorAll('input')){c.checked=checked;c.onchange();}};
function resize(){const r=$('canvas').getBoundingClientRect();if(r.width&&r.height){renderer.setSize(r.width,r.height);if(camera.isPerspectiveCamera)camera.aspect=r.width/r.height;else{camera.left=-viewHeight*r.width/r.height/2;camera.right=-camera.left;camera.top=viewHeight/2;camera.bottom=-camera.top;}camera.updateProjectionMatrix();}drawDxf();}new ResizeObserver(resize).observe($('canvas'));
renderer.setAnimationLoop(()=>{
 if(!(isAssemblyTab(tab)||fileGroup.visible)||document.hidden)return;
 controls.update();
 renderView();
 if(joineryEnabled.value && (fileGroup.visible || objects.size)){
  screws.draw(renderer,camera,objects,fileGroup.visible?selectedFile.name:null);
 }
});
const appearances=['preview','wood','finish','joinery'];
function setAppearance(mode){
 walnutEnabled.value=Number(mode==='wood'||mode==='finish');
 finishEnabled.value=Number(mode==='finish');
 joineryEnabled.value=Number(mode==='joinery');
 if(joineryEnabled.value&&!screws)screws=new ScrewOverlay(manifest.joinery,$('screw-control'));
 $('screw-control').hidden=true;
 for(const name of appearances)$('appearance-'+name).setAttribute('aria-pressed',String(name===mode));
 style();
}
for(const mode of appearances)$('appearance-'+mode).onclick=()=>{
 if(!manifest)return;
 setAppearance(mode);
 const url=new URL(location.href);
 if(mode==='preview')url.searchParams.delete('appearance');
 else url.searchParams.set('appearance',mode);
 history.replaceState(history.state,'',url);
};
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{viewMode=b.dataset.view;fit(assembly);});
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>navigateTab(b.dataset.tab));$('fit').onclick=()=>fit();
$('alpha').oninput=style;$('edges').onchange=style;$('file-alpha').oninput=fileOpacity;$('filter').oninput=files;$('parts-filter').oninput=partsList;$('python').onclick=()=>{if(source!=='python')switchSource('python');};$('dxf').onclick=()=>{if(source!=='dxf')switchSource('dxf');};$('stp').onclick=()=>{if(source!=='stp')switchSource('stp');};$('expand').onclick=()=>{collapsed.clear();tree();};$('collapse').onclick=()=>{collapsed=new Set(visibilityRows(rows).filter(r=>r.group).map(r=>r.id));tree();};
export async function startViewer(selectedProject) {
 project=selectedProject;
 projectBase=new URL(project.path,location.href);
 // The original project retains its pre-library preferences.
 const key=projectBase.pathname;
 visibilityPreferences=new VisibilityPreferences('furniture-visibility-v1:'+key);
 manifest=await json(new URL('manifest.json?v='+project.revision,projectBase));
 if(manifest.designNote){
  const note=$('design-note');
  const size=document.createElement('strong');
  size.textContent=manifest.description;
  const detail=document.createElement('span');
  detail.textContent=manifest.designNote;
  note.append(size,detail);
  if(manifest.wallFit){
   const plan=document.createElement('a');
   plan.href=assetUrl(manifest.wallFit.plan);
   plan.target='_blank';plan.rel='noopener';
   plan.textContent='Dimensioned plan ↗';
   note.append(' ',plan);
  }
  note.hidden=false;
 }
 if(project.id==='plywood-box'){
  const {mountInstructions}=await import('./instructions.mjs?v=202');
  mountInstructions($('instructions'),assetUrl,manifest.reference);
  document.querySelector('[data-tab="instructions"]').hidden=false;
 }
 if(manifest.reference?.measurements){
  const button=document.createElement('button');
  button.dataset.tab='measurements';
  button.textContent='Frame measurements';
  button.onclick=()=>navigateTab('measurements');
  $('scene-tabs').after(button);
  const {mountMeasurements}=await import('./measurements.js?v=supports-192');
  mountMeasurements($('measurements'),manifest.reference,project.id);
 }
 // A saved close-up of the upright box cannot frame the installed scene.
 cameraPreferences=new CameraPreferences('furniture-camera-v1:'+key+(manifest.wallFit?':wall-fit':manifest.reference ? ':'+manifest.reference.name : ''));
 previewCameras=cameraPreferences.load();
 for(const scene of project.scenes){
  groupsByScene.set(scene.id, manifest.assemblies.filter(group=>scene.groups.includes(group.name)));
 }
 values=[...manifest.values];
 $('alpha').value=1;
 $('appearance-joinery').hidden=!manifest.joinery;
 const chosen=new URLSearchParams(location.search).get('appearance');
 if(appearances.includes(chosen)&&!$('appearance-'+chosen).hidden)setAppearance(chosen);
 $('build-info').textContent=project.name+' · Published '+new Date(manifest.built).toLocaleString()+' · design '+manifest.modelSha256.slice(0,12);
 manifest.labels.forEach((name,i)=>{const label=document.createElement('label'),out=document.createElement('output'),input=document.createElement('input');input.type='range';input.min=0;input.max=1;input.step=.01;input.value=values[i];out.value=`${Math.round(values[i]*100)}%`;input.setAttribute('aria-label',name);input.oninput=()=>{values[i]=+input.value;out.value=`${Math.round(values[i]*100)}%`;motion();};label.append(document.createTextNode(name),out,input);$('sliders').append(label);});
 settings($('settings'),project);
 renderMaterials($('materials'),manifest.materials,project.id);
 indexCuttingLists();
 partsList();
 files();
 // Loading cutting lists and the report must not block the selected view.
 for(const f of manifest.files.filter(f=>f.kind==='csv')){
  const details=document.createElement('details'), summary=document.createElement('summary');
  summary.textContent=f.name;
  const download=document.createElement('a');
  download.href=assetUrl(f.url);download.download=f.name;download.textContent='Download CSV';
  details.append(summary,download);
  $('plans').append(details);
  data(f.preview).then(rows=>details.append(table(rows))).catch(fail);
 }
 const params=project.parameters;
 const saw=params?.manufacturingType==='Saw cutting';
 const notice=document.createElement('p');
 notice.className='plan-check';
 try{
  if(saw)checkSawSizes(manifest);
  const sequences=new Map();
  if(saw || params?.manufacturingType==='CNC'){
   for(const sheet of manifest.sheetLayouts){
    if(saw)sequences.set('exports/'+sheet.file.replace('.dxf','.svg'),sawCuts(sheet,params.sawWidth));
    else checkMargins(sheet,params.minPartMargin);
   }
   if(manifest.plans.some(url=>!manifest.sheetLayouts.some(s=>'exports/'+s.file.replace('.dxf','.svg')===url)))throw Error('Missing layout');
   notice.textContent=saw?'Orange lines show full-length saw cuts · '+params.sawWidth+' mm kerf'+(manifest.sheetLayouts.length?' · Use Next to follow the cutting order on each sheet.':''):
    'CNC · Minimum spacing of '+params.minPartMargin+' mm verified on all '+manifest.sheetLayouts.length+' sheets.';
   if(project.id==='plywood-box'||manifest.fittingViews)$('plans').prepend(fittingDiagrams());
   $('plans').prepend(notice);
  }
  for(const plan of manifest.plankPlans||[]){
   if(saw && plan.kerf!==params.sawWidth)throw Error('Plank kerf differs from saw width');
   $('plans').append(plankPlan(plan));
  }
  manifest.plans.forEach((url,i)=>$('plans').append(cuttingPlan(url,i,sequences.get(url))));
 }catch(error){
  notice.textContent='Cutting plans unavailable · '+error.message;
  notice.classList.add('error');
  $('plans').replaceChildren(notice);
 }
 fetch(assetUrl('comparison/comparison.txt')).then(res=>{
  if(!res.ok)throw Error('Cannot load comparison report');
  return res.text();
 }).then(text=>$('report').textContent=text).catch(fail);
 await restoreNavigation(history.state||navigationFromUrl());
 rememberNavigation();
}
$('lid-angle').oninput=()=>{$('lid-value').value=$('lid-angle').value+'°';motion();};

import * as THREE from 'three';

// The head sits at the local origin. The tip is one shank length along +Y.
function screwGeometry() {
  const profile = [[0,0], [.98,0], [1.06,.018], [1.06,.052], [.47,.12], [.42,.25]];
  for (let i=0; i<10; i++) {
    const y = .26 + i*.062;
    profile.push([.54,y], [.4,y+.024], [.4,y+.052]);
  }
  profile.push([.46,.89], [0,1]);
  return new THREE.LatheGeometry(profile.map(([r,y])=>new THREE.Vector2(r,y)), 24);
}

function screwMaterial(height) {
  const material = new THREE.MeshStandardMaterial({
    color:0xff4a0b, emissive:0xa32a00, roughness:.48,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.viewHeightPx = height;
    // At room scale a real screw can be narrower than a pixel. Enlarge just
    // the radius on screen, leaving both drilling endpoints fixed.
    shader.vertexShader = 'uniform float viewHeightPx; varying vec3 screwLocal;\n'+
      shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        screwLocal = position;
        vec4 head = projectionMatrix * modelViewMatrix * instanceMatrix[3];
        float pixels = .5 * viewHeightPx * projectionMatrix[1][1] * length(instanceMatrix[0].xyz);
        transformed.xz *= max(1., 2.8 * head.w / pixels);`);
    shader.fragmentShader = 'varying vec3 screwLocal;\n'+
      shader.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
        vec2 d = abs(screwLocal.xz);
        if (screwLocal.y < .001 && max(d.x,d.y) < .61 && min(d.x,d.y) < .14)
          gl_FragColor.rgb *= .14;`);
  };
  return material;
}

function matrices(screws) {
  return screws.map(({head,axis,length,diameter})=>new THREE.Matrix4().compose(
    new THREE.Vector3(...head),
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0), new THREE.Vector3(...axis)),
    new THREE.Vector3(diameter,length,diameter)
  ));
}

export class ScrewOverlay {
  constructor({assembly,parts}) {
    this.owners = Object.entries(assembly).map(([id,list])=>[id,matrices(list)]);
    this.files = new Map(Object.entries(parts).map(([name,list])=>[name,matrices(list)]));
    const capacity = Math.max(1, this.owners.reduce((n,[,list])=>n+list.length,0),
                              ...Array.from(this.files.values(),list=>list.length));
    this.height = {value:1};
    this.mesh = new THREE.InstancedMesh(screwGeometry(),screwMaterial(this.height),capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.world = new THREE.Matrix4();
    this.scene = new THREE.Scene();
    const key = new THREE.DirectionalLight(0xfff9ee,2.6);
    key.position.set(1,2,3);
    this.scene.add(this.mesh,key,new THREE.HemisphereLight(0xffffff,0xffdac5,1.6));
  }

  draw(renderer,camera,objects,file) {
    let count = 0;
    if (file) {
      const part = file.replace(/^cnc\//,'').replace(/\.(stp|step|stl)$/i,'.dxf');
      for (const local of this.files.get(part) || []) this.mesh.setMatrixAt(count++,local);
    } else {
      for (const [id,list] of this.owners) {
        const owner = objects.get(id);
        if (!owner?.visible) continue;
        for (const local of list) {
          this.mesh.setMatrixAt(count++,this.world.multiplyMatrices(owner.matrixWorld,local));
        }
      }
    }
    if (!count) return 0;
    this.height.value = renderer.domElement.height / renderer.getPixelRatio();
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    // A separate depth buffer pass keeps buried fixings legible even at 100%
    // panel opacity. Screws still occlude one another and follow the camera.
    const autoClear = renderer.autoClear;
    try {
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(this.scene,camera);
    } finally {
      renderer.autoClear = autoClear;
    }
    return count;
  }
}

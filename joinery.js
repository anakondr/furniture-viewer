import * as THREE from 'three';

// The same screw size keeps its colour across projects, hidden parts and files.
const sizeColours = {
  '2.5x13':'#00899d', '3x13':'#7d3cea', '3x30':'#e43220',
  '4x12':'#009961', '4x30':'#e66400', '4x35':'#ff6500', '4x40':'#1065ee', '4x80':'#d30988',
};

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
  const material = new THREE.MeshStandardMaterial({roughness:.48});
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
    // Tint the shadowed side with the instance colour as well.
    shader.fragmentShader = 'varying vec3 screwLocal;\n'+shader.fragmentShader
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = .34 * diffuseColor.rgb;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        vec2 d = abs(screwLocal.xz);
        if (screwLocal.y < .001 && max(d.x,d.y) < .61 && min(d.x,d.y) < .14)
          gl_FragColor.rgb *= .14;`);
  };
  return material;
}

function prepare(screws, sizes) {
  return screws.map(({head,axis,length,diameter})=>{
    const id = diameter+'x'+length;
    if (!sizes.has(id)) {
      const colour = new THREE.Color(sizeColours[id] ||
        `hsl(${(diameter*137 + length*71) % 360}, 90%, 43%)`);
      sizes.set(id,{diameter,length,colour,enabled:true,count:0,previous:-1});
    }
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...head),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0), new THREE.Vector3(...axis)),
      new THREE.Vector3(diameter,length,diameter)
    );
    return {matrix,size:sizes.get(id)};
  });
}

export class ScrewOverlay {
  constructor({assembly,parts},controls) {
    this.controls = controls;
    const sizes = new Map();
    this.owners = Object.entries(assembly).map(([id,list])=>[id,prepare(list,sizes)]);
    this.files = new Map(Object.entries(parts).map(([name,list])=>[name,prepare(list,sizes)]));
    this.sizes = [...sizes.values()].sort((a,b)=>a.diameter-b.diameter || a.length-b.length);
    for (const size of this.sizes) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'screw-size';
      button.style.setProperty('--screw-colour','#'+size.colour.getHexString());
      button.textContent = `${size.diameter} × ${size.length} mm`;
      button.title = `Show or hide ${button.textContent} screws`;
      button.setAttribute('aria-pressed','true');
      button.onclick = () => {
        size.enabled = !size.enabled;
        button.setAttribute('aria-pressed',String(size.enabled));
      };
      size.quantity = document.createElement('span');
      button.append(size.quantity);
      size.button = button;
      controls.append(button);
    }
    const capacity = Math.max(1, this.owners.reduce((n,[,list])=>n+list.length,0),
                              ...Array.from(this.files.values(),list=>list.length));
    this.height = {value:1};
    this.mesh = new THREE.InstancedMesh(screwGeometry(),screwMaterial(this.height),capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.slots = new Array(capacity);
    this.mesh.frustumCulled = false;
    this.world = new THREE.Matrix4();
    this.scene = new THREE.Scene();
    const key = new THREE.DirectionalLight(0xfff9ee,2.6);
    key.position.set(1,2,3);
    this.scene.add(this.mesh,key,new THREE.HemisphereLight(0xffffff,0xffdac5,1.6));
  }

  updateControls() {
    let available = 0;
    for (const size of this.sizes) {
      available += size.count;
      if (size.count === size.previous) continue;
      size.previous = size.count;
      size.button.hidden = !size.count;
      size.quantity.textContent = ` (${size.count})`;
    }
    this.controls.toggleAttribute('hidden',available === 0);
    if (this.shown !== this.mesh.count || this.available !== available) {
      this.shown = this.mesh.count;
      this.available = available;
      this.controls.setAttribute('aria-label',`Screw sizes, ${this.shown} of ${available} shown`);
    }
  }

  place({matrix,size},parent) {
    // Keep a switched-off size available so it can be turned back on.
    size.count++;
    if (!size.enabled) return;
    const index = this.mesh.count++;
    this.mesh.setMatrixAt(index,parent ? this.world.multiplyMatrices(parent,matrix) : matrix);
    // Sliding a drawer only changes transforms. Hiding a part can also
    // move a different screw size into an existing instance slot.
    if (this.slots[index] !== size) {
      this.slots[index] = size;
      this.mesh.setColorAt(index,size.colour);
      this.coloursChanged = true;
    }
  }

  draw(renderer,camera,objects,file) {
    this.mesh.count = 0;
    this.coloursChanged = false;
    for (const size of this.sizes) size.count = 0;
    if (file) {
      const part = file.replace(/^cnc\//,'').replace(/\.(stp|step|stl)$/i,'.dxf');
      for (const screw of this.files.get(part) || []) this.place(screw);
    } else {
      for (const [id,list] of this.owners) {
        const owner = objects.get(id);
        if (!owner?.visible) continue;
        for (const screw of list) this.place(screw,owner.matrixWorld);
      }
    }
    this.updateControls();
    if (!this.mesh.count) return;
    if (this.coloursChanged) this.mesh.instanceColor.needsUpdate = true;
    this.height.value = renderer.domElement.height / renderer.getPixelRatio();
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
  }
}

// The survey is local to the viewer. Build timber in the CAD axes (Y up,
// drawers at positive Z), independently of the published manufacturing scene.
export function envelope(m) {
  const length = m.left_opening + m.centre_post_width + m.right_opening;
  return {length, width: length + 2*m.post, depth: m.inside_depth + 2*m.post_depth,
    clear: m.underbed_clearance - m.floor_rail_height};
}

export function checkFrame(m) {
  const {length, clear} = envelope(m);
  if (clear <= 0)
    return ['underbed_clearance', 'The lower mattress rail must be above the floor rail.'];
  if (m.rear_opening && m.rear_opening + m.centre_post_width >= length)
    return ['rear_opening', 'The rear centre post must fit between the two corner posts.'];
  return null;
}

// Crop at the top of the lower mattress rail. Its modelled thickness only
// provides context for the underside, which sets the drawer clearance.
export function frameMembers(m, railHeight) {
  const {length, clear} = envelope(m);
  const {post:w, post_depth:d, inside_depth:depth, floor_rail_height:f,
    underbed_clearance:lower, centre_post_width:centre} = m;
  const right = w + length, front = d + depth;
  const members = [];
  function add(x,y,z,sx,sy,sz) {
    members.push({start:[x,y,z], size:[sx,sy,sz]});
  }
  for (const x of [0,right]) {
    for (const z of [0,front]) add(x,0,z,w,lower+railHeight,d);
    if (f) add(x,0,d,w,f,depth);
    add(x,lower,d,w,railHeight,depth);
  }
  for (const z of [0,front]) {
    if (f) add(w,0,z,length,f,d);
    const opening = z ? m.left_opening : m.rear_opening;
    if (opening) add(w+opening,f,z,centre,clear,d);
    add(w,lower,z,length,railHeight,d);
  }
  return members;
}

// One renderer for the lifetime of the page, only drawing on camera or data changes.
export function framePreview(container, THREE, OrbitControls, railHeight) {
  const scene = new THREE.Scene();
  const frame = new THREE.Group();
  const camera = new THREE.OrthographicCamera(-1,1,1,-1,0.1,100000);
  const renderer = new THREE.WebGLRenderer({antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.setClearColor('#f4f2eb');
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-label','Measured drawer openings and mounting posts. Drag to rotate and scroll to zoom.');
  container.append(canvas);
  const controls = new OrbitControls(camera,canvas);
  controls.minZoom = .35;
  controls.maxZoom = 24;
  controls.zoomToCursor = true;
  const sun = new THREE.DirectionalLight(0xfffaf5,2);
  sun.position.set(-4,8,5);
  scene.add(frame, new THREE.HemisphereLight(0xffffff,0xdad6c9,1.8),sun);
  const timber = new THREE.BoxGeometry(1,1,1);
  const edges = new THREE.EdgesGeometry(timber);
  const outline = new THREE.LineBasicMaterial({color:'#674329',transparent:true,opacity:.7});
  const pine = new THREE.MeshStandardMaterial({color:'#c58750',roughness:.86,polygonOffset:true,
    polygonOffsetFactor:1,polygonOffsetUnits:1});
  const views = {perspective:[-.54,.38,1],front:[0,0,1],end:[1,0,0],top:[0,1,0]};
  const buttons = container.parentElement.querySelectorAll('[data-frame-view]');
  let bounds, view;
  function render() {
    if (container.clientWidth && bounds) renderer.render(scene,camera);
  }
  function resize() {
    const width=container.clientWidth, height=container.clientHeight;
    if (!width || !height || !bounds) return;
    renderer.setSize(width,height,false);
    const aspect=width/height;
    // Project all corners into the requested view to fit tall and wide frames alike.
    const box=new THREE.Box3(new THREE.Vector3(...bounds).multiplyScalar(-.5),
                             new THREE.Vector3(...bounds).multiplyScalar(.5));
    const direction=new THREE.Vector3(...views[view]);
    box.applyMatrix4(new THREE.Matrix4().lookAt(direction,new THREE.Vector3(),
      new THREE.Vector3(0,view==='top'?0:1,view==='top'?-1:0)).transpose());
    const half=Math.max(box.max.x/aspect,box.max.y)*1.16;
    Object.assign(camera,{left:-half*aspect,right:half*aspect,top:half,bottom:-half});
    camera.updateProjectionMatrix();
    render();
  }
  function setView(name) {
    view=name;
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.frameView===name)));
    camera.up.set(0,name==='top'?0:1,name==='top'?-1:0);
    const distance=3*Math.hypot(...bounds);
    camera.position.set(...views[name]).normalize().multiplyScalar(distance);
    camera.far=2*distance;
    controls.target.set(0,0,0);
    controls.enableRotate=name==='perspective';
    controls.mouseButtons.LEFT=controls.enableRotate?THREE.MOUSE.ROTATE:THREE.MOUSE.PAN;
    camera.zoom=1;
    controls.update();
    resize();
  }
  controls.addEventListener('change',render);
  new ResizeObserver(resize).observe(container);
  buttons.forEach(b=>b.onclick=()=>setView(b.dataset.frameView));
  container.parentElement.querySelector('[data-fit]').onclick=()=>setView(view);
  return m=>{
    frame.clear();
    const {width,depth}=envelope(m);
    const height=m.underbed_clearance+railHeight;
    bounds=[width,height,depth];
    frame.position.set(-width/2,-height/2,-depth/2);
    for (const {start,size} of frameMembers(m,railHeight)) {
      const beam = new THREE.Mesh(timber,pine);
      beam.scale.set(...size);
      beam.position.set(...start.map((v,i)=>v+size[i]/2));
      beam.add(new THREE.LineSegments(edges,outline));
      frame.add(beam);
    }
    setView('perspective');
  };
}

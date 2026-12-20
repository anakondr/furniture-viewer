// The survey is local to the viewer. Build timber in the CAD axes (Y up,
// drawers at positive Z), independently of the published manufacturing scene.
export function envelope(m) {
  const length = m.left_opening + m.centre_post_width + m.right_opening;
  return {length, width: length + 2*m.post, depth: m.inside_depth + 2*m.post_depth,
    height: m.height, clear: m.underbed_clearance - m.floor_rail_height};
}

export function checkFrame(m) {
  const {length, clear} = envelope(m);
  const deck = m.underbed_clearance + m.rail_height;
  const guardSpace = m.height - m.upper_rail_height - m.rail_height;
  if (clear <= 0)
    return ['underbed_clearance', 'The lower mattress rail must be above the floor rail.'];
  if (m.rear_opening && m.rear_opening + m.centre_post_width >= length)
    return ['rear_opening', 'The rear centre post must fit between the two corner posts.'];
  if (m.upper_rail_height <= deck)
    return ['upper_rail_height', 'The upper bunk must start above the lower mattress rail.'];
  if (guardSpace <= 0)
    return ['height', 'The posts must extend above the upper mattress rail.'];
  if (m.guard_drop < m.guard_height || m.guard_drop + m.guard_height > guardSpace)
    return ['guard_drop', 'Check both guards fit above the upper bunk without overlapping.'];
  if (m.ladder_opening + m.ladder_width >= length)
    return ['ladder_opening', 'The ladder and its upright must fit inside the frame.'];
  if (m.rung_height * (m.rungs+1) > m.upper_rail_height - deck)
    return ['rungs', 'The rungs will overlap. Check the count, rung height and rail clearances.'];
  if (m.slats * m.slat_width > length)
    return ['slats', 'The slats are wider together than the bed is long. Check the count and width.'];
  if (m.ledge_width*2 >= m.inside_depth)
    return ['ledge_width', 'The two supports must leave space between them.'];
  if (m.ledge_lift + m.ledge_height > m.rail_height)
    return ['ledge_lift', 'The support strip must fit on the inside of the mattress rail.'];
  return null;
}

export function frameMembers(m) {
  const {length, clear} = envelope(m);
  const {post:w, post_depth:d, inside_depth:depth, height:h, floor_rail_height:f,
    underbed_clearance:lower, upper_rail_height:upper, rail_height:r,
    ladder_opening:gap, ladder_width:upright, guard_height:guard} = m;
  const right = w + length, front = d + depth, ladder = right - gap - upright;
  const members = [];
  function add(x,y,z,sx,sy,sz,material='pine') {
    members.push({start:[x,y,z], size:[sx,sy,sz], material});
  }
  for (const x of [0,right]) {
    for (const z of [0,front]) add(x,0,z,w,h,d);
    if (f) add(x,0,d,w,f,depth);
    for (const y of [lower,upper]) add(x,y,d,w,r,depth);
  }
  for (const z of [0,front]) {
    if (f) add(w,0,z,length,f,d);
    const opening = z ? m.left_opening : m.rear_opening;
    if (opening) add(w+opening,f,z,m.centre_post_width,clear,d);
    for (const y of [lower,upper]) {
      add(w,y,z,length,r,d);
      add(w,y+m.ledge_lift,z ? front-m.ledge_width : d,length,m.ledge_height,m.ledge_width);
    }
  }
  for (const y of [lower, upper]) {
    const pitch = length/m.slats;
    for (let i=0; i<m.slats; i++) {
      add(w+pitch*(i+.5)-m.slat_width/2,y+m.ledge_lift+m.ledge_height,d,
          m.slat_width,m.slat_thickness,depth,'slat');
    }
  }
  for (const y of [h-guard, h-m.guard_drop-guard]) {
    for (const x of [0,right]) add(x,y,d,w,guard,depth);
    add(w,y,0,length,guard,d);
    add(w,y,front,ladder-w,guard,d);
  }
  const deck = lower+r, rise = upper-deck;
  add(ladder,deck,front,upright,rise,d);
  add(ladder,upper+r,front,upright,h-upper-r,d);
  for (let i=1; i<=m.rungs; i++)
    add(ladder+upright,deck+rise*i/(m.rungs+1)-m.rung_height/2,front,gap,m.rung_height,d,'rung');
  return members;
}

// One renderer for the lifetime of the page, only drawing on camera or data changes.
export function framePreview(container, THREE, OrbitControls) {
  const scene = new THREE.Scene();
  const frame = new THREE.Group();
  const camera = new THREE.OrthographicCamera(-1,1,1,-1,0.1,100000);
  const renderer = new THREE.WebGLRenderer({antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.setClearColor('#f4f2eb');
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-label','Measured bunk bed. Drag to rotate and scroll to zoom.');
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
  const finishes = {};
  for (const [name,color] of Object.entries({pine:'#c58750',slat:'#e3b47b',rung:'#cd945e'}))
    finishes[name] = new THREE.MeshStandardMaterial({color,roughness:.86,polygonOffset:true,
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
    const {width,height,depth}=envelope(m);
    bounds=[width,height,depth];
    frame.position.set(-width/2,-height/2,-depth/2);
    for (const {start,size,material} of frameMembers(m)) {
      const beam = new THREE.Mesh(timber,finishes[material]);
      beam.scale.set(...size);
      beam.position.set(...start.map((v,i)=>v+size[i]/2));
      beam.add(new THREE.LineSegments(edges,outline));
      frame.add(beam);
    }
    setView('perspective');
  };
}

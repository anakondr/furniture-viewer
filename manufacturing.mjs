const eps = 1e-6;
const mm = n => Number(n.toFixed(4));
const axes = ['x','y'];

function rectangles(sheet) {
  return sheet.placements.map(({envelope:[x,y,w,h]}) => {
    if (![x,y,w,h].every(Number.isFinite) || w<=0 || h<=0 || x<0 || y<0 ||
        x+w>sheet.width+eps || y+h>sheet.height+eps) throw Error('Invalid part bounds');
    return {lo:[x,y], hi:[x+w,y+h]};
  });
}

export function checkMargins(sheet, margin) {
  const parts = rectangles(sheet);
  for (const [i,a] of parts.entries()) {
    for (const b of parts.slice(i+1)) {
      const gaps = axes.map((_,d)=>Math.max(0,a.lo[d]-b.hi[d],b.lo[d]-a.hi[d]));
      if (Math.hypot(...gaps)+eps < margin) throw Error('Insufficient CNC spacing on '+sheet.file);
    }
  }
}

// Validate physical blanks before showing saw plans. Drill coordinates,
// stock thickness and kerf can legitimately be fractional.
export function checkSawSizes(manifest) {
  function check(name, sizes) {
    if (!sizes.every(n=>Number.isInteger(n) && n>0))
      throw Error(name+' requires whole-millimetre saw dimensions');
  }
  for (const part of manifest.parts) {
    check(part.name,part.cuttingDimensions);
    check(part.name,part.finishedDimensions);
  }
  for (const sheet of manifest.sheetLayouts)
    for (const p of sheet.placements) check(p.part,p.envelope.slice(2));
  for (const plan of manifest.plankPlans || [])
    for (const board of plan.boards)
      for (const cut of board.cuts) check(cut.name,[cut.length]);
}

// A cut removes a full kerf strip from one current rectangle. Both children
// inherit the other dimension unchanged. Keep coordinates in sheet millimetres.
export function sawCuts(sheet, kerf) {
  if (!Number.isFinite(kerf) || kerf<=0) throw Error('Invalid saw width');
  const cuts = [];
  function divide(lo,hi,parts) {
    if (!parts.length) return;
    function split(d,start,left,right) {
      const end=start+kerf, cross=1-d;
      cuts.push({axis:axes[d], center:mm(start+kerf/2), from:mm(lo[cross]), to:mm(hi[cross]),
        stock:hi.map((n,i)=>mm(n-lo[i])), keep:mm(start-lo[d]), remainder:mm(hi[d]-end)});
      const top=hi.slice(), bottom=lo.slice();
      top[d]=start;
      bottom[d]=end;
      divide(lo,top,left);
      divide(bottom,hi,right);
    }
    // Trim common edges once, then separate groups without crossing any part.
    for (const d of [1,0]) {
      const min=Math.min(...parts.map(p=>p.lo[d]));
      const max=Math.max(...parts.map(p=>p.hi[d]));
      if (min-lo[d]>=kerf-eps) return split(d,min-kerf,[],parts);
      if (hi[d]-max>=kerf-eps) return split(d,max,parts,[]);
      if (min-lo[d]>eps || hi[d]-max>eps) throw Error('Trim narrower than saw width');
    }
    if (parts.length===1) return;
    for (const d of [1,0]) {
      const sorted=parts.slice().sort((a,b)=>a.lo[d]-b.lo[d]);
      let edge=sorted[0].hi[d];
      for (let i=1;i<sorted.length;i++) {
        if (sorted[i].lo[d]-edge>=kerf-eps)
          return split(d,edge,sorted.slice(0,i),sorted.slice(i));
        edge=Math.max(edge,sorted[i].hi[d]);
      }
    }
    throw Error('No full-length saw cut possible');
  }
  divide([0,0],[sheet.width,sheet.height],rectangles(sheet));
  return cuts;
}

export function settings(panel,project) {
  const p=project.parameters;
  const heading=document.createElement('h2'), values=document.createElement('dl');
  heading.textContent='Parameters';
  function row(name,value) {
    const term=document.createElement('dt'), description=document.createElement('dd');
    term.textContent=name;
    description.textContent=value;
    values.append(term,description);
  }
  row('Manufacturing type',p?.manufacturingType || 'Unspecified');
  if (p?.manufacturingType==='CNC') {
    row('Minimum internal radius',p.minInternalRadius+' mm');
    row('Minimum margin between parts',p.minPartMargin+' mm');
  } else if (p?.manufacturingType==='Saw cutting') {
    row('Saw width',p.sawWidth+' mm');
    row('Part dimensions','Whole millimetres');
  }
  for (const [key,value] of Object.entries(project.dimensions || {})) row(key,value);
  panel.replaceChildren(heading,values);
}

export function drawCuts(svg, viewport, sheet, cuts, kerf) {
  // Published DXF previews include a 5 mm border and use a top-left origin.
  const ns=svg.namespaceURI, group=document.createElementNS(ns,'g');
  const box=svg.viewBox.baseVal;
  const scale=box.width/(sheet.width+10);
  group.setAttribute('transform','translate('+5*scale+' '+(box.height-5*scale)+') scale('+scale+' '+(-scale)+')');
  group.setAttribute('pointer-events','none');
  const controls=document.createElement('div'), select=document.createElement('select');
  controls.className='saw-guide';
  select.setAttribute('aria-label','Saw cut sequence');
  select.add(new Option('All '+cuts.length+' cuts · '+kerf+' mm kerf'));
  const lines=cuts.map(({axis,center,from,to,stock,keep,remainder},i)=>{
    const vertical=axis==='x', line=document.createElementNS(ns,'line');
    const coords=vertical?[center,from,center,to]:[from,center,to,center];
    ['x1','y1','x2','y2'].forEach((key,k)=>line.setAttribute(key,coords[k]));
    line.setAttribute('stroke','#c34618');
    line.setAttribute('stroke-width',kerf);
    group.append(line);
    select.add(new Option((i+1)+' · '+stock.join(' × ')+' mm · '+(vertical?'Vertical':'Horizontal')+' · '+keep+' + '+kerf+' + '+remainder));
    return line;
  });
  function update() {
    const step=select.selectedIndex;
    lines.forEach((line,i)=>{
      line.style.opacity=!step || step===i+1 ? '1' : i<step ? '.22' : '0';
    });
    prev.disabled=!step;
    next.disabled=step===lines.length;
  }
  function button(label,delta) {
    const b=document.createElement('button');
    b.textContent=label;
    b.onclick=()=>{select.selectedIndex+=delta;update();};
    return b;
  }
  const prev=button('Previous',-1),next=button('Next',1);
  select.onchange=update;
  controls.append(prev,select,next,'Measure from the left or bottom of the current piece. Sizes include the kerf between the two pieces.');
  viewport.before(controls);
  svg.append(group);
  update();
}

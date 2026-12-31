import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {steps,guides} from '../instructions.mjs';
import {checkMargins,sawCuts,checkSawSizes} from '../manufacturing.mjs';

const read = path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url)));
const projects=read('projects.json');
const drawers=projects.find(p=>p.id==='plywood-box');
const {sheetLayouts,plankPlans,reference}=read(drawers.path+'manifest.json');
const kerf=drawers.parameters.sawWidth;
const near=(a,b)=>Math.abs(a-b)<1e-6;

test('CNC clearance includes the tightest pair on each table sheet',()=>{
  const project=projects.find(p=>p.id==='long-table');
  const margin=project.parameters.minPartMargin;
  assert.equal(margin,10);
  for(const sheet of read('manifest.json').sheetLayouts){
    checkMargins(sheet,margin);
    assert.throws(()=>checkMargins(sheet,margin+0.1),/spacing/);
  }
});

for(const sheet of sheetLayouts) test('Replay full kerf cuts for '+sheet.file,()=>{
  const pieces=[[0,0,sheet.width,sheet.height]];
  for(const {axis,center,from,to,keep,remainder} of sawCuts(sheet,kerf)){
    const d=axis==='x'?0:1, cross=1-d;
    const index=pieces.findIndex(p=>near(p[cross],from)&&near(p[cross+2],to)
      && near(center-p[d],keep+kerf/2)&&near(p[d+2]-center,remainder+kerf/2));
    assert.ok(index>=0 && keep>=0 && remainder>=0);
    const [a]=pieces.splice(index,1), b=a.slice();
    a[d+2]=center-kerf/2;
    b[d]=center+kerf/2;
    pieces.push(a,b);
  }
  for(const {envelope:[x,y,w,h]} of sheet.placements){
    const i=pieces.findIndex(p=>[x,y,x+w,y+h].every((n,j)=>near(n,p[j])));
    assert.ok(i>=0);
    pieces.splice(i,1);
  }
});

test('Plank cuts and offcuts account for every kerf',()=>{
  for(const plan of plankPlans){
    assert.equal(plan.kerf,kerf);
    for(const board of plan.boards){
      let end=0;
      for(const cut of board.cuts){
        assert.ok(near(cut.start,end));
        end+=cut.length+kerf;
      }
      assert.ok(near(end+board.offcut,plan.stockLength));
    }
  }
});

test('Reject undersized gaps and non-guillotine layouts',()=>{
  const run=boxes=>sawCuts({width:100,height:100,placements:boxes.map(envelope=>({envelope}))},3);
  assert.throws(()=>run([[0,0,50,100],[52,0,48,100]]));
  assert.throws(()=>run([[0,0,65,30],[70,0,30,65],[35,70,65,30],[0,35,30,65]]));
});

test('Two drawer sheets match the parts list, rotation permissions and stock order',()=>{
  const manifest=read(drawers.path+'manifest.json');
  const exported=read(drawers.path+'exports/sheets/sheet-layouts.json');
  const plan=read(drawers.path+'exports/cutting-plans.json')['plywood 15'];
  const stock=manifest.materials.items.find(i=>i.id.startsWith('sheet:plywood 15:'));
  for(const count of [drawers.sheets,stock.required,stock.buy,manifest.plans.length,
      sheetLayouts.length,plan.sheets_required]) assert.equal(count,2);
  assert.deepEqual(exported.sheets,sheetLayouts);
  const expected=manifest.parts.filter(p=>p.sheet==='plywood 15')
    .flatMap(p=>Array(p.quantity).fill(p.downloads.dxf));
  const actual=[];
  for(const [i,sheet] of sheetLayouts.entries()){
    checkMargins(sheet,exported.gap_width_mm);
    const placements=plan.placements.filter(p=>p.sheet===i+1);
    assert.equal(placements.length,sheet.placements.length);
    for(const [j,p] of sheet.placements.entries()){
      const path='exports/cnc/'+p.part;
      actual.push(path);
      const part=manifest.parts.find(item=>item.downloads.dxf===path);
      const entry=placements[j];
      assert.equal(entry.Name,part.name);
      assert.equal(entry.rotated,p.rotated);
      if(p.rotated) assert.ok(part.canRotate && entry.CanRotate);
      const [w,h]=p.rotated?[entry.W,entry.L]:[entry.L,entry.W];
      assert.deepEqual(p.envelope,[entry.x,entry.y,w,h]);
      assert.ok(Math.min(entry.x,entry.y,sheet.width-entry.x-w,sheet.height-entry.y-h)>=exported.edge_margin_mm);
    }
  }
  assert.deepEqual(actual.sort(),expected.sort());
});

test('Both drawer backs run across the grain with their 216 mm side along it',()=>{
  const plan=read(drawers.path+'exports/cutting-plans.json')['plywood 15'];
  const backs=plan.placements.filter(p=>p.Name==='Drawer Supported Back');
  assert.equal(backs.length,2);
  for(const p of backs){
    assert.equal(p.rotated,true);
    assert.equal(p.grainDirection,'short');
    assert.equal(p.packed_L-plan.gap_width,216);
  }
});

test('Supports rest on the lower rail with 2 mm above and align on the 142 mm runner line',()=>{
  const m=read(drawers.path+'manifest.json');
  const bed=m.reference.measurements;
  const fitting=read(drawers.path+'previews/54.json');
  const row=name=>fitting.find(r=>r[0]===name);
  const support=row('Plywood support'), plank=row('Backing plank'), side=row('Drawer side');
  assert.equal(+support[3]+bed.floor_rail_height,142);
  assert.equal(+side[3]+bed.floor_rail_height+10,142);
  assert.deepEqual(support[2].split(',').map(x=>Number(x)+18),plank[2].split(',').map(x=>Number(x)+bed.post_depth));
  for(const name of ['python','dxf','stp']){
    const parts=read(drawers.path+name+'.json').filter(p=>p.id.startsWith('/3/') && p.mesh);
    assert.equal(parts.length,4);
    for(const part of parts){
      const ys=read(drawers.path+part.mesh).positions.filter((_,i)=>i%3===1);
      const height=y=>part.matrix[13]+part.matrix[5]*y;
      const ends=[height(Math.min(...ys)),height(Math.max(...ys))].sort((a,b)=>a-b);
      assert.deepEqual(ends,[bed.floor_rail_height,bed.underbed_clearance-2]);
      const postHeights=m.joinery.assembly[part.id].filter(s=>s.length===40).map(s=>height(s.head[1]));
      assert.deepEqual(postHeights,part.matrix[5]>0?[82,218,82,218]:[238,102,238,102]);
      const screws=m.joinery.assembly[part.id].filter(s=>s.length===30);
      assert.deepEqual(screws.map(s=>s.head[0]),support[2].split(',').map(Number));
      for(const screw of screws)assert.equal(height(screw.head[1]),142);
    }
  }
});

for (const project of projects.filter(p=>p.parameters?.manufacturingType==='Saw cutting')) {
  test(project.name+' uses whole millimetres in saw plans and cut lists',()=>{
    const m=read(project.path+'manifest.json');
    checkSawSizes(m);
    for(const file of m.files.filter(f=>f.kind==='csv')){
      const [header,...rows]=read(project.path+file.preview);
      if(header[0]!=='L' || header[1]!=='W')continue;
      for(const [l,w,q,name] of rows){
        const part=m.parts.find(p=>p.name===name);
        assert.deepEqual([+l,+w],part.cuttingDimensions);
        assert.equal(+q,part.quantity);
      }
    }
    m.parts[0].cuttingDimensions[0]+=0.1;
    assert.throws(()=>checkSawSizes(m),/whole-millimetre/);
  });
}

test('Drawer widths preserve bottom gaps, cleat fit and space for slides',()=>{
  const m=read(drawers.path+'manifest.json');
  const length=name=>m.parts.find(p=>p.name===name).finishedDimensions[0];
  const width=length('Drawer Supported Back');
  assert.equal(width-2*15-2,length('Drawer Bottom'));
  assert.equal(width-2*(15+plankPlans[0].thickness),length('Drawer Supported Bottom End Cleat'));
  assert.equal((length('Drawer Supported Front')-width)/2,23);
  for(const opening of ['left_opening','right_opening']){
    const gap=(m.reference.measurements[opening]-2*15-width)/2;
    assert.equal(gap,12.7+0.3);
  }
});

test('30 × 40 cleats align with every 4 × 40 plywood fixing',()=>{
  const manifest=read(drawers.path+'manifest.json');
  const plan=manifest.plankPlans.find(p=>p.material==='Whitewood plank 30x40');
  assert.deepEqual([plan.width,plan.thickness,plan.boards.length],[30,40,4]);
  for(const board of plan.boards){
    assert.deepEqual(board.cuts.map(c=>c.length),[813,585,165,165]);
    assert.equal(board.offcut,60);
  }
  const parts=read(drawers.path+'stp.json');
  const transform=(p,v)=>[0,1,2].map(i=>Math.round((p.matrix[12+i]+v.reduce((n,x,j)=>n+x*p.matrix[i+4*j],0))*100)/100);
  for(const drawer of [0,1]){
    const expected=[],actual=[];
    for(const p of parts.filter(p=>p.id.startsWith('/'+drawer+'/') && p.mesh)){
      const i=Number(p.id.split('/')[2]);
      if(i<5){
        for(const s of manifest.joinery.assembly[p.id].filter(s=>s.length===40))
          expected.push(transform(p,s.head).join(','));
      }else{
        const item=manifest.parts.find(item=>manifest.files.some(f=>f.url===item.downloads.stp && f.preview===p.mesh));
        const key=item.downloads.dxf.slice('exports/cnc/'.length);
        for(const s of manifest.joinery.parts[key])actual.push(transform(p,s.head).join(','));
      }
    }
    assert.equal(expected.length,48);
    assert.deepEqual(actual.sort(),expected.sort());
  }
});

test('Underbed Storage blanks, stock and assembled panels agree',()=>{
  const project=projects.find(p=>p.id==='underbed-storage');
  const model=read(project.path+'manifest.json');
  const pieces=read(project.path+model.sources.python).filter(row=>!row.group);
  assert.equal(pieces.length,project.pieces);
  assert.deepEqual(model.assemblies[0].roots,['/0','/1','/2','/3']);
  for(const root of model.assemblies[0].roots){
    const panel=pieces.filter(p=>p.id.startsWith(root+'/'));
    const offset=['/0','/1'].includes(root)?0:909;
    const spread=model.labels.indexOf('Separate panels');
    assert.equal(model.values[spread],0);
    for(const p of panel){
      assert.deepEqual(p.tracks[spread][0],[0,0,0]);
      assert.deepEqual(p.tracks[spread][100],[['/0','/2'].includes(root)?-100:100,0,offset?-100:100]);
    }
    const starts=panel.filter(p=>p.name==='Slat').map(p=>Math.abs(p.matrix[14])).sort((a,b)=>a-b);
    assert.deepEqual(starts,Array.from({length:9},(_,i)=>offset+i*(69+32)));
    const feet=panel.filter(p=>p.name==='Foot').map(p=>Math.abs(p.matrix[14]));
    assert.deepEqual([...new Set(feet)].sort((a,b)=>a-b),[offset,offset+797]);
    for(const [name,count] of Object.entries({Foot:6,Rail:3,Slat:9}))
      assert.equal(panel.filter(p=>p.name===name).length,count);
  }
  const square=model.plankPlans.find(p=>p.width===44 && p.thickness===44);
  assert.equal(square.boards.length,6);
  for(const board of square.boards){
    assert.deepEqual(board.cuts.map(c=>c.name),['Rail','Rail','Foot','Foot','Foot','Foot']);
    assert.equal(board.offcut,308);
  }
  const totals=new Map();
  for(const plan of model.plankPlans){
    assert.equal(plan.kerf,project.parameters.sawWidth);
    assert.equal(plan.boards.length,model.materials.items.find(i=>i.id===plan.material).buy);
    for(const board of plan.boards){
      let start=0;
      for(const cut of board.cuts){
        assert.equal(cut.start,start);
        const part=model.parts.find(p=>p.downloads.dxf==='exports/cnc/'+cut.part);
        assert.deepEqual(part.cuttingDimensions,[cut.length,plan.width]);
        assert.equal(part.sheet,plan.material);
        totals.set(part.name,(totals.get(part.name)||0)+1);
        start+=cut.length+plan.kerf;
      }
      assert.ok(board.offcut>=0);
      assert.equal(start+board.offcut,plan.stockLength);
    }
  }
  for(const part of model.parts){
    assert.equal(totals.get(part.name),part.quantity);
    assert.equal(pieces.filter(p=>p.name===part.name).length,part.quantity);
  }
  const boxes=pieces.map(({mesh,matrix:m,name})=>{
    const {positions}=read(project.path+mesh);
    const ranges=[0,1,2].map(k=>{
      const coords=[];
      for(let i=0;i<positions.length;i+=3)
        coords.push(m[12+k]+m[k]*positions[i]+m[k+4]*positions[i+1]+m[k+8]*positions[i+2]);
      return [Math.min(...coords),Math.max(...coords)];
    });
    return {name,ranges};
  });
  for(const [i,a] of boxes.entries()){
    const overlaps=(b,k)=>a.ranges[k][1]>b.ranges[k][0] && b.ranges[k][1]>a.ranges[k][0];
    for(const b of boxes.slice(i+1))assert.ok(![0,1,2].every(k=>overlaps(b,k)));
    if(a.name==='Rail'){
      assert.deepEqual(a.ranges[1],[44,88]);
      assert.deepEqual(a.ranges[2],a.ranges[2][1]===0?[-877,0]:[-1786,-909]);
    }
    if(a.name==='Foot')assert.deepEqual(a.ranges[1],[0,44]);
    else assert.equal(boxes.filter(b=>b.ranges[1][1]===a.ranges[1][0]&&overlaps(b,0)&&overlaps(b,2)).length,a.name==='Rail'?2:3);
    assert.ok(a.ranges[0][1]<=780 || a.ranges[0][0]>=900);
  }
  assert.deepEqual([0,1,2].map(k=>Math.max(...boxes.map(b=>b.ranges[k][1]))-Math.min(...boxes.map(b=>b.ranges[k][0]))),[1680,106,1786]);
});

test('Every wardrobe back touches the curved wall without penetrating it',()=>{
  const path=projects.find(p=>p.id==='wardrobe').path;
  const {wallFit:fit}=read(path+'manifest.json');
  const {angles,radius,contacts,rearGaps}=fit;
  const wall=read(path+'meshes/curved-wall.json').positions;
  const at=x=>{
    let z=-Infinity;
    for(let i=0;i<wall.length;i+=3)if(Math.abs(wall[i]-x)<1e-6)z=Math.max(z,wall[i+2]);
    return z;
  };
  assert.equal(Math.abs(at(2400)),0);
  assert.equal(at(1400),-80);
  assert.ok(Math.abs(at(1600)+51.081825)<.00001);
  assert.deepEqual([fit.longDepth,fit.middleDepth,fit.depth],[600,500,400]);
  for(const [i,[x,z]] of contacts.entries()){
    const c=Math.cos(angles[i]),s=Math.sin(angles[i]);
    assert.ok(Math.abs(at(x)-z)<.001);
    assert.deepEqual(rearGaps[i],[100,0]);
    for(let u=0;u<=800;u+=5)
      assert.ok(Math.hypot(x-u*c-2400,z-u*s+radius)>=radius-.001);
    assert.ok(Math.abs(Math.hypot(x-800*c+100*s-2400,z-800*s-100*c+radius)-radius)<.001);
  }
});

test('Bevelled fillers halve each turn and meet both adjoining fronts',()=>{
  const path=projects.find(p=>p.id==='wardrobe').path;
  const {angles,contacts,faces,turn}=read(path+'manifest.json').wallFit;
  for(const [i,[a,b,e,d]] of faces.entries()){
    const tilt=Math.atan2(b[1]-a[1],b[0]-a[0]);
    assert.ok(near(angles[i]-tilt,turn/2) && near(tilt-angles[i+1],turn/2));
    for(const [x,z] of [d,e])
      assert.ok(near((x-a[0])*Math.sin(tilt)-(z-a[1])*Math.cos(tilt),18));
    for(const [j,[x,z],u] of [[i,a,0],[i+1,b,-800]]){
      const [cx,cz]=contacts[j],c=Math.cos(angles[j]),s=Math.sin(angles[j]);
      assert.ok(near((x-cx)*c+(z-cz)*s,u));
      assert.ok(near((z-cz)*c-(x-cx)*s,600-100*j));
    }
  }
});

test('All previews place each bay at its wall contact and trays travel normal to the linen front',()=>{
  const path=projects.find(p=>p.id==='wardrobe').path;
  const manifest=read(path+'manifest.json');
  const {angles,contacts,faces}=manifest.wallFit;
  const close=(a,b)=>assert.ok(Math.abs(a-b)<.001,a+' vs '+b);
  for(const file of Object.values(manifest.sources)){
    const rows=read(path+file);
    for(const [i,id] of ['/left-filler','/filler'].entries()){
      const mesh=read(path+rows.find(r=>r.id===id).mesh).positions;
      for(const [x,z] of faces[i])assert.ok(mesh.some((v,k)=>k%3===0&&near(v,x)&&near(mesh[k+2],z)));
    }
    const cache=new Map();
    for(const [index,root] of ['long','middle','linen','0','1','2'].entries()){
      const original=index>=3,left=(index%3)*800;
      const rear=0,front=original?600:600-100*index;
      const [cx,cz]=original?[left+800,0]:contacts[index];
      const c=original?1:Math.cos(angles[index]),s=original?0:Math.sin(angles[index]);
      const panels=rows.filter(r=>!r.group && r.id.startsWith('/'+root+'/'));
      let travel=0;
      assert.ok(panels.length>0);
      for(const row of panels){
        if(!cache.has(row.mesh))cache.set(row.mesh,read(path+row.mesh).positions);
        const pts=cache.get(row.mesh),m=row.matrix;
        let min=Infinity,max=-Infinity;
        for(let i=0;i<pts.length;i+=3){
          const world=k=>m[k+12]+m[k]*pts[i]+m[k+4]*pts[i+1]+m[k+8]*pts[i+2];
          const x=world(0),z=world(2);
          const u=left+800+c*(x-cx)+s*(z-cz);
          const v=-s*(x-cx)+c*(z-cz);
          assert.ok(u>=left-.001 && u<=left+800.001,row.id+' width '+u);
          min=Math.min(min,v);max=Math.max(max,v);
        }
        assert.ok(min>=rear-.001 && max<=front+.001,row.id+' depth '+min+' / '+max);
        if(row.id==='/'+root+'/2'){close(min,rear);close(max,rear+9);}
        if(['/0','/1'].some(id=>row.id==='/'+root+id)){close(min,rear+9);close(max,front);}
        if(root==='linen')for(const track of Object.values(row.tracks)){
          for(const [x,y,z] of track){
            close(c*x+s*z,0);
            travel=Math.max(travel,-s*x+c*z);
          }
        }
      }
      if(root==='linen')close(travel,350);
    }
  }
});

test('Drawer assembly illustrations and screw totals agree with the exported kit',()=>{
  const asset=path=>readFileSync(new URL('../'+drawers.path+'exports/'+path,import.meta.url),'utf8');
  const kit={},used={};
  for(const line of asset('screws.csv').trim().split(/\r?\n/).slice(1)){
    const [,diameter,length,count]=line.split(',');
    const size=diameter+' × '+length;
    kit[size]=(kit[size]||0)+Number(count);
  }
  for(const step of steps){
    assert.match(step.draw(reference),/<rect/,step.title);
    for(const key of step.links)assert.ok(asset(guides[key][1]).length);
    const match=step.tag.match(/^(\d+) × (\d+ × \d+) mm/);
    if(match)used[match[2]]=(used[match[2]]||0)+Number(match[1]);
  }
  assert.deepEqual(used,kit);
  const holes=asset('post-drilling.csv').trim().split(/\r?\n/).slice(1);
  assert.equal(holes.length,kit['4 × 80']);
  const drilling=steps.find(step=>step.links.includes('drill')).draw();
  for(const hole of holes)assert.ok(drilling.includes(hole.split(',')[3]));
});

test('Side cleats take three wall screws and four staggered bottom screws',()=>{
  const {joinery,materials}=read(drawers.path+'manifest.json');
  for(const drawer of [0,1]){
    const heads=index=>joinery.assembly['/'+drawer+'/'+index].map(s=>s.head);
    for(const side of [2,3]){
      const wall=heads(side).filter(h=>h[1]===15).map(h=>h[0]).sort((a,b)=>a-b);
      assert.deepEqual(wall,[142.5,292.5,442.5]);
    }
    const bottom=heads(4);
    assert.equal(bottom.length,18);
    for(const x of [14,877]){
      const pilots=bottom.filter(h=>h[0]===x).map(h=>h[1]+1);
      assert.deepEqual(pilots,[67.5,217.5,367.5,517.5]);
    }
    for(const y of [14,569])assert.equal(bottom.filter(h=>h[1]===y).length,5);
  }
  assert.equal(materials.items.find(item=>item.id==='screw:4x40').required,112);
  assert.equal(Object.values(joinery.assembly).flat().length,148);
  assert.equal(steps[5].draw().match(/<circle /g).length,10);
  assert.equal(steps[7].draw().match(/<circle /g).length,18);
});

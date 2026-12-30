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

test('Wardrobe wall fit has a 400 mm linen bay tangent at its right corner',()=>{
  const project=projects.find(p=>p.id==='wardrobe');
  const model=read(project.path+'manifest.json');
  const wall=read(project.path+'meshes/curved-wall.json').positions;
  const at=x=>{
    let z=-Infinity;
    for(let i=0;i<wall.length;i+=3)if(wall[i]===x)z=Math.max(z,wall[i+2]);
    return z;
  };
  assert.equal(Math.abs(at(2400)),0);
  assert.equal(at(1400),-80);
  assert.ok(Math.abs(at(1600)+51.081825)<.00001);
  assert.ok(Math.abs(at(1600)+model.wallFit.leftGap)<.00001);
  for(let x=0;x<2400;x+=10)assert.ok(at(x)<at(x+10));
  for(const file of Object.values(model.sources)){
    const rows=read(project.path+file);
    const cache=new Map();
    function depth(row){
      if(!cache.has(row.mesh))cache.set(row.mesh,read(project.path+row.mesh).positions);
      const pts=cache.get(row.mesh), m=row.matrix;
      let lo=Infinity,hi=-Infinity;
      for(let i=0;i<pts.length;i+=3){
        const z=m[14]+pts[i]*m[2]+pts[i+1]*m[6]+pts[i+2]*m[10];
        lo=Math.min(lo,z);
        hi=Math.max(hi,z);
      }
      return [lo,hi];
    }
    const linen=rows.filter(r=>r.id.startsWith('/linen/')&&!r.group);
    assert.ok(linen.length>0);
    for(const r of linen){
      const [lo,hi]=depth(r);
      assert.ok(lo>=-0.001 && hi<=400.001,r.id+' '+lo+' '+hi);
      for(const track of Object.values(r.tracks))assert.ok(track.at(-1)[2]<=350);
    }
    for(const [id,size] of [['/linen/0',400],['/linen/1',400],['/2/1',600],['/0/1',600],['/1/1',600]]){
      assert.ok(Math.abs(depth(rows.find(r=>r.id===id))[1]-size)<0.001);
    }
    assert.deepEqual(depth(rows.find(r=>r.id==='/linen/2')),[0,9]);
  }
});

test('Angled wardrobe meets the wall tangent and filler closes both fronts',()=>{
  const path=projects.find(p=>p.id==='wardrobe').path;
  const {radius,angle,leftGap,face}=read(path+'manifest.json').wallFit;
  const near=(a,b)=>assert.ok(Math.abs(a-b)<0.001,a+' vs '+b);
  const s=Math.sin(angle),c=Math.cos(angle);
  near(radius*s,800);
  near(radius*(1-c),leftGap);
  const [a,b,e,d]=face;
  near(a[0],1600-450*s);near(a[1],450*c-leftGap);
  assert.deepEqual(b,[1600,400]);
  near(e[0],1600);
  near((d[0]-1600)*c+(d[1]+leftGap)*s,0);
  const dist=Math.hypot(b[0]-a[0],b[1]-a[1]);
  near(dist,57.4294);
  for(const [x,z] of [d,e])
    near(((x-a[0])*(b[1]-a[1])-(z-a[1])*(b[0]-a[0]))/dist,18);
  for(const file of Object.values(read(path+'manifest.json').sources)){
    const rows=read(path+file);
    const side=rows.find(r=>r.id==='/middle/1');
    const m=side.matrix;
    const vertices=read(path+side.mesh).positions;
    let min=Infinity,max=-Infinity;
    for(let i=0;i<vertices.length;i+=3){
      const world=k=>m[k+12]+m[k]*vertices[i]+m[k+4]*vertices[i+1]+m[k+8]*vertices[i+2];
      const x=world(0)-1600,z=world(2)+leftGap;
      const along=z*c-x*s;
      min=Math.min(min,along);max=Math.max(max,along);
      assert.ok(x*c+z*s<0.001);
    }
    near(min,9);near(max,450);
    const fill=read(path+rows.find(r=>r.id==='/filler').mesh).positions;
    for(const [x,z] of face)assert.ok(fill.some((v,i)=>i%3===0&&v===x&&fill[i+2]===z));
  }
});

test('500 mm left bay touches the wall and the bevelled filler joins both fronts',()=>{
  const path=projects.find(p=>p.id==='wardrobe').path;
  const manifest=read(path+'manifest.json');
  const {angle,radius,leftFace}=manifest.wallFit;
  const near=(a,b)=>assert.ok(Math.abs(a-b)<0.001,a+' vs '+b);
  const [a,b,e,d]=leftFace;
  const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
  near(length,63.80058);
  for(const [x,z] of [d,e])
    near(((x-a[0])*(b[1]-a[1])-(z-a[1])*(b[0]-a[0]))/length,18);
  const wall=read(path+'meshes/curved-wall.json').positions;
  const x0=2400-radius*Math.sin(2*angle),z0=radius*(Math.cos(2*angle)-1);
  assert.ok(wall.some((x,i)=>i%3===0&&Math.abs(x-x0)<.001&&Math.abs(wall[i+2]-z0)<.001));
  for(const file of Object.values(manifest.sources)){
    const rows=read(path+file);
    const mesh=read(path+rows.find(r=>r.id==='/left-filler').mesh).positions;
    for(const [x,z] of leftFace)assert.ok(mesh.some((v,i)=>i%3===0&&v===x&&mesh[i+2]===z));
    for(const [id,theta,corner,rear,depth] of [
      ['/long/1',2*angle,a,d,500],['/middle/0',angle,b,e,450]]){
      const side=rows.find(r=>r.id===id);
      const m=side.matrix,pts=read(path+side.mesh).positions;
      const co=Math.cos(theta),si=Math.sin(theta);
      near((rear[0]-corner[0])*co+(rear[1]-corner[1])*si,0);
      let found=false;
      for(let i=0;i<pts.length;i+=3){
        const world=k=>m[k+12]+m[k]*pts[i]+m[k+4]*pts[i+1]+m[k+8]*pts[i+2];
        const x=world(0),z=world(2);
        if(Math.hypot(x-corner[0],z-corner[1])<.001)found=true;
        assert.ok((z-corner[1])*co-(x-corner[0])*si<=.001);
      }
      assert.ok(found);
      if(id==='/long/1'){
        near(corner[0]+depth*si,x0);
        near(corner[1]-depth*co,z0);
        const back=rows.find(r=>r.id==='/long/2').matrix;
        near(back[12],x0);near(back[14],z0);
      }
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

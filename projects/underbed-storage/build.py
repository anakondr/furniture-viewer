"""Rebuild the concept from the repository root with CadQuery and ezdxf."""
from pathlib import Path
from datetime import datetime, timezone
import json, hashlib, csv
import cadquery as cq
import ezdxf

root = Path(__file__).parent
def save(path, value):
    file = root/path
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps(value, separators=(',',':'), ensure_ascii=False)+'\n')
    return path

width, slats, gap = 780, 24, 32
sw, st, rail, foot = 40, 18, 44, 80
channel = 120
length = slats*sw+(slats-1)*gap
height = 2*rail+st
stock, kerf = 2400, 3
board_width, strips = 169, 4
assert strips*sw+(strips-1)*kerf == board_width
parts, files, plans, items, finishes = [], [], [], [], {}
rows = []
def plank(name,l,w,h,count):
    stem = 'cnc/'+name
    path = root/'exports'/stem
    path.parent.mkdir(parents=True,exist_ok=True)
    solid = cq.Workplane('XY').box(l,w,h,centered=False)
    cq.exporters.export(solid,str(path)+'.stp',exportType='STEP')
    cq.exporters.export(solid,str(path)+'.stl')
    doc = ezdxf.new('R2010',units=4)
    doc.modelspace().add_lwpolyline([(0,0),(l,0),(l,w),(0,w)],close=True)
    doc.saveas(str(path)+'.dxf')
    bounds = cq.importers.importStep(str(path)+'.stp').val().BoundingBox()
    assert [round(bounds.xlen,4),round(bounds.ylen,4),round(bounds.zlen,4)]==[l,w,h]
    assert list(ezdxf.readfile(str(path)+'.dxf').modelspace())[0].get_points('xy')==[(0,0),(l,0),(l,w),(0,w)]
    vertices, triangles = solid.val().tessellate(.1)
    positions = [v for face in triangles for i in face for v in vertices[i].toTuple()]
    lines = [n for edge in solid.val().Edges() for vertex in edge.Vertices() for n in vertex.toTuple()]
    mesh = save(f'meshes/{name}.json',dict(positions=positions,colors=[220,177,121]*(len(positions)//3),
        lines=lines,lineColors=[102,71,44]*(len(lines)//3)))
    finishes[mesh]=dict(plank=True,thickness=h)
    box=f'0 0 {l+10} {w+10}'
    svg=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}"><rect x="5" y="5" width="{l}" height="{w}" fill="none" stroke="#223731" stroke-width="0.6"/></svg>'
    drawing=save(f'previews/{name}.json',dict(viewBox=box,unitsPerMm=1,layers=[dict(name='Outline',svg=svg)]))
    thumb=f'previews/{name}.svg'
    (root/thumb).write_text(svg.replace('fill="none"','fill="#dcb179"'))
    downloads={}
    for kind in ('dxf','stp','stl'):
        filename=stem+'.'+kind
        downloads[kind]='exports/'+filename
        files.append(dict(name=filename,url=downloads[kind],preview=drawing if kind=='dxf' else mesh,kind=kind))
    parts.append(dict(name=name,sheet=f'Pine {w}x{h}',quantity=count,thumbnail=thumb,canRotate=False,
                      finishedDimensions=[l,w],cuttingDimensions=[l,w],downloads=downloads))
    return name

slat=plank('Slat',width,sw,st,2*slats)
beam=plank('Rail',length,rail,rail,6)
pad=plank('Foot',foot,rail,rail,18)
for group in ([slat],[beam,pad]):
    selected=[p for p in parts if p['name'] in group]
    ripped=group==[slat]
    if ripped:
        selected[0]['sheet']=f'Spruce {board_width}x{st}'
    material=selected[0]['sheet']
    w,h=map(int,material.split()[1].split('x'))
    boards=[]
    for p in selected:
        size=p['cuttingDimensions'][0]
        for _ in range(p['quantity']):
            # Spread the feet evenly so each rail board has the same cut sequence.
            board=max((b for b in boards if b['offcut']>=size+kerf),
                      key=lambda b:b['offcut'],default=None)
            if board is None:
                board=dict(cuts=[],offcut=stock)
                boards.append(board)
            board['cuts'].append(dict(name=p['name'],length=size,start=stock-board['offcut'],part=p['name']+'.dxf'))
            board['offcut']-=size+kerf
            assert board['offcut']>=0
    plan=dict(type='plank',material=material,width=w,thickness=h,stockLength=stock,kerf=kerf)
    if ripped:
        # Each board yields four identical strips, all with the same crosscuts.
        assert len(boards)%strips==0 and all(b==boards[0] for b in boards)
        boards=boards[::strips]
        plan.update(stripWidth=sw,strips=strips)
    plans.append(dict(**plan,boards=boards))
    items.append(dict(id=material,name=f'{material.split()[0]} · {w} × {h} mm',group='Timber',detail=f'{stock} mm • finished section',
                     pack=1,buy=len(boards),required=len(boards),unit='plank',price=None,supplier='Choose supplier'))
    table=[['L','W','Q','Name','Thickness (mm)']]+[[*p['cuttingDimensions'],p['quantity'],p['name'],h] for p in selected]
    filename=f'{material.split()[0].lower()}-{w}x{h}'
    with (root/'exports'/(filename+'.csv')).open('w') as f:
        csv.writer(f,lineterminator='\n').writerows(table)
    files.append(dict(name=filename+'.csv',url='exports/'+filename+'.csv',kind='csv',preview=save('previews/'+filename+'.json',table)))
for size,count,detail in [(45,2*slats*3,'One per slat and rail crossing'),(70,18,'One through each foot into the rail')]:
    items.append(dict(id=str(size),name=f'4 × {size} mm countersunk wood screw',group='Provisional fixings',
        detail=detail,pack=1,buy=count,required=count,unit='screw',price=None,supplier='Choose supplier'))
for i,location in enumerate(('Left panel','Right panel')):
    key=f'/{i}'
    rows.append(dict(id=key,name=location,group=True,depth=0,visible=True))
    def add(name,x,y,z,along=False):
        matrix=([0,1,0,0,-1,0,0,0] if along else [1,0,0,0,0,1,0,0])+[0,0,1,0,
                x+(rail if along else 0)+i*(width+channel),y,z,1]
        # Convert the shop drawing to the viewer's Y-up coordinates.
        for j in range(0,16,4):
            matrix[j+1],matrix[j+2]=matrix[j+2],-matrix[j+1]
        track={0:[[0,step*({pad:0,beam:1,slat:2}[name]),0] for step in range(101)]}
        rows.append(dict(id=key+'/'+str(len(rows)),name=name,group=False,depth=1,visible=True,
                         mesh=f'meshes/{name}.json',matrix=matrix,tracks=track))
    for x in [18,(width-rail)//2,width-rail-18]:
        for y in [0,(length-foot)//2,length-foot]:
            add(pad,x,y,0,True)
        add(beam,x,0,rail,True)
    for j in range(slats):
        y=j*(sw+gap)
        add(slat,0,y,2*rail)
assembly=save('assembly.json',rows)
revision=hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
now=datetime.now(timezone.utc).isoformat()
dims=f'{width*2+channel} × {length} × {height} mm'
note='100 kg distributed target, unverified. Check bed fit and hardwood heating limits before cutting. Keep the centre channel clear.'
save('manifest.json',dict(built=now,modelSha256=revision,assemblies=[dict(name='Panels',roots=['/'+str(i) for i in range(2)],included=True)],
    sources=dict.fromkeys(['python','stp','dxf'],assembly),labels=['Separate layers'],values=[0],opacity=1,files=files,parts=parts,
    finishMeshes=finishes,plans=[],sheetLayouts=[],plankPlans=plans,materials=dict(checked=now[:10],items=items),
    description='Concept · '+dims,designNote=note,fittingViews=[['assembly','Panel layout'],['rips','Slat cuts']],view=[.53,.95,1]))
(root/'comparison').mkdir(exist_ok=True)
(root/'comparison/comparison.txt').write_text('All three DXF outlines and STEP dimensions match the rectangular blanks. The views share the same placement model. Fixings and pilot holes are excluded.\n')
catalog=Path('projects.json')
projects=[p for p in json.loads(catalog.read_text()) if p['id']!='underbed-storage']
projects.append(dict(id='underbed-storage',name='Underbed Storage',path='projects/underbed-storage/',description='Super king · ventilated support concept',
    parameters=dict(manufacturingType='Saw cutting',sawWidth=kerf),dimensions={'Overall concept':dims,'Each of two panels':f'{width} × {length} mm',
    'Clear centre channel':f'{channel} mm','Slats per panel':f'{slats} × {sw} mm wide','Slat gaps':f'{gap} mm','Rail section':f'{rail} × {rail} mm','Feet':'9 per panel · 18 total','Below rails':f'{rail} mm','Below slats':f'{2*rail} mm',
    'Distributed load target':'100 kg total · 50 kg per panel','Floor temperature cap':'30 °C (reported)',
    'Heating clearance':'Awaiting confirmation'},
    scenes=[dict(id='assembly',name='Platform',groups=['Panels'])],revision=revision[:12],pieces=sum(p['quantity'] for p in parts),
    sheetCuttingLists={},sheets=0,cover='previews/project.png',planks=sum(len(p['boards']) for p in plans)))
catalog.write_text(json.dumps(projects,separators=(',',':'))+'\n')

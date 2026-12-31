"""Rebuild the wall-fit preview from the original three 600 mm bays (mm)."""
from pathlib import Path
import json, math, hashlib, datetime

root = Path(__file__).resolve().parent
def read(path):
    return json.loads((root/path).read_text())
def write(path, data):
    (root/path).write_text(json.dumps(data, separators=(',',':'))+'\n')

span, rise = 1000, 80
radius = (span**2+rise**2)/(2*rise)
width, bay, height = 2400, 800, 2200
depth = 400
def gap(x):
    return radius-math.sqrt(radius**2-(width-x)**2)

long_depth,middle_depth=600,500
depths=[long_depth,middle_depth,depth]
# Each successive rear-right corner is one chord along the wall.
# The 100 mm step puts the next corner on the preceding side's extension.
step=middle_depth-depth
assert long_depth-middle_depth==step
turn=2*math.asin(math.hypot(bay,step)/(2*radius))
angle=math.atan2(step,bay)-turn/2
angles=[k*turn-angle for k in (2,1,0)]
contacts=[(width-radius*math.sin(k*turn),radius*(math.cos(k*turn)-1)) for k in (2,1,0)]
def world(i,u,v):
    # Local origin at the rear right, positive v towards the aisle.
    x,z=contacts[i]
    c,s=math.cos(angles[i]),math.sin(angles[i])
    return x+c*u-s*v,z+s*u+c*v

outlines=[[world(i,-bay,0),contacts[i],world(i,0,d),world(i,-bay,d)]
          for i,d in enumerate(depths)]
overall=max(x for outline in outlines for x,z in outline)-min(x for outline in outlines for x,z in outline)
thickness=18
def bridge(i):
    # Equal radii at the two front corners bisect the turn. Offset the
    # chord by the true panel thickness and intersect both cabinet sides.
    inset=thickness/math.cos(turn/2)
    return [outlines[i][2],outlines[i+1][3],
            world(i+1,-bay,depths[i+1]-inset),world(i,0,depths[i]-inset)]
faces=[bridge(i) for i in range(2)]
lengths=[math.dist(*face[:2]) for face in faces]
gaps=[[step,0] for d in depths]

def place(r,i):
    m=r['matrix']
    c,s=math.cos(angles[i]),math.sin(angles[i])
    m[12],m[14]=world(i,m[12]-(i+1)*bay,m[14])
    for k in [0,4,8]:
        m[k],m[k+2]=c*m[k]-s*m[k+2],s*m[k]+c*m[k+2]
    r['tracks']={key:[[c*x-s*z,y,s*x+c*z] for x,y,z in track]
                 for key,track in r['tracks'].items()}
    return r

# Include all bay endpoints and the measured point in the tessellation.
positions, lines = [], []
def quad(a,b,c,d):
    for pt in (a,b,c,a,c,d):
        positions.extend(pt)
def edge(a,b):
    lines.extend(a+b)
def section(x):
    z = round(-gap(x),6)
    return [(x,0,z),(x,height,z),(x,height,z-55),(x,0,z-55)]
samples=sorted({*range(-100,width+1,10),*(x for x,z in contacts)})
for x,next_x in zip(samples,samples[1:]):
    a,b=section(x),section(next_x)
    for i in range(4):
        quad(a[i-1],b[i-1],b[i],a[i])
        edge(a[i],b[i])
for x in (-100,width):
    a=section(x)
    quad(*(a if x==-100 else reversed(a)))
    for i in range(4):
        edge(a[i-1],a[i])
wall='meshes/curved-wall.json'
write(wall,dict(positions=positions,colors=[154,187,188]*(len(positions)//3),
                lines=lines,lineColors=[53,97,101]*(len(lines)//3)))

def make_panel(face,filename):
    global positions,lines
    positions,lines=[],[]
    bottom=[(x,0,z) for x,z in face]
    top=[(x,height,z) for x,z in face]
    quad(*bottom)
    quad(*reversed(top))
    for i in range(4):
        quad(bottom[i-1],bottom[i],top[i],top[i-1])
        edge(bottom[i-1],bottom[i])
        edge(top[i-1],top[i])
        edge(bottom[i],top[i])
    write(filename,dict(positions=positions,colors=[196,148,95]*(len(positions)//3),
                      lines=lines,lineColors=[112,69,38]*(len(lines)//3)))

filler='meshes/face-panel.json'
left_filler='meshes/left-face-panel.json'
make_panel(faces[1],filler)
make_panel(faces[0],left_filler)

def hanging(row):
    middle=row['id'].split('/')[1]=='1'
    prefix='/middle' if middle else '/long'
    r=dict(row,id=prefix+row['id'][2:])
    if r['group']:
        if r['id']==prefix:
            r['name']='Double hanging · 500 mm' if middle else 'Long hanging · 600 mm'
        return r
    m=r['matrix']=row['matrix'].copy()
    target=middle_depth if middle else long_depth
    delta=600-target
    if r['name']=='Plinth':
        m[14]-=delta
    elif r['name'] in ('Clothes Rail','Rail Socket'):
        m[14]-=delta/2
    elif r['name']!='Back':
        for k in [2,6,10]:
            m[k]*=(target-9)/591
    return place(r,1 if middle else 0)

def fit(row):
    r=dict(row,id=row['id'].replace('/2','/linen',1))
    if r['group']:
        if r['id']=='/linen':
            r['name']='Bed linen · 400 mm'
        return r
    # Transform depth only. Keep the back thickness, front setbacks and pin sizes.
    m=r['matrix']=row['matrix'].copy()
    delta=600-depth
    name=r['name']
    def shorten(back,run):
        factor=(run-delta)/run
        for index in [2,6,10]:
            m[index]*=factor
        m[14]=back+(m[14]-back)*factor
    if len(row['id'].split('/'))==3:
        if name=='Plinth' or (name=='Shelf Pin' and m[14]>300):
            m[14]-=delta
        elif name.endswith('shelf'):
            shorten(14,581)
        elif name not in ['Back','Shelf Pin']:
            shorten(9,591)
    else:
        if name=='Front':
            m[14]-=delta
        elif name!='Back':
            back,run={'Side Left':(50,540),'Side Right':(50,540),'Floor':(60,520),
                      'Removable Divider':(66,508)}.get(name,(40,550))
            shorten(back,run)
        r['tracks']={key:[[x,y,z*(550-delta)/550] for x,y,z in track]
                     for key,track in row['tracks'].items()}
    return place(r,2)

m=read('manifest.json')
for file in m['sources'].values():
    original=[r for r in read(file) if r['id'].split('/')[1] in ('0','1','2')]
    linen=[fit(r) for r in original if r['id'].split('/')[1]=='2']
    reference=dict(id='/wall',name='Convex wall',group=False,visible=True,depth=0,
                   mesh=wall,matrix=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],tracks={})
    hang=[hanging(r) for r in original if r['id'].split('/')[1]!='2']
    panel=dict(reference,id='/filler',name='Middle–right filler · 18 mm',mesh=filler)
    left_panel=dict(reference,id='/left-filler',name='Left–middle filler · 18 mm',mesh=left_filler)
    write(file,original+hang+linen+[left_panel,panel,reference])

revision=hashlib.sha256(Path(__file__).read_bytes()).hexdigest()[:12]
m.update(assemblies=[dict(name='Wardrobe',roots=['/0','/1','/2'],included=True),
                     dict(name='Wall fit',roots=['/long','/middle','/linen','/left-filler','/filler','/wall'],included=True)],
         view=[.47,.68,1],values=[0,0,0],
         description='600 / 500 / 400 mm deep · All three backs touch the wall',
         designNote=f'Wall fit preview · {math.degrees(turn):.2f}° between units. Cutting plans and hardware still show the original 600 mm design.',
         wallFit=dict(radius=radius,run=span,drop=rise,depth=depth,middleDepth=middle_depth,
                      longDepth=long_depth,angles=angles,turn=turn,contacts=contacts,faces=faces,rearGaps=gaps,plan='previews/wall-fit.svg'),
         built=datetime.datetime.now(datetime.timezone.utc).isoformat())
write('manifest.json',m)
projects=read('../../projects.json')
project=next(p for p in projects if p['id']=='wardrobe')
project.update(revision=revision,description='Walk-in wardrobe · Convex wall fit',
               scenes=[dict(id='assembly',name='Wall fit',groups=['Wall fit']),
                       dict(id='original',name='Original 600 mm',groups=['Wardrobe'])],
               dimensions={'Wall model':'Circular arc · three rear contacts','Setback at 1 m':'80 mm',
               'Radius':f'{radius:g} mm','Linen bay':f'{bay} × {depth} × {height} mm',
               'Double hanging':f'{bay} × {middle_depth} × {height} mm',
               'Long hanging':f'{bay} × {long_depth} × {height} mm',
               'Turn between units':f'{math.degrees(turn):.2f}°',
               'Bevel at each joint':f'{math.degrees(turn/2):.2f}°',
               'Left–middle panel':f'{lengths[0]:.1f} × {height} × {thickness} mm',
               'Middle–right panel':f'{lengths[1]:.1f} × {height} × {thickness} mm',
               'Width along tangent':f'{overall:.1f} mm',
               **{name+' rear gaps (L / R)':f'{l:.1f} / {r:.1f} mm'
                  for name,(l,r) in zip(['Long','Double','Linen'],gaps)},
               'Tray travel · preview':'350 mm'})
write('../../projects.json',projects)

# Plan view in the same coordinates as the 3D model.
scale=.407
def X(x):return 122+scale*x
def Y(z):return 410+scale*z
def path(coords):return ' '.join(f'{X(x):.2f},{Y(z):.2f}' for x,z in coords)
wall_line=[(x,-gap(x)) for x in samples]
plan=f'''<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="883" viewBox="0 0 1200 883">
<style>text{{font:19px sans-serif;fill:#183b36}}.key{{font:bold 15px sans-serif;letter-spacing:1.3px;fill:#297066}}.title{{font:bold 33px sans-serif}}.bay{{font:bold 23px sans-serif}}.dim{{fill:#a13d17;font:bold 19px sans-serif}}.note{{font:17px sans-serif}}</style>
<rect width="1200" height="883" fill="white"/>
<rect x="60" y="714" width="1080" height="155" rx="12" fill="#edf5f2"/>
<text x="75" y="47" class="key">WALK-IN WARDROBE   /   PLAN VIEW    ·    MILLIMETRES    ·    FIT PREVIEW</text>
<text x="75" y="98" class="title">Three wall contacts with a continuous front</text>
<text x="75" y="137">{overall:.1f} overall width along the right tangent   ·   2200 high   ·   {math.degrees(turn):.2f}° between units</text>
<polyline points="{path(wall_line)}" stroke="#9ec4c3" stroke-width="21" fill="none" transform="translate(0 -10.5)"/>
<polyline points="{path(wall_line)}" stroke="#376d6e" stroke-width="2" fill="none"/>
<text x="695" y="232" class="key">CONVEX WALL   /   R {radius:g}</text>
<text x="695" y="264">80 mm setback over the first metre</text>
<path d="M850 284 L850 {Y(-gap(1788))-15}" stroke="#376d6e" stroke-width="2"/>
'''
for i,(d,title,fill) in enumerate(zip(depths,['Long hanging','Double hanging','Bed linen'],['#eedbc0','#f7e7cf','#d3e8dd'])):
    x,z=world(i,-bay/2,d/2)
    plan+=f'''<polygon points="{path(outlines[i])}" fill="{fill}" stroke="#58412f" stroke-width="2"/>
<g transform="translate({X(x)} {Y(z)}) rotate({math.degrees(angles[i])})" text-anchor="middle">
<text y="-6" class="bay">{title}</text><text y="28">800 × {d}</text></g>'''
    plan+=f'<polyline points="{path([world(i,-bay,-step),outlines[i][0]])}" fill="none" stroke="#a13d17" stroke-dasharray="4 3" stroke-width="2"/>'
    x,z=world(i,-bay+25,-step/2)
    plan+=f'<text x="{X(x)}" y="{Y(z)+9}" class="dim">{step}</text>'
for x,z in contacts:
    plan+=f'<circle cx="{X(x)}" cy="{Y(z)}" r="7" fill="#ac451d"/>'
for i,face in enumerate(faces):
    x,z=[sum(pair)/2 for pair in zip(*face[:2])]
    plan+=f'''<polygon points="{path(face)}" stroke="#a13d17" fill="#d66328" stroke-width="2"/>
<path d="M{X(x)} {Y(z)} V633" stroke="#a13d17" stroke-width="2"/>
<text x="{X(x)}" y="662" text-anchor="middle" class="dim">{lengths[i]:.1f} mm face panel</text>'''
plan+=f'''<text x="90" y="750" class="key">ORANGE DOTS   /   REAR CONTACTS</text>
<text x="90" y="783" class="note">Each back touches the wall at the right corner and clears it by 100 mm at the left, measured along the side.</text>
<text x="90" y="818" class="note">Both panels are 18 mm thick and 2200 mm high. Bevel each edge {math.degrees(turn/2):.2f}° from square to split the turn evenly.</text>
<text x="90" y="848" class="note">Panel widths are front measurements. Verify the wall profile and available width before cutting.</text>
</svg>'''
(root/m['wallFit']['plan']).write_text(plan)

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
# Anchor the linen bay's rear-right corner. The vector to the next
# rear-right corner is a chord of the wall, with a 100 mm depth step.
step=middle_depth-depth
angle=math.atan2(step,bay)-math.asin(math.hypot(bay,step)/(2*radius))
c,s=math.cos(angle),math.sin(angle)
def world(x,z):
    return width+c*(x-width)+s*z, -s*(x-width)+c*z

# Wall in cabinet coordinates, measured perpendicular to the fronts.
def wall_z(x):
    return math.sqrt(radius**2-(x-width-radius*s)**2)-radius*c
gaps=[[round(depth-d-wall_z(x),6) for x in (i*bay,(i+1)*bay)]
      for i,d in enumerate(depths)]
assert min(min(pair) for pair in gaps)>=0
overall=world(width,depth)[0]-world(0,depth-long_depth)[0]

def place(r,target):
    m=r['matrix']
    m[12],m[14]=world(m[12],m[14]+depth-target)
    for i in [0,4,8]:
        m[i],m[i+2]=c*m[i]+s*m[i+2],-s*m[i]+c*m[i+2]
    r['tracks']={key:[[c*x+s*z,y,-s*x+c*z] for x,y,z in track]
                 for key,track in r['tracks'].items()}
    return r

# A vertical circular wall, tangent to the back plane at the last corner.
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
samples=sorted({*range(-100,width+1,10),world(width-bay,-step)[0]})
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
    return place(r,target)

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
    return place(r,depth)

m=read('manifest.json')
for file in m['sources'].values():
    original=[r for r in read(file) if r['id'].split('/')[1] in ('0','1','2')]
    linen=[fit(r) for r in original if r['id'].split('/')[1]=='2']
    reference=dict(id='/wall',name='Convex wall',group=False,visible=True,depth=0,
                   mesh=wall,matrix=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],tracks={})
    hang=[hanging(r) for r in original if r['id'].split('/')[1]!='2']
    write(file,original+hang+linen+[reference])

revision=hashlib.sha256(Path(__file__).read_bytes()).hexdigest()[:12]
m.update(assemblies=[dict(name='Wardrobe',roots=['/0','/1','/2'],included=True),
                     dict(name='Wall fit',roots=['/long','/middle','/linen','/wall'],included=True)],
         view=[.47,.68,1],values=[0,0,0],
         description='600 / 500 / 400 mm deep · Flush fronts · 2400 mm run',
         designNote=f'Wall fit preview · {math.degrees(angle):.2f}° to the right tangent. Cutting plans and hardware still show the original 600 mm design.',
         wallFit=dict(radius=radius,run=span,drop=rise,depth=depth,middleDepth=middle_depth,
                      longDepth=long_depth,angle=angle,rearGaps=gaps,plan='previews/wall-fit.svg'),
         built=datetime.datetime.now(datetime.timezone.utc).isoformat())
write('manifest.json',m)
projects=read('../../projects.json')
project=next(p for p in projects if p['id']=='wardrobe')
project.update(revision=revision,description='Walk-in wardrobe · Convex wall fit',
               scenes=[dict(id='assembly',name='Wall fit',groups=['Wall fit']),
                       dict(id='original',name='Original 600 mm',groups=['Wardrobe'])],
               dimensions={'Wall model':'Circular arc · tangent at right','Setback at 1 m':'80 mm',
               'Radius':f'{radius:g} mm','Linen bay':f'{bay} × {depth} × {height} mm',
               'Double hanging':f'{bay} × {middle_depth} × {height} mm',
               'Long hanging':f'{bay} × {long_depth} × {height} mm',
               'Front alignment':'Flush · 2400 mm · no fillers',
               'Angle to tangent at right':f'{math.degrees(angle):.2f}°',
               'Width along tangent':f'{overall:.1f} mm',
               **{name+' rear gaps (L / R)':f'{l:.1f} / {r:.1f} mm'
                  for name,(l,r) in zip(['Long','Double','Linen'],gaps)},
               'Tray travel · preview':'350 mm'})
write('../../projects.json',projects)

# Draw in the common front coordinate system, with the aisle below.
scale=.425
def X(x):return 90+scale*x
def Y(z):return 465+scale*z
def path(coords):return ' '.join(f'{X(x):.2f},{Y(z):.2f}' for x,z in coords)
wall_line=[(x,wall_z(x)) for x in range(0,width+1,10)]
plan=f'''<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="883" viewBox="0 0 1200 883">
<style>text{{font:19px sans-serif;fill:#183b36}}.key{{font:bold 15px sans-serif;letter-spacing:1.3px;fill:#297066}}.title{{font:bold 33px sans-serif}}.bay{{font:bold 23px sans-serif}}.dim{{fill:#a13d17;font:bold 19px sans-serif}}.note{{font:17px sans-serif}}</style>
<rect width="1200" height="883" fill="white"/>
<rect x="60" y="714" width="1080" height="155" rx="12" fill="#edf5f2"/>
<text x="75" y="47" class="key">WALK-IN WARDROBE   /   PLAN VIEW    ·    MILLIMETRES    ·    FIT PREVIEW</text>
<text x="75" y="98" class="title">One straight front across three stepped backs</text>
<text x="75" y="137">2400 wide × 2200 high   ·   {math.degrees(angle):.2f}° to the wall tangent at the right corner</text>
<polyline points="{path(wall_line)}" stroke="#9ec4c3" stroke-width="21" fill="none" transform="translate(0 -10.5)"/>
<polyline points="{path(wall_line)}" stroke="#376d6e" stroke-width="2" fill="none"/>
<text x="695" y="232" class="key">CONVEX WALL   /   R {radius:g}</text>
<text x="695" y="264">80 mm setback over the first metre</text>
<path d="M850 284 L850 {Y(wall_z(1788))-15}" stroke="#376d6e" stroke-width="2"/>
'''
for i,(d,title,fill) in enumerate(zip(depths,['Long hanging','Double hanging','Bed linen'],['#eedbc0','#f7e7cf','#d3e8dd'])):
    x=i*bay
    mid=X(x+bay/2)
    y=Y(depth-d)
    l,r=gaps[i]
    plan+=f'''<rect x="{X(x)}" y="{y}" width="{bay*scale}" height="{d*scale}" fill="{fill}" stroke="#58412f" stroke-width="2"/>
<g text-anchor="middle"><text x="{mid}" y="{y+d*scale/2-5}" class="bay">{title}</text>
<text x="{mid}" y="{y+d*scale/2+31}">800 × {d}</text>
<text x="{mid}" y="811" class="key">{title.upper()}</text><text x="{mid}" y="844">{l:.1f} left   /   {r:.1f} right</text></g>'''
    for end,v in enumerate((l,r)):
        u=X(x+end*bay)
        top=Y(wall_z(x+end*bay))
        if not v:
            plan+=f'<circle cx="{u}" cy="{y}" r="7" fill="#ac451d"/>'
        elif not end:
            plan+=f'<path d="M{u} {top} V{y} m-6 0 h12 M{u-6} {top} h12" stroke="#a13d17" stroke-width="2"/><text x="{u+13}" y="{(top+y)/2+10}" class="dim">{v:.1f}</text>'
plan+=f'''<path d="M90 635 H1110" stroke="#20614f" stroke-width="6"/>
<text x="600" y="677" text-anchor="middle" class="bay">2400 mm flush front   ·   no fillers</text>
<text x="90" y="755" class="note">Rear gaps measured perpendicular to the fronts. Orange dots mark wall contacts. Check the curve on site.</text>
</svg>'''
(root/m['wallFit']['plan']).write_text(plan)

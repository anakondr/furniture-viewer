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

middle_depth, thickness = 450, 18
contact=width-bay
left=gap(contact)
angle=math.asin(bay/radius)
c,s=math.cos(angle),math.sin(angle)
def rotate(x,z):
    return contact+c*(x-contact)-s*z, -left+s*(x-contact)+c*z

# The left unit stays square. Its right side just meets the middle front corner.
shift=rotate(bay,middle_depth)[0]-bay
front=rotate(contact,middle_depth)
end=(contact,depth)
face_length=math.dist(front,end)
tilt=math.atan2(end[1]-front[1],end[0]-front[0])
# Offset the face by its true thickness and intersect with each cabinet side.
back=rotate(contact,middle_depth-thickness/math.cos(angle-tilt))
back_end=(contact,depth-thickness/math.cos(tilt))
face=[front,end,back_end,back]
identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]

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
for x in range(-60,width,10):
    a,b=section(x),section(x+10)
    for i in range(4):
        quad(a[i-1],b[i-1],b[i],a[i])
        edge(a[i],b[i])
for x in (-60,width):
    a=section(x)
    quad(*(a if x==-60 else reversed(a)))
    for i in range(4):
        edge(a[i-1],a[i])
wall='meshes/curved-wall.json'
write(wall,dict(positions=positions,colors=[154,187,188]*(len(positions)//3),
                lines=lines,lineColors=[53,97,101]*(len(lines)//3)))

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
filler='meshes/face-panel.json'
write(filler,dict(positions=positions,colors=[196,148,95]*(len(positions)//3),
                  lines=lines,lineColors=[112,69,38]*(len(lines)//3)))

def hanging(row):
    middle=row['id'].split('/')[1]=='1'
    prefix='/middle' if middle else '/long'
    r=dict(row,id=prefix+row['id'][2:])
    if r['group']:
        if r['id']==prefix:
            r['name']='Double hanging · 450 mm' if middle else 'Long hanging · 600 mm'
        return r
    m=r['matrix']=row['matrix'].copy()
    if not middle:
        m[12]+=shift
        return r
    delta=600-middle_depth
    if r['name']=='Plinth':
        m[14]-=delta
    elif r['name'] in ('Clothes Rail','Rail Socket'):
        m[14]-=delta/2
    elif r['name']!='Back':
        for k in [2,6,10]:
            m[k]*=(middle_depth-9)/591
    for i in [0,4,8]:
        m[i],m[i+2]=c*m[i]-s*m[i+2],s*m[i]+c*m[i+2]
    m[12],m[14]=rotate(m[12],m[14])
    return r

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
    return r

m=read('manifest.json')
for file in m['sources'].values():
    original=[r for r in read(file) if r['id'].split('/')[1] in ('0','1','2')]
    linen=[fit(r) for r in original if r['id'].split('/')[1]=='2']
    reference=dict(id='/wall',name='Convex wall',group=False,visible=True,depth=0,
                   mesh=wall,matrix=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],tracks={})
    hang=[hanging(r) for r in original if r['id'].split('/')[1]!='2']
    panel=dict(reference,id='/filler',name='Face panel · 18 mm',mesh=filler)
    write(file,original+hang+linen+[panel,reference])

revision=hashlib.sha256(Path(__file__).read_bytes()).hexdigest()[:12]
m.update(assemblies=[dict(name='Wardrobe',roots=['/0','/1','/2'],included=True),
                     dict(name='Wall fit',roots=['/long','/middle','/linen','/filler','/wall'],included=True)],
         view=[.47,.68,1],values=[0,0,0],
         description=f'450 mm middle · {face_length:.1f} mm face panel · 400 mm linen · {left:.1f} mm rear-left gap',
         designNote='Circular wall preview. Parts, cutting plans and hardware refer to the original 600 mm design.',
         wallFit=dict(radius=radius,run=span,drop=rise,depth=depth,leftGap=left,middleDepth=middle_depth,angle=angle,shift=shift,face=face,plan='previews/wall-fit.svg'),
         built=datetime.datetime.now(datetime.timezone.utc).isoformat())
write('manifest.json',m)
projects=read('../../projects.json')
project=next(p for p in projects if p['id']=='wardrobe')
project.update(revision=revision,description='Walk-in wardrobe · Convex wall fit',
               scenes=[dict(id='assembly',name='Wall fit',groups=['Wall fit']),
                       dict(id='original',name='Original 600 mm',groups=['Wardrobe'])],
               dimensions={'Wall model':'Circular arc · tangent at right','Setback at 1 m':'80 mm',
               'Radius':f'{radius:g} mm','Linen bay':f'{bay} × {depth} × {height} mm',
               'Rear left gap':f'{left:.1f} mm','Rear right gap':'0 mm',
               'Double hanging':f'800 × {middle_depth} × {height} mm',
               'Middle angle':f'{math.degrees(angle):.2f}°','Face panel':f'{face_length:.1f} × {height} × {thickness} mm',
               'Left unit moved left':f'{-shift:.1f} mm','Overall width':f'{width-shift:.1f} mm',
               'Tray travel · preview':'350 mm'})
write('../../projects.json',projects)

def points(coords):
    return ' '.join(f'{x:.4f},{z:.4f}' for x,z in coords)
middle=[rotate(x,z) for x,z in [(bay,0),(contact,0),(contact,middle_depth),(bay,middle_depth)]]
detail=[(100+(x-front[0])*5,825+(z-front[1])*5) for x,z in face]
plan=f'''<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="945" viewBox="0 0 1200 945">
<style>text{{font:18px sans-serif;fill:#183b36}}.key{{font:bold 15px sans-serif;letter-spacing:1.2px;fill:#297066}}.title{{font:bold 32px sans-serif}}.bay{{font:bold 21px sans-serif;text-anchor:middle}}.dim{{fill:#ad4219;font:bold 19px sans-serif}}.mark{{stroke:#ad4219;stroke-width:2;fill:none}}.note{{font:16px sans-serif}}</style>
<rect width="1200" height="945" fill="#fff"/>
<text x="65" y="46" class="key">WALK-IN WARDROBE   /   PLAN VIEW    ·    DIMENSIONS IN MM    ·    FIT PREVIEW</text>
<text x="65" y="96" class="title">Curved wall   /   {width-shift:.1f} overall width</text>
<g transform="translate(100 380) scale(.43)">
<path d="M-60 {-gap(-60)} A{radius} {radius} 0 0 0 {width} 0 v-55 A{radius} {radius} 0 0 1 -60 {-gap(-60)-55} Z" fill="#9ec4c3" stroke="#376d6e" stroke-width="3"/>
<g stroke="#58412f" stroke-width="3">
<rect x="{shift}" width="800" height="600" fill="#eedbc0"/>
<polygon points="{points(middle)}" fill="#f7e7cf"/>
<rect x="{contact}" width="800" height="{depth}" fill="#d3e8dd"/>
<polygon points="{points(face)}" fill="#d66328"/></g>
<path d="M{contact-52*c} {-left-52*s} l{-52*s} {52*c} l{52*c} {52*s}" stroke="#297066" fill="none" stroke-width="4"/>
</g>
<text x="450" y="157" class="key">CIRCULAR WALL   ·   R {radius:g}</text>
<text x="450" y="189">80 mm setback 1,000 mm left of the right corner</text>
<text x="115" y="358" class="note">Remaining space behind long hanging</text>
<path class="mark" d="M788 358V380 M782 358H795 M782 380H795 M788 358V272H806"/>
<text x="818" y="277" class="dim">{left:.1f} mm</text>
<circle cx="1132" cy="380" r="5" fill="#ad4219"/>
<path class="mark" d="M1132 380V272H1114"/>
<text x="1105" y="277" text-anchor="end" class="dim">0 mm</text>
<g text-anchor="middle">
<text x="250" y="491" class="bay">Long hanging</text><text x="250" y="525">800 × 600</text>
<text x="250" y="563" class="note">Moved left {abs(shift):.1f}</text>
<g transform="translate(605 428) rotate({math.degrees(angle)})">
<text y="-9" class="bay">Double hanging</text><text y="24">800 × {middle_depth}   ·   {math.degrees(angle):.2f}°</text></g>
<text x="960" y="458" class="bay">Bed linen</text><text x="960" y="490">800 × {depth}</text>
</g>
<path d="M776 548V605H799" class="mark"/>
<text x="811" y="612" class="dim">{face_length:.1f} mm face panel</text>
<rect x="64" y="667" width="1072" height="245" rx="10" fill="#edf5f2"/>
<text x="95" y="706" class="key">FACE PANEL   /   ENLARGED SECTION FROM ABOVE</text>
<polygon points="{points(detail)}" fill="#f3bf93" stroke="#ad4219" stroke-width="2"/>
<text x="250" y="792" class="bay">{thickness} thick</text>
<text x="250" y="879" text-anchor="middle">Front edge {face_length:.1f}</text>
<text x="452" y="751">Full height {height}   ·   Rear edge {math.dist(back,back_end):.1f}</text>
<text x="452" y="788">The middle unit meets the wall at 90° to the local tangent.</text>
<text x="452" y="824">The filler bridges the front corners with bevelled ends.</text>
<text x="452" y="866" class="dim">Check the actual curve and scribe the panel on site.</text>
</svg>'''
(root/m['wallFit']['plan']).write_text(plan)

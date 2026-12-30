import {frameMembers,envelope} from './frame.js?v=measure-186';
// Technical illustrations are schematic. All callouts use finished millimetres.
const ink='#24493e', orange='#bc4917', pine='#ebc799', ply='#f5e3c7', green='#89c4a9', steel='#adc5cf';
const rect=(x,y,w,h,fill=ply,stroke=ink,extra='')=>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" ${extra}/>`;
const line=(x,y,u,v,color=ink,dash='')=>
  `<path d="M${x} ${y} L${u} ${v}" stroke="${color}" stroke-dasharray="${dash||'none'}"/>`;
const label=(x,y,t,color=ink,size=18,anchor='middle')=>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="600" text-anchor="${anchor}" fill="${color}">${t}</text>`;
const dot=(x,y,r=6)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="white" stroke="${orange}" stroke-width="3"/>${line(x-r*.6,y,x+r*.6,y,orange)}${line(x,y-r*.6,x,y+r*.6,orange)}`;
const row=(xs,draw)=>xs.map(draw).join('');
const hdim=(x,end,y,t)=>line(x,y,end,y)+line(x,y-7,x,y+7)+line(end,y-7,end,y+7)+label((x+end)/2,y-10,t);
const vdim=(x,y,end,t)=>line(x,y,x,end)+line(x-6,y,x+6,y)+line(x-6,end,x+6,end)+label(x+14,(y+end)/2+6,t,ink,17,'start');
const group=(x,y,content,rotation=0)=>`<g transform="translate(${x} ${y}) rotate(${rotation})">${content}</g>`;
// Longitudinal section of a countersunk screw. Head at the local origin.
function screw(x,y,length,rotation=0){
 const body=`<path d="M0 -11 L12 -4 H${length-12} L${length} 0 L${length-12} 4 H12 L0 11Z" fill="#ffb263" stroke="${orange}"/>`;
 let thread='';
 for(let i=17;i<length-12;i+=8)thread+=line(i,-6,i+4,6,orange);
 return group(x,y,body+thread,rotation);
}
function box(x,y,w,h,dx,dy,fill){
 const path=(d,c)=>`<path d="M${d}Z" fill="${c}" stroke="${ink}"/>`;
 return group(x,y,path(`0 0 l${dx} ${dy} h${w} l${-dx} ${-dy}`,'#fff1d9')+
  path(`${w} 0 l${dx} ${dy} v${h} l${-dx} ${-dy}`,'#c69e69')+rect(0,0,w,h,fill));
}
function frame({measurements:m,railHeight}){
 const {width,depth,clear}=envelope(m);
 const scale=.35, dx=.123, dy=.074, left=51, floor=248;
 // Looking down from the front right. Draw rear, end and front members
 // in sequence, with the continuous rails meeting the centre posts.
 const rightCorner=member=>member.start[0]===width-m.post;
 const members=frameMembers(m,railHeight).sort((a,b)=>
  a.start[2]-b.start[2] || rightCorner(a)-rightCorner(b) || a.start[1]-b.start[1] || a.start[0]-b.start[0]);
 const centre=left+(m.post+m.left_opening)*scale;
 const frontRight=left+width*scale;
 const opening=left+m.post*scale;
 const next=centre+m.centre_post_width*scale;
 const end=frontRight-m.post*scale;
 const mid=(centre+next)/2;
 return label(480,29,'Existing frame  /  lower section only')+
  row(members,({start:[x,y,z],size:[w,h,d]})=>{
   const offset=depth-z-d;
   return box(left+x*scale+offset*dx,floor-(y+h)*scale-offset*dy,
    w*scale,h*scale,d*dx,-d*dy,w===m.centre_post_width&&h===clear?'#cb8751':pine);
  })+
  hdim(opening,centre,282,m.left_opening)+hdim(next,end,282,m.right_opening)+
  line(mid,226,mid,310,orange)+label(mid,335,'Front centre post',orange)+
  line(frontRight+12,254,frontRight+12+dx*m.inside_depth,254-dy*m.inside_depth)+
  label(875,251,m.inside_depth+' deep')+
  label(787,319,clear+' clear height',ink,17);
}
function postDrilling(){
 // Four drawing units per mm. Show the plank footprint on the post
 // and a horizontal slice through the joint at either hole.
 const side=42*4, pilot=38*4;
 return label(194,32,'Outside face of post')+label(661,32,'Top section through either hole')+
  rect(110,55,side,232,pine)+rect(110,87,side,side,'none',orange,'stroke-dasharray="6 5"')+
  line(194,55,194,255,ink,'5 6')+hdim(110,194,84,'21')+
  dot(194,129,9)+dot(194,213,9)+
  line(203,129,300,129,orange)+label(307,135,'152.5',orange,18,'start')+
  line(203,213,300,213,orange)+label(307,219,'131.5',orange,18,'start')+
  hdim(110,278,290,'42')+label(194,333,'Hole heights above floor (mm)',orange,17)+
  rect(441,87,side,side,pine)+rect(609,87,246,side,green)+
  rect(441,162,side,18,'white')+rect(609,166,pilot,10,'white')+
  line(414,171,783,171,orange,'7 4')+
  label(525,133,'Ø4.5 through')+label(730,133,'Ø2.5 pilot')+
  label(525,220,'Post 42 × 42')+label(692,220,'Plank 42 × 42',ink,16)+
  hdim(441,609,79,'42')+vdim(877,87,255,'42')+
  line(609,260,609,308)+line(609+pilot,181,609+pilot,308,orange,'5 5')+
  hdim(609,609+pilot,302,'38')+label(685,333,'Pilot depth only',orange,17);
}
function postScrews(){
 return label(480,32,'Side view  /  drive from the outside at both ends')+
  rect(99,64,112,234,pine)+rect(749,64,112,234,pine)+
  rect(211,122,538,112,green)+label(480,183,'900 × 42 × 42 backing plank')+
  label(249,112,'W2')+label(710,112,'W1')+
  row([150,206],y=>screw(99,y,213)+screw(861,y,213,180))+
  label(155,93,'Front')+label(805,93,'Rear')+
  label(480,259,'Centre 142 above floor')+label(480,287,'Bottom 121   ·   Top 163',ink,17)+
  label(480,334,'2 × 4 × 80 at each end    /    3 planks    /    12 screws',orange,20);
}
function supports(){
 return label(348,32,'Support seen from inside a drawer opening')+
  rect(55,58,39,222,pine)+rect(607,58,39,222,pine)+
  rect(55,58,591,20,pine)+rect(55,260,591,20,pine)+
  rect(72,90,574,170,'#8ac7adcc')+
  row([82,632],x=>dot(x,133)+dot(x,231))+
  label(352,151,'966 × 234 × 15   ·   Face A')+
  label(352,189,'12 and 945 from the front end',orange)+
  label(352,226,'Rest on the rail  ↓')+label(347,53,'2 clear above',orange,16)+
  label(93,311,'Front')+label(603,311,'Rear')+
  label(810,53,'Screw section')+rect(720,96,55,150,green)+rect(775,96,146,150,pine)+
  screw(720,171,147)+label(850,133,'Post')+label(807,278,'15 + 25 into post')+
  label(485,343,'Two screws at each end of each support',orange);
}
function slide(moving){
 const scale=755/(moving?585:966);
 const start=moving?70:70-scale;
 const xs=moving?[62,260,548]:[98,258,482];
 const src=moving?'Drawer side  /  outer face':'Support  /  face A';
 return label(480,35,src)+rect(70,78,755,206,moving?ply:green)+
  rect(start,153,600*scale,48,steel)+rect(start,161,600*scale,32,'#dae8ee')+
  line(65,177,833,177,orange,'6 5')+
  row(xs,n=>{
    const x=70+n*scale;
    return line(x,116,x,169,orange)+label(x,108,n,orange)+dot(x,177,7);
  })+vdim(865,177,284,moving?'90':'100')+
  label(112,253,'Front')+label(786,253,'Rear')+
  label(450,321,'Measure all centres from the front edge  ·  Verify actual slots first',ink,18);
}
function cleats(){
 return label(295,33,'Inside a drawer  /  looking down')+
  rect(72,67,439,234,ply)+rect(86,81,411,206,green)+rect(115,110,353,148,'#fbfaf6')+
  line(115,81,115,287)+line(468,81,468,287)+label(291,102,'813')+label(291,280,'813')+
  group(107,185,label(0,0,'585'),-90)+group(489,185,label(0,0,'585'),-90)+
  row([142.5,292.5,442.5],n=>dot(79,81+n*206/585,5)+dot(504,81+n*206/585,5))+
  row([121.5,311.5,501.5,691.5],n=>dot(115+n*353/813,74,5))+
  label(291,161,'3 through each side',orange)+label(291,191,'4 through the back',orange)+
  label(291,224,'Front in step 7',ink,16)+label(291,333,'Front')+
  label(737,33,'Cross-section')+rect(611,75,70,202,ply)+
  rect(681,143,180,134,green)+screw(611,210,180)+
  hdim(681,861,129,'40 inward')+vdim(876,143,277,'30')+
  label(735,314,'Flush lower edges',orange);
}
function front(){
 return label(480,35,'Outside face A  /  dashed outline is the drawer body')+
  rect(90,91,778,182,ply)+rect(109,95,740,174,'none',ink,'stroke-dasharray="7 5"')+
  rect(431,139,96,27,'white',ink,'rx="13"')+
  row([199.5,389.5,579.5,769.5],n=>dot(90+n*.803,257))+
  label(480,81,'5 above')+label(480,305,'5 below')+
  label(63,184,'23')+label(899,184,'23')+
  label(480,339,'Four screws into the front bottom cleat  ·  20 above the lower edge',orange,17);
}
function bottom(){
 return label(480,33,'Face B up  /  screw down from inside')+
  rect(168,62,520,258,ply)+rect(177,71,502,240,'#edf4ec')+
  rect(201,95,454,192,'none',ink,'stroke-dasharray="6 4"')+
  row([65.5,255.5,445.5,635.5,825.5],n=>dot(177+n*502/891,83)+dot(177+n*502/891,299))+
  row([66.5,216.5,366.5,516.5],n=>dot(189,71+n*240/583)+dot(667,71+n*240/583))+
  label(428,147,'4 per side  ·  5 front  ·  5 back',orange)+
  label(428,185,'891 × 583 × 15')+label(428,216,'1 mm gap on all edges')+
  rect(745,176,146,108,green)+rect(745,122,146,54,ply)+screw(818,122,144,90)+
  label(818,92,'4 × 40',orange)+label(822,316,'Cleat');
}
function corners(){
 return label(236,37,'Corner posts  /  top view')+rect(53,82,366,201,ply)+rect(68,97,336,171,'white')+
  row([[68,97,'A'],[354,97,'B'],[68,230,'B'],[354,230,'A']],([x,y,t])=>rect(x,y,50,38,green)+label(x+25,y+26,t))+
  label(236,72,'Back')+label(236,312,'Front')+
  label(699,37,'Two screws through each adjoining wall')+
  row([501,732],(x,i)=>rect(x,76,59,215,green)+rect(x+59,76,23,215,ply)+
    row(i?[30,110]:[80,140],h=>screw(x+82,291-h*1.3,65,180)+label(x+92,297-h*1.3,h,orange,17,'start'))+
    rect(x-5,291,105,15,pine)+label(x+55,338,i?'Front / back':'Side'));
}
function completed(){
 return label(480,35,'Front view  /  check both closed drawers')+
  rect(42,73,876,34,pine)+rect(42,254,876,34,pine)+
  row([42,468,894],x=>rect(x,73,24,215,pine))+
  row([74,500],x=>rect(x,115,386,131,ply)+rect(x+156,146,74,20,'white',ink,'rx="10"')+
    label(x+193,215,'969 × 226'))+
  label(480,327,'5 mm clear on all four edges of each front',orange,20);
}

export const guides={
 posts:['Post dimensions','fitting/posts.svg'],drill:['Post drilling CSV','post-drilling.csv'],
 support:['Support drawing','fitting/support.svg'],side:['Drawer slide drawing','fitting/side.svg'],
 runners:['Runner centres CSV','runner-fitting.csv'],cleats:['Cleat pilot chart','fitting/cleats.svg'],
 front:['Front drilling diagram','fitting/front.svg'],screws:['Screw list CSV','screws.csv']
};
export const steps=[
 {title:'Check the bed frame',tag:'Before drilling',draw:frame,links:['screws','posts'],actions:[
  'Identify the six existing 42 × 42 posts. The two centre posts fit between the rails. At the front and rear there is a left post, a centre post and a right post. Keep the bed frame intact.',
  'Measure both openings and check the rails are level. The plan assumes 979 wide, 236 high and 900 clear between front and rear posts. Locate all existing bolts and fittings.',
  'Confirm an approved slide for a 923 mm wide drawer before cutting. The illustrated GTV PK-PRO-H45-600 has a 600 mm drawer width limit. Its 50 kg rating does not apply here.'
 ],check:'Get the bed maker’s approval for drilling the posts and the proposed end-grain fixings. Stop if the frame differs, hardware is in the way or the fixing method is unapproved.'},
 {title:'Mark and drill the posts',tag:'6 posts · 12 holes',draw:postDrilling,links:['posts','drill'],actions:[
  'Both posts and planks have a 42 × 42 mm section. After approval, clamp a 900 mm backing plank between each matching pair of posts. Mark W2 at the front. Set the lower edge 121 above the floor and check the plank is level.',
  'On the outside face of each post mark a centreline 21 from the side. Mark the lower hole 131.5 and the upper hole 152.5 above the floor, 21 apart.',
  'With the plank clamped, drill Ø4.5 through the 42 mm post only. Transfer each centre to the plank end. Use a depth stop to drill matching Ø2.5 pilots 38 deep into the plank.'
 ],check:'Use the floor as the height reference, including at the two centre posts. Check both sides for hidden hardware before drilling.'},
 {title:'Screw the planks to the posts',tag:'12 × 4 × 80 mm',draw:postScrews,links:['posts','screws'],actions:[
  'Refit the marked planks and clamp them level. The left and right planks each carry one plywood support. The centre plank is shared by two supports.',
  'From the front of the bed drive two 4 × 80 screws through each front post into its plank. From behind the bed repeat through the rear posts in the opposite direction.',
  'Seat the heads without crushing the post. Each screw crosses 42 of post and enters 38 of plank. Check the three plank centrelines are 142 above the floor before removing clamps.'
 ],check:'These end fixings supplement the plywood supports. Fit all four supports before placing any load on the assembly.'},
 {title:'Attach the plywood supports',tag:'16 × 4 × 40 mm',draw:supports,links:['support'],actions:[
  'Fit a 966 × 234 × 15 support on each side of each opening. Face A faces the drawer. Start 18 behind the front of the bed. Rest the bottom on the floor rail with 2 clear above.',
  'Mark two columns 12 and 945 from the front edge of the support. On the left support mark 40 and 176 up from its bottom. On the right mark 60 and 196 up.',
  'Countersink only the four post holes on face A. Clamp and drive four 4 × 40 screws per support from inside the opening through the plywood into the posts.'
 ],check:'Stagger the opposing screws at the centre posts. Do not copy the same heights onto both faces. The drawing shows the left support.'},
 {title:'Set out the fixed runners',tag:'12 × 4 × 30 mm · provisional',draw:()=>slide(false),links:['support','runners'],actions:[
  'Check the approved runner template first. The illustrated fixed channel starts 2 behind the closed front’s inner face. Mark a level line 100 above the support bottom, or 142 above the floor.',
  'The model uses plain Ø4.5 through-holes at 98, 258 and 482 from the support front. Matching plank pilots are 74, 234 and 458 from W2, centred 21 up. Drill Ø2.5 to 13.8 deep.',
  'Use face A on each outer plank and both faces on the shared plank. Fit three 4 × 30 pan-head screws through each fixed channel and plywood support into the backing plank.'
 ],check:'The 923 mm drawer exceeds the illustrated GTV slide’s 600 mm width limit. Use the approved slide’s hole pattern and fixings if different.'},
 {title:'Fit the bottom cleats',tag:'20 × 4 × 40 mm · both drawers',draw:cleats,links:['cleats'],actions:[
  'For each drawer dry-fit two 585 side cleats and two 813 end cleats. The side cleats run from front to back. The end cleats butt between them. Face B meets the wall and L1 faces up.',
  'Place the cleats 30 high and 40 inwards. Mark the side and back rows 15 above their lower edges. Use the cleat pilot chart for centres. Drill Ø2.5 pilots 25 deep. Keep the bottom panel off for now.',
  'Glue bare mating faces. Drive three 4 × 40 screws through each side at 142.5, 292.5 and 442.5 from either end. Drive four through the back. Fit the front in step 7.'
 ],check:'Countersink Ø4.5 clearance holes on side B and back A. Keep runner pilots plain.'},
 {title:'Centre the drawer fronts',tag:'8 × 4 × 40 mm · 4 per front',draw:front,links:['front','cleats'],actions:[
  'Centre the 120 × 34 pull horizontally, leaving 60 above the opening. Drill and jigsaw the opening, then smooth the edges. Face A faces out.',
  'Clamp the 969 × 226 front against the 923 × 216 body. Leave 23 overhang on each side and 5 above and below. The front cleat sits 5 above the front’s bottom edge.',
  'Countersink on face A. Drive the four front cleat screws 20 up at 199.5, 389.5, 579.5 and 769.5 from the left. Keep the assembly clamped square. Leave the corner holes for step 9.'
 ],check:'Measure both diagonals before fixing the bottom. Keep all four walls clamped until the bottom and corner uprights are secure.'},
 {title:'Secure the bottom panels',tag:'36 × 4 × 40 mm · both drawers',draw:bottom,links:['cleats'],actions:[
  'Lower each 891 × 583 bottom onto its four cleats, face B up. Leave 1 mm between the bottom and each wall. Check both diagonals again.',
  'Mark each side row 14 from the panel edge at 66.5, 216.5, 366.5 and 516.5 from either end of the panel. These match the L1 cleat pilots at 67.5, 217.5, 367.5 and 517.5. Countersink Ø4.5 clearance holes on face B.',
  'Drive four 4 × 40 screws down into each side cleat and five each into the front and back cleats. Seat all 18 heads flush.'
 ],check:'The bottom rests on the cleats. The corner uprights stand on top of the bottom, so fit them next.'},
 {title:'Fasten the corner uprights',tag:'32 × 4 × 40 mm',draw:corners,links:['cleats','front'],actions:[
  'Stand four 165 mm uprights on each bottom. As viewed from the front, place A at rear left and front right with W2 down. Place B at front left and rear right with W1 down.',
  'Face B touches the side. Face L1 touches the front or back. Measure from the installed foot of each upright. Use the Ø2.5 pilot pairs at 80 and 140 on B, and 30 and 110 on L1.',
  'Glue and clamp. Drive two 4 × 40 screws through the side and two through the front or back into each upright. Countersink outside and keep all heads flush.'
 ],check:'The orange heights are relative to the top of the bottom panel. On the applied front the corresponding heights are 80 and 160 from its lower edge.'},
 {title:'Attach the moving channels',tag:'12 × 4 × 12 mm · provisional',draw:()=>slide(true),links:['side','runners'],actions:[
  'Follow the approved hardware template. The model aligns the moving channel with the front end of the 585 mm drawer side, behind the applied front.',
  'The proposed centres are 62, 260 and 548 from the side’s front end, 90 up from its bottom. Drill plain Ø2.5 pilots 10.5 deep. Do not drill through the 15 mm plywood.',
  'For a 12.7 mm slide in a 13 mm gap, use 0.3 mm packing behind each moving channel. Drive three 4 × 12 screws per channel and check head clearance.'
 ],check:'Do not assume the illustrated GTV runner works with this wide drawer. Confirm the replacement’s required side clearance and adjust packing accordingly.'},
 {title:'Fit and check both drawers',tag:'Final checks',draw:completed,links:['front','screws'],actions:[
  'After the glue has cured, check for proud screw heads and loose supports. Have a helper hold each empty drawer level while engaging both runners according to the slide instructions.',
  'Close slowly. Check 5 mm between each front and the posts and rails. The body should clear the upper and lower rails by 10. Check that both sides move together without rubbing.',
  'Test unloaded travel and retention. Stop if a drawer binds, racks or strikes the bed. Recheck the frame and all fixings before use.'
 ],check:'The original model only checks unloaded travel. Use a load limit confirmed for the entire installed assembly.'}
];

export function mountInstructions(root,assetUrl,reference){
 const manual=document.createElement('div');
 manual.className='manual';
 const chapters=document.createElement('div'),content=document.createElement('div');
 chapters.className='chapters';
 chapters.innerHTML='<h2>Assembly guide</h2>';
 const select=document.createElement('select');
 select.setAttribute('aria-label','Assembly step');
 chapters.append(select);
 const buttons=[],pages=[];
 const controls=document.createElement('div');
 controls.className='step-controls';
 const button=(text,click,cls='')=>{
  const el=document.createElement('button');
  el.type='button';el.textContent=text;el.onclick=click;el.className=cls;
  return el;
 };
 let current=0;
 const previous=button('← Previous',()=>show(current-1));
 const next=button('',()=>show((current+1)%steps.length),'next');
 controls.append(previous,next);
 function show(i){
  current=i;
  select.value=String(i);
  pages.forEach((page,j)=>{
   page.classList.toggle('current',i===j);
   if(i===j)buttons[j].setAttribute('aria-current','step');
   else buttons[j].removeAttribute('aria-current');
  });
  previous.disabled=i===0;
  next.textContent=i===steps.length-1?'Back to start ↺':'Next step →';
  root.scrollTop=0;
 }
 select.onchange=()=>show(Number(select.value));
 for(const [i,step] of steps.entries()){
  select.add(new Option((i+1)+'. '+step.title,i));
  const entry=button('',()=>show(i));
  entry.innerHTML=`<b>${i+1}</b>${step.title}`;
  chapters.append(entry);buttons.push(entry);
  const page=document.createElement('article');
  page.className='page';
  page.innerHTML=`<div class="step-head"><span>Step ${i+1} of ${steps.length} · mm</span><span>${step.tag}</span></div>
   <h3>${step.title}</h3><div class="figure" tabindex="0"><svg viewBox="0 0 960 360" role="img" aria-label="${step.title}, schematic in millimetres" font-family="system-ui,sans-serif" stroke-width="1.8">${step.draw(reference)}</svg></div>
   <ol>${step.actions.map(action=>'<li>'+action+'</li>').join('')}</ol>
   <div class="check">${step.check}</div><div class="links"></div>`;
  const figure=page.querySelector('.figure');
  const zoom=button('Enlarge drawing',()=>{
   const enlarged=figure.classList.toggle('enlarged');
   zoom.textContent=enlarged?'Fit drawing':'Enlarge drawing';
   figure.scrollLeft=0;
  },'zoom');
  figure.after(zoom);
  for(const key of step.links){
   const [title,path]=guides[key];
   const link=document.createElement('a');
   link.href=assetUrl('exports/'+path);
   link.textContent=title+' ↗';link.target='_blank';link.rel='noopener';
   page.querySelector('.links').append(link);
  }
  pages.push(page);content.append(page);
 }
 chapters.append(button('Print guide',()=>window.print(),'print-guide'));
 content.append(controls);manual.append(chapters,content);root.replaceChildren(manual);show(0);
}

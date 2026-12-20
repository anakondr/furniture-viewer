// Each arrow terminates on a timber face or its witness line. These are
// fixed measuring instructions, so an empty/invalid field never hides its guide.
const wood = (x, y, w, h, style = '') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" class="timber ${style}"/>`;
const line = d => `<path d="${d}" class="datum"/>`;
const note = (x, y, text) => `<text x="${x}" y="${y}">${text}</text>`;
const repeat = (n, draw) => Array.from({length:n}, (_, i) => draw(i)).join('');
function arrow(x1, x2, y, from = y) {
  // Heads outside the measured faces keep even a thin slat legible.
  const short = x2 - x1 < 32;
  const a = short ? -7 : 7;
  return line(`M${x1} ${from}V${y+Math.sign(y-from)*5} M${x2} ${from}V${y+Math.sign(y-from)*5}`) +
    `<g class="measure-arrow"><path d="${short ? `M${x1-18} ${y}H${x1} M${x2+18} ${y}H${x2}` : `M${x1} ${y}H${x2}`}"/>
    <path fill="currentColor" d="M${x1} ${y}l${a} -3v6Z M${x2} ${y}l${-a} -3v6Z"/></g>`;
}
const vertical = (y1, y2, x, from = x) =>
  `<g transform="matrix(0 1 1 0 0 0)">${arrow(y1, y2, x, from)}</g>`;

function opening(id) {
  const left = id === 'left_opening', right = id === 'right_opening';
  const gap = id === 'underbed_clearance', floor = id === 'floor_rail_height';
  const mid = id === 'centre_post_width';
  return line('M12 102H308') + wood(25,13,14,89) + wood(281,13,14,89) +
    wood(39,13,242,22,gap?'target':'') + wood(39,89,242,13,floor?'target':'') +
    wood(153,35,14,54,mid?'target':'') +
    (left || right ? arrow(left?39:167, left?153:281, 62) +
        note(96,53,'Left') + note(224,53,'Right') : '') +
    (mid ? arrow(153,167,62) : '') +
    (gap ? vertical(35,102,94) + note(220,75,'Floor to rail') : '') +
    (floor ? vertical(89,102,90) : '') + note(160,118,'Drawer side');
}

function plan(id) {
  const rear = id === 'rear_opening', width = id === 'post', depth = id === 'post_depth';
  const post = width || depth;
  if (post) {
    // Enlarged near-left corner of the frame, seen from above.
    return wood(97,8,45,55) + wood(142,63,127,45) + wood(97,63,45,45,'target') +
      note(209,30,'Top view') + note(209,48,'Front left corner') +
      (width ? arrow(97,142,85) : vertical(63,108,120));
  }
  return wood(46,16,13,91) + wood(261,16,13,91) + wood(59,16,202,11) +
    wood(59,96,202,11) + wood(154,16,12,11,rear?'target':'') + wood(154,96,12,11) +
    note(160,11,'Rear') + note(160,121,'Drawer side') +
    (rear ? arrow(59,154,47,27) : vertical(27,96,105)) +
    note(207,69,'Top view');
}

function elevation(id) {
  const overall = id === 'height', upper = id === 'upper_rail_height';
  const guard = id === 'guard_height', drop = id === 'guard_drop';
  if (guard || drop) {
    return wood(41,10,15,101) + wood(56,10,211,15,drop?'target':'') +
      wood(56,53,211,15,'target') + wood(56,96,211,17) +
      (guard ? vertical(53,68,87) : vertical(10,53,281,267)) + note(181,86,'Above upper bunk');
  }
  if (id === 'rail_height') {
    return wood(42,8,19,109) + wood(61,40,212,45,'target') +
      vertical(40,85,145) + note(155,29,'Mattress rail');
  }
  return line('M37 113H287') + wood(69,9,7,104) + wood(245,9,7,104) +
    wood(76,9,119,5) + wood(76,19,119,5) + wood(76,29,169,9,upper?'target':'') +
    wood(76,82,169,9) + wood(76,107,169,6) + wood(157,91,7,16) +
    wood(195,9,7,20) + wood(195,38,7,44) +
    repeat(3,i=>wood(202,47+i*12,43,4)) +
    vertical(overall?9:38,113,48,69) + note(132,62,upper?'Upper bunk':'Overall');
}

function platform(id) {
  const count = id === 'slats', width = id === 'slat_width';
  if (count || width) {
    return wood(30,22,260,11) + wood(30,93,260,11) +
      repeat(8,i=>wood(39+i*31,33,24,60,count||i===3?'target':'')) +
      (width ? arrow(132,156,64) : repeat(8,i=>note(51+i*31,68,String(i+1)))) +
      note(160,13,'One bunk · top view') + note(160,119,count?'Count every slat':'Across one slat');
  }
  const slat = id === 'slat_thickness', lift = id === 'ledge_lift';
  return wood(65,9,39,99) + wood(104,59,47,32,slat?'':'target') +
    wood(104,40,161,19,slat?'target':'') + note(207,29,'Slat') +
    note(206,81,'Support') + note(84,123,'Rail') +
    (slat ? vertical(40,59,165) : lift ? vertical(91,108,165,104) :
     id==='ledge_height' ? vertical(59,91,128) : arrow(104,151,75));
}

function ladder(id) {
  const width = id === 'ladder_width', count = id === 'rungs';
  const detail = id === 'rung_height';
  if (detail) {
    return wood(77,6,18,110) + wood(231,6,18,110) + wood(95,48,136,24,'target') +
      vertical(48,72,163) + note(202,37,'Rung');
  }
  return wood(36,10,209,11) + wood(36,103,209,11) +
    wood(102,21,15,82,width?'target':'') + wood(245,10,15,104) +
    repeat(3,i=>wood(117,38+i*21,128,10,count?'target':'')) +
    (count ? repeat(3,i=>note(279,47+i*21,String(i+1))) :
     width ? arrow(102,117,54) : arrow(117,245,30));
}

// The same field definitions drive the inputs, CSV, preview key and validation.
const fields = [
  ['Drawer openings', opening, [
    ['left_opening','Left opening','Between the left corner post and the centre post. Measure between the inside faces.'],
    ['right_opening','Right opening','Between the centre post and the right corner post, at the front of the bed.'],
    ['centre_post_width','Centre post width','Across the front face of the short post between the drawers.'],
    ['rear_opening','Rear post position','From the inside of the rear left post to the rear centre post. Enter 0 if absent.',plan],
    ['floor_rail_height','Floor rail height','From the floor to the top of the lowest rail. Enter 0 if there is no floor rail.'],
    ['underbed_clearance','Lower rail clearance','From the floor to the underside of the lower mattress rail. Use the smallest reading.'],
  ]],
  ['Frame & rails', elevation, [
    ['post','Corner post width','Across a corner post, parallel to the long side of the bed.',plan],
    ['post_depth','Corner post depth','From the front face of the same post to its back face.',plan],
    ['inside_depth','Inside depth','From the inside of the front rail to the inside of the rear rail.',plan],
    ['height','Overall height','From the floor to the very top of a corner post.'],
    ['upper_rail_height','Upper rail clearance','From the floor to the underside of the upper mattress rail.'],
    ['rail_height','Mattress rail height','From bottom to top of the board that runs alongside the mattress.'],
  ]],
  ['Slats & supports', platform, [
    ['slats','Slats per bunk','Count the boards across one bed base. Use the actual count on your bed.'],
    ['slat_width','Slat width','Across the flat top of a single slat, along the length of the bed.'],
    ['slat_thickness','Slat thickness','From the underside of one slat to its top face.'],
    ['ledge_width','Support width','How far the strip beneath the slats projects from the inside face of the rail.'],
    ['ledge_height','Support height','From bottom to top of the support strip, excluding the slat.'],
    ['ledge_lift','Support offset','From the bottom of the mattress rail to the underside of the strip. Enter 0 if flush.'],
  ]],
  ['Ladder & guards', ladder, [
    ['ladder_opening','Ladder opening','Clear distance between the inner upright and the right corner post.'],
    ['ladder_width','Ladder upright width','Across the front face of the ladder’s inner upright.'],
    ['rungs','Number of rungs','Count the steps between the mattress rails. Exclude the rails themselves.'],
    ['rung_height','Rung height','From the bottom to the top of a single step, on its front face.'],
    ['guard_height','Guard rail height','Across the vertical face of a single safety rail above the upper bunk.',elevation],
    ['guard_drop','Guard rail spacing','From the top of the upper guard to the top of the next guard down.',elevation],
  ]],
];
export const sections = fields.map(([name, draw, rows]) => ({
  name, fields: rows.map(([key, label, help, guide = draw]) => ({
    key, label, help, guide,
    unit: ['slats', 'rungs'].includes(key) ? 'count' : 'mm',
    zero: ['rear_opening','floor_rail_height','ledge_lift'].includes(key),
  })),
}));
export const dimensions = sections.flatMap(group=>group.fields);

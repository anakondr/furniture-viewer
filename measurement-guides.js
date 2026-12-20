// Each arrow terminates on a timber face or its witness line. These are
// fixed measuring instructions, so an empty/invalid field never hides its guide.
const wood = (x, y, w, h, style = '') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" class="timber ${style}"/>`;
const line = d => `<path d="${d}" class="datum"/>`;
const note = (x, y, text) => `<text x="${x}" y="${y}">${text}</text>`;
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
  ['Posts & depth', plan, [
    ['post','Corner post width','Across a corner post, parallel to the long side of the bed.'],
    ['post_depth','Corner post depth','From the front face of the same post to its back face.'],
    ['inside_depth','Inside depth','From the inside of the front rail to the inside of the rear rail.'],
  ]],
];
export const sections = fields.map(([name, draw, rows]) => ({
  name, fields: rows.map(([key, label, help, guide = draw]) => ({
    key, label, help, guide, zero: ['rear_opening','floor_rail_height'].includes(key),
  })),
}));
export const dimensions = sections.flatMap(group=>group.fields);

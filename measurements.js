import * as THREE from 'three';
import {OrbitControls} from './vendor/OrbitControls.js';
import {sections, dimensions} from './measurement-guides.js?v=measure-185';
import {checkFrame, envelope, framePreview} from './frame.js?v=measure-185';

const names = new Map(dimensions.map(field=>[field.key,field]));
const format = number => String(+number.toFixed(6));
const unit = field => field.unit==='mm' ? ' mm' : '';
const limit = field => field.unit==='count' ? 100 : 10000;
function valid(field, raw) {
  const n=Number(raw);
  return raw!=='' && Number.isFinite(n) && n<=limit(field) &&
    (field.zero && n===0 || n>=.001) && (field.unit!=='count' || Number.isInteger(n));
}
function issue(raw) {
  for (const field of dimensions) {
    if (!valid(field,raw[field.key])) return [field.key,
      field.unit==='count' ? 'Enter a whole count from 1 to 100.' :
      'Enter a measurement '+(field.zero ? 'from 0' : 'above 0')+' up to 10,000 mm.'];
  }
  return checkFrame(numbers(raw));
}
const numbers = raw => Object.fromEntries(dimensions.map(({key})=>[key,Number(raw[key])]));

// Only stable keys, fixed captions, numbers, units and provenance enter the CSV.
// The first column survives reordering in a spreadsheet. Never evaluate file text.
const headings='key,measurement,value,unit,source';
function download(raw, estimates) {
  const csv = [headings,...dimensions.map(({key,label,unit})=>
    [key,label,Number(raw[key]),unit,estimates.has(key)?'estimate':'measured'].join(','))];
  const link=document.createElement('a');
  link.download='bed-frame-measurements.csv';
  link.href=URL.createObjectURL(new Blob([csv.join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8'}));
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
function readCsv(text) {
  const [header,...rows]=text.trim().split(/\r\n?|\n/);
  const cells=row=>row.split(',').map(c=>c.trim().replace(/^"(.*)"$/,'$1'));
  if (cells(header).join(',')!==headings) throw Error('Choose a CSV exported from Frame measurements.');
  const raw=Object.create(null), estimates=new Set();
  for (const row of rows) {
    const [key,,value,unit,source,...extra]=cells(row);
    const field=names.get(key);
    if (!field || extra.length || Object.hasOwn(raw,key) || field.unit!==unit ||
        !['estimate','measured'].includes(source))
      throw Error('Check the keys, units and sources. Each measurement must appear exactly once.');
    if (!/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !valid(field,value))
      throw Error('Invalid value for '+field.label.toLowerCase()+'.');
    raw[key]=String(Number(value));
    if (source==='estimate') estimates.add(key);
  }
  const problem=issue(raw);
  if (problem) throw Error(names.get(problem[0]).label+' — '+problem[1]);
  return {raw,estimates};
}

function card(field, index) {
  const {key, label, help, guide, unit, zero}=field;
  return `<div class="measure-card">
    <div class="measure-card-top"><span>${String(index+1).padStart(2,'0')}</span>
      <label for="frame-${key}">${label}</label></div>
    <svg viewBox="0 0 320 130" role="img" aria-label="${label}. ${help}">${guide(key)}</svg>
    <p id="guide-${key}">${help}</p>
    <div class="measure-entry">
      <input id="frame-${key}" name="${key}" type="number" inputmode="${unit==='count'?'numeric':'decimal'}"
        required min="${zero?0:unit==='count'?1:0.001}" max="${limit(field)}" step="${unit==='count'?1:'any'}"
        aria-describedby="guide-${key} unit-${key}" placeholder="—" autocomplete="off">
      <span id="unit-${key}">${unit}</span><small hidden>Estimate</small>
    </div>
    <p class="measure-problem" id="problem-${key}" hidden></p>
  </div>`;
}

function template() {
  let index=0;
  return `<div class="measure-wrap">
    <div class="measure-head">
      <div><h2 id="measure-title" tabindex="-1">Frame measurements</h2>
        <p id="measure-lead"></p></div>
      <div class="measure-actions">
        <button type="button" id="measure-import"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 13v4h14v-4M10 13V2m-5 5 5-5 5 5"/></svg>Import CSV</button>
        <input type="file" accept=".csv,text/csv" id="measure-file" hidden>
        <button type="button" id="measure-fill">Fill blanks with estimates</button>
        <button type="button" id="measure-edit" hidden>Edit measurements</button>
        <button type="button" id="measure-download" class="measure-primary" hidden>Download CSV</button>
      </div>
    </div>
    <div id="measure-error" role="alert" hidden></div>
    <div id="measure-storage" hidden>Browser storage is unavailable. Download the CSV before closing this page.</div>
    <form id="measure-form" novalidate>
      <div class="measure-groups" role="group" aria-label="Measurement sections">
        ${sections.map(({name},i)=>`<button type="button" data-section="${i}">${name}<span></span></button>`).join('')}
      </div>
      ${sections.map(({fields,name},i)=>`<div class="measure-grid" aria-label="${name}" role="group" data-page="${i}" hidden>
        ${fields.map(field=>card(field,index++)).join('')}</div>`).join('')}
      <div class="measure-bottom">
        <div class="measure-progress"><strong aria-live="polite"></strong>
          <progress aria-label="Measurements complete" max="${dimensions.length}" value="0"></progress></div>
        <button type="button" id="measure-clear">Clear</button>
        <button type="button" id="measure-back">Previous</button>
        <button type="button" id="measure-next" class="measure-primary">Next section →</button>
        <button type="submit" id="measure-submit" class="measure-primary">Preview &amp; save CSV</button>
      </div>
    </form>
    <div id="measure-result" hidden>
      <div class="measure-visual">
        <div class="measure-summary"></div>
        <div class="measure-model">
          <div class="measure-view-buttons" role="group" aria-label="Measured frame views">
            <button data-frame-view="perspective">3D</button><button data-frame-view="front">Front</button>
            <button data-frame-view="end">End</button><button data-frame-view="top">Top</button>
            <button data-fit>Fit view</button>
          </div>
          <div id="measure-canvas"></div>
        </div>
        <p class="measure-caption">Drag to rotate in 3D or pan in a flat view. Scroll or pinch to zoom.</p>
        <p id="measure-review"></p>
        <p>Both bunks use the same platform dimensions. Slats and ladder rungs are evenly spaced.</p>
      </div>
      <div id="measure-values"></div>
    </div>
  </div>`;
}

export function mountMeasurements(root, defaults, projectId) {
  const storageKey='furniture-frame-v1:'+projectId;
  root.innerHTML=template();
  const $=selector=>root.querySelector(selector);
  const all=selector=>[...root.querySelectorAll(selector)];
  const form=$('#measure-form'), error=$('#measure-error');
  const input=key=>form.elements.namedItem(key);
  const estimates=new Set();
  let page=0, preview;
  const values=()=>Object.fromEntries(dimensions.map(({key})=>[key,input(key).value]));
  function save() {
    try {
      localStorage.setItem(storageKey,JSON.stringify({raw:values(),estimates:[...estimates],page,preview:form.hidden}));
    } catch { $('#measure-storage').hidden=false; }
  }
  function update() {
    const raw=values();
    let complete=0;
    sections.forEach(({fields},i)=>{
      const n=fields.filter(field=>valid(field,raw[field.key])).length;
      complete+=n;
      const btn=$(`[data-section="${i}"]`);
      btn.setAttribute('aria-pressed',String(i===page));
      btn.querySelector('span').textContent=n+' / '+fields.length;
      $(`[data-page="${i}"]`).hidden=i!==page;
    });
    for (const {key} of dimensions) input(key).parentElement.querySelector('small').hidden=!estimates.has(key);
    const filled=dimensions.every(({key})=>raw[key]!=='');
    $('.measure-progress strong').textContent=complete+' of '+dimensions.length+
      ' complete'+(estimates.size?' · '+estimates.size+' estimated':'');
    $('progress').value=complete;
    $('#measure-fill').disabled=filled;
    $('#measure-clear').disabled=!Object.values(raw).some(Boolean);
    $('#measure-back').hidden=page===0;
    $('#measure-next').hidden=filled||page===sections.length-1;
    $('#measure-submit').hidden=!$('#measure-next').hidden;
  }
  function changePage(n) {
    page=n;
    update();
    save();
    root.scrollTop=0;
  }
  function clearError() {
    error.hidden=true;
    all('[aria-invalid]').forEach(el=>el.removeAttribute('aria-invalid'));
    all('.measure-problem').forEach(el=>el.hidden=true);
  }
  function showError(message) {
    error.textContent=message;
    error.hidden=false;
    root.scrollTop=0;
  }
  function mode(show) {
    form.hidden=show;
    $('#measure-result').hidden=!show;
    $('#measure-fill').hidden=show;
    $('#measure-edit').hidden=$('#measure-download').hidden=!show;
    $('#measure-title').textContent=show?'Frame preview':'Frame measurements';
    $('#measure-lead').textContent=show
      ? (estimates.size ? `${estimates.size} of ${dimensions.length} values are model estimates. Check them before cutting.`
                       : 'Drawn to your measurements. Select any value to edit it.')
      : 'Face the drawers with the ladder on your right. Your entries stay in this browser.';
    clearError();
    root.scrollTop=0;
  }
  function edit(key) {
    mode(false);
    changePage(key ? sections.findIndex(s=>s.fields.some(field=>field.key===key)) : page);
    if (key) input(key).focus();
    else $('#measure-title').focus({preventScroll:true});
  }
  function result() {
    const raw=values(), m=numbers(raw);
    mode(true);
    const {length,width,height,depth,clear}=envelope(m);
    $('.measure-summary').innerHTML=[
      ['Outside L × D × H',[width,depth,height].map(format).join(' × ')],
      ['Inside length',format(length)], ['Opening height',format(clear)],
    ].map(([label,value])=>`<div><span>${label}</span><strong>${value} mm</strong></div>`).join('');
    const review=[];
    if (!m.rear_opening) review.push('There is no rear centre post to carry the shared backing plank.');
    else if (m.rear_opening!==m.left_opening) review.push('Front and rear centre posts are offset by '+
      format(Math.abs(m.rear_opening-m.left_opening))+' mm.');
    if (m.left_opening!==m.right_opening) review.push('The two drawer openings differ by '+
      format(Math.abs(m.left_opening-m.right_opening))+' mm.');
    if (['post','post_depth','centre_post_width','inside_depth','left_opening','right_opening',
          'floor_rail_height','underbed_clearance','rear_opening'].some(key=>m[key]!==defaults[key]))
      review.push('The drawer space differs from the published design. Check support and runner fit before cutting.');
    $('#measure-review').textContent=review.join(' ');
    $('#measure-review').hidden=!review.length;
    $('#measure-values').innerHTML=sections.map(({name,fields})=>
      `<h3>${name}</h3>`+fields.map(field=>`<button data-edit="${field.key}">
        <span>${field.label}${estimates.has(field.key)?' <small>Estimate</small>':''}</span>
        <strong>${m[field.key]}${unit(field)}</strong></button>`).join('')).join('');
    if (!preview) preview=framePreview($('#measure-canvas'),THREE,OrbitControls);
    preview(m);
    save();
  }
  function populate(raw, sources) {
    estimates.clear();
    for (const {key} of dimensions) {
      input(key).value=raw[key]??'';
      if (input(key).value && sources.has(key)) estimates.add(key);
    }
    update();
  }
  form.oninput=event=>{
    estimates.delete(event.target.name);
    clearError();
    update();
    save();
  };
  form.onsubmit=event=>{
    event.preventDefault();
    clearError();
    const problem=issue(values());
    if (problem) {
      const [key,message]=problem;
      edit(key);
      const el=input(key);
      el.setAttribute('aria-invalid','true');
      el.setAttribute('aria-errormessage','problem-'+key);
      const hint=$('#problem-'+key);
      hint.textContent=message;
      hint.hidden=false;
      hint.scrollIntoView({block:'nearest'});
      return;
    }
    result();
    download(values(),estimates);
  };
  for (const button of all('[data-section]')) button.onclick=()=>changePage(+button.dataset.section);
  $('#measure-next').onclick=()=>changePage(page+1);
  $('#measure-back').onclick=()=>changePage(page-1);
  $('#measure-edit').onclick=()=>edit();
  $('#measure-values').onclick=e=>{
    const button=e.target.closest('[data-edit]');
    if (button) edit(button.dataset.edit);
  };
  $('#measure-download').onclick=()=>download(values(),estimates);
  $('#measure-fill').onclick=()=>{
    clearError();
    for (const {key} of dimensions) {
      if (input(key).value || input(key).validity.badInput) continue;
      input(key).value=defaults[key];
      estimates.add(key);
    }
    update();
    save();
  };
  $('#measure-clear').onclick=()=>{
    if (!confirm('Clear all frame measurements in this browser? Saved CSV files will stay on your device.')) return;
    clearError();
    populate({},new Set());
    changePage(0);
  };
  $('#measure-import').onclick=()=>$('#measure-file').click();
  $('#measure-file').onchange=async event=>{
    const file=event.target.files[0];
    if (!file) return;
    event.target.value='';
    clearError();
    try {
      if (file.size>65536) throw Error('Choose a frame measurement CSV under 64 KB.');
      const data=readCsv(await file.text());
      if (Object.values(values()).some(Boolean) &&
          !confirm('Replace the current measurements with this CSV?')) return;
      populate(data.raw,data.estimates);
      page=0;
      result();
    } catch (e) { showError('Could not import CSV. '+e.message); }
  };
  mode(false);
  try {
    const stored=JSON.parse(localStorage.getItem(storageKey)||'null');
    if (stored?.raw && Array.isArray(stored.estimates)) {
      if (Number.isInteger(stored.page) && sections[stored.page]) page=stored.page;
      populate(stored.raw,new Set(stored.estimates));
      if (stored.preview && !issue(values())) result();
    }
  } catch { $('#measure-storage').hidden=false; }
  update();
}

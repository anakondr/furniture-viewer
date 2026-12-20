// Snapshot prices and overrides are integer pence per purchased unit or pack.
const gbp = new Intl.NumberFormat('en-GB', {style:'currency', currency:'GBP'});
const quantity = new Intl.NumberFormat('en-GB', {maximumFractionDigits:3});
const money = pence => gbp.format(pence/100);
const decimal = pence => pence == null ? '' : (pence/100).toFixed(2);
const node = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
};
function count(n, unit) {
  const plural = {m:'m', 'm²':'m²', leaf:'leaves'};
  return quantity.format(n)+' '+(n === 1 ? unit : plural[unit] || unit+'s');
}
function purchase(item) {
  if (item.pack === 1) return count(item.buy, item.unit);
  return item.unit === 'm' ? item.buy+' × '+item.pack+' m roll' : count(item.buy,'pack')+' of '+item.pack;
}
function readPrice(raw) {
  const value = raw.trim();
  if (!value) return null;
  if (!/^(?:\d{1,7}(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return undefined;
  return Math.round(Number(value)*100);
}
function lineCost(item, price) {
  // Millimetres of edging and thousandths of m² are represented to three decimal places.
  return price == null ? null : Math.round(Math.round(item.buy*1000)*price/1000);
}
function download(projectId, rows, summary, total) {
  const lines = [['Material','Description','Group','Required','Unit','Buy','Pack size','GBP per unit or pack',
    'Cost GBP','Price source','Supplier link','Quantity estimate']];
  for (const {item,price,edited} of rows) {
    lines.push([item.name,item.detail,item.group,item.required,item.unit,item.buy,item.pack,decimal(price),
      decimal(lineCost(item,price)),price == null ? 'Price needed' : edited ? 'Your price' : item.supplier,
      item.url,item.estimate ? 'Yes' : 'No']);
  }
  lines.push([summary,'','','','','','','',decimal(total)]);
  const csv = lines.map(line=>line.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
  const link = node('a');
  link.href = url;
  link.download = projectId+'-materials.csv';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function renderMaterials(root, materials, projectId) {
  const get = id => root.querySelector('#materials-'+id);
  const table = root.querySelector('table');
  const reset = get('reset'), missing = get('missing'), save = get('download');
  const storageKey = 'furniture-prices-v1:'+projectId;
  const help = get('help');
  help.textContent = 'Edit prices in the table. Changes stay in this browser. Enter £0 for stock you own. Delivery, machining and labour are excluded.';
  if (!materials.items.length) {
    help.textContent = 'No assemblies are included in this build.';
    get('scroll').hidden = save.hidden = root.querySelector('.materials-overview').hidden = true;
    return;
  }
  let overrides = {};
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) overrides = saved;
  } catch {}
  function persist() {
    try {
      if (Object.keys(overrides).length) localStorage.setItem(storageKey,JSON.stringify(overrides));
      else localStorage.removeItem(storageKey);
    } catch {
      help.textContent = 'This browser cannot save prices. Download the CSV to keep your edits. Delivery, machining and labour are excluded.';
    }
  }
  const groups = new Map(), rows = [];
  const counts = get('counts');
  for (const [unit,label] of [['sheet','Full sheets'],['plank','Full planks'],['pair','Runner pairs'],['screw','Screws'],['dowel','Dowels']]) {
    const matching = materials.items.filter(i=>i.unit===unit && (unit!=='pair' || i.group==='Runners'));
    const n = matching.reduce((sum,i)=>sum+i.required,0);
    if (!n) continue;
    const stat = node('div');
    const estimated = matching.some(item=>item.estimate);
    stat.append(node('span',estimated?label+' (est.)':label),node('strong',quantity.format(n)));
    counts.append(stat);
  }
  let filtered = false;
  for (const item of materials.items) {
    if (!groups.has(item.group)) {
      const body = table.createTBody(), heading = body.insertRow();
      heading.className = 'material-group';
      const title = node('th',item.group);
      title.scope = 'rowgroup';
      title.colSpan = 5;
      const subtotal = node('td');
      heading.append(title,subtotal);
      groups.set(item.group,{body,subtotal,rows:[]});
    }
    const group = groups.get(item.group);
    const tr = group.body.insertRow();
    tr.dataset.material = item.id;
    const name = node('th');
    name.scope = 'row';
    name.append(node('strong',item.name));
    if (item.estimate) name.append(node('span','Estimate','material-estimate'));
    name.append(node('small',item.detail));
    tr.append(name);
    const required = tr.insertCell(), order = tr.insertCell(), editor = tr.insertCell(), source = tr.insertCell(), cost = tr.insertCell();
    required.textContent = count(item.required,item.unit);
    order.textContent = purchase(item);
    const box = node('div',null,'material-editor'), input = node('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.autocomplete = 'off';
    input.placeholder = 'Add price';
    input.setAttribute('aria-label',item.name+' · price in GBP for '+purchase({...item,buy:1}));
    box.append(node('span','£'),input);
    editor.append(box);
    const supplier = node(item.url?'a':'span',item.supplier);
    if (item.url) {
      supplier.href = item.url;
      supplier.target = '_blank';
      supplier.rel = 'noopener noreferrer';
    }
    const note = node('small');
    source.append(supplier,note);
    const key = item.id+'@'+item.pack;
    const override = overrides[key];
    const edited = override === null || (Number.isSafeInteger(override) && override >= 0);
    const row = {item,tr,cost,input,note,edited,price:edited ? override : item.price};
    input.value = decimal(row.price);
    rows.push(row);
    group.rows.push(row);
    input.onfocus = ()=>input.select();
    input.oninput = ()=>{
      const price = readPrice(input.value);
      const invalid = price === undefined;
      input.setAttribute('aria-invalid', String(invalid));
      input.setCustomValidity(invalid?'Enter a positive price or zero, with up to two decimal places.':'');
      row.price = price;
      if (!invalid) {
        row.edited = price !== item.price;
        if (row.edited) overrides[key] = price;
        else delete overrides[key];
        persist();
      }
      update();
    };
    input.onblur = ()=>{
      if (row.price === undefined) {
        row.price = row.edited ? overrides[key] : item.price;
        input.removeAttribute('aria-invalid');
        input.setCustomValidity('');
        update();
      }
      input.value = decimal(row.price);
    };
    input.onkeydown = e=>{if(e.key==='Enter') input.blur();};
  }

  function update() {
    let total = 0, unknown = 0;
    for (const group of groups.values()) {
      let subtotal = 0, gaps = 0;
      for (const {price,item,tr,cost,note,edited} of group.rows) {
        const amount = lineCost(item,price);
        cost.textContent = amount == null ? '—' : money(amount);
        tr.classList.toggle('unpriced',amount == null);
        note.textContent = price === undefined ? 'Check price' : price === null ? 'Price needed' : edited ? 'Your price' : '';
        if (amount == null) gaps++;
        else subtotal += amount;
      }
      const label = gaps === group.rows.length ? 'Unpriced' : (gaps?'Priced subtotal · ':'')+money(subtotal);
      group.subtotal.textContent = filtered ? '' : label;
      unknown += gaps;
      total += subtotal;
    }
    const summary = unknown ? 'Priced subtotal' : 'Estimated total';
    get('label').textContent = summary;
    get('total').textContent = unknown === rows.length ? '—' : money(total);
    reset.disabled = !rows.some(r=>r.edited);
    missing.hidden = !unknown && !filtered;
    missing.textContent = filtered ? 'Show all materials' : unknown+(unknown===1?' price needed':' prices needed');
    missing.setAttribute('aria-pressed',String(filtered));
    save.onclick = ()=>download(projectId,rows,summary,unknown === rows.length ? null : total);
  }
  function filter(value) {
    filtered = value;
    // Keep a row in focus as its missing price is filled in.
    for (const row of rows) row.tr.hidden = filtered && row.price != null;
    for (const group of groups.values()) group.body.hidden = !group.rows.some(r=>!r.tr.hidden);
    get('scroll').scrollTop = 0;
    root.scrollTop = 0;
    update();
  }
  missing.onclick = ()=>filter(!filtered);
  reset.onclick = ()=>{
    overrides = {};
    for (const row of rows) {
      row.price = row.item.price;
      row.edited = false;
      row.input.value = decimal(row.price);
      row.input.removeAttribute('aria-invalid');
      row.input.setCustomValidity('');
    }
    persist();
    filter(false);
  };
  update();
}

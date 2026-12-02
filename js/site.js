// Page wiring: project details from data/site.json, floor picker, 3D viewer, lead form.
const $ = id => document.getElementById(id);
const PLACEHOLDER = '[__]';

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) node.append(c);
  return node;
}

function valueOrPlaceholder(value, suffix = '') {
  if (value) return document.createTextNode(value + suffix);
  return el('span', { class: 'placeholder', title: 'ממתין לנתון' }, PLACEHOLDER + suffix);
}

function digits(s) { return (s || '').replace(/[^\d+]/g, ''); }

async function loadData() {
  const res = await fetch('data/site.json', { cache: 'no-cache' });
  return res.json();
}

function fillFields(data) {
  document.querySelectorAll('[data-field]').forEach(node => {
    const key = node.dataset.field;
    node.replaceChildren(valueOrPlaceholder(data[key]));
  });
  if (data.phone) $('phone-link').href = 'tel:' + digits(data.phone);
  const wa = digits(data.whatsapp || data.phone);
  if (wa) {
    const intl = wa.startsWith('0') ? '972' + wa.slice(1) : wa.replace('+', '');
    $('whatsapp').href = `https://wa.me/${intl}?text=${encodeURIComponent('שלום, אשמח לפרטים על שטחים להשכרה בבית הלר')}`;
    $('whatsapp').target = '_blank'; $('whatsapp').rel = 'noopener';
  }
  $('travel').replaceChildren(...data.travel.map(t => el('li', {}, el('span', {}, t.label), el('strong', {}, valueOrPlaceholder(t.value)))));
  if (data.mapUrl) {
    $('map').replaceChildren(el('iframe', { src: data.mapUrl, title: 'מפת המיקום', loading: 'lazy', referrerpolicy: 'no-referrer-when-downgrade' }));
  }
  $('sample-badge').hidden = !data.sampleData;
}

// ---- 3D viewer (loaded only when asked) ----
let viewerApi = null;
const viewerBox = $('viewer');
const statusBox = $('viewer-status');
const BUILDING = { url: 'assets/models/building.glb', title: 'הבניין כולו' };

function setStatus(text) {
  statusBox.hidden = !text;
  statusBox.textContent = text || '';
}

async function ensureViewer() {
  if (viewerApi) return viewerApi;
  setStatus('מכינים את התצוגה…');
  const { createViewer } = await import('./viewer.js');
  viewerApi = createViewer(viewerBox, { onStatus: setStatus });
  viewerBox.classList.add('live');
  viewerBox.querySelector('.viewer-tools').hidden = false;
  $('osm-credit').hidden = false;
  const pressed = document.querySelector('.chip[aria-pressed="true"]');
  viewerApi.setLook(pressed?.dataset.look || 'day');
  return viewerApi;
}

async function showInViewer(url, title, opts) {
  const api = await ensureViewer();
  $('viewer-title').textContent = title;
  $('viewer-building').hidden = url === BUILDING.url;
  return api.show(url, { ...opts, building: url === BUILDING.url });
}

$('viewer-start').addEventListener('click', () => showInViewer(BUILDING.url, BUILDING.title));
$('viewer-fit').addEventListener('click', () => viewerApi?.fit());
$('viewer-building').addEventListener('click', () => showInViewer(BUILDING.url, BUILDING.title));
document.querySelectorAll('.chip[data-look]').forEach(chip => chip.addEventListener('click', () => {
  document.querySelectorAll('.chip[data-look]').forEach(c => c.setAttribute('aria-pressed', String(c === chip)));
  viewerApi?.setLook(chip.dataset.look);
}));

// ---- Floor picker ----
function renderFloors(data) {
  const list = $('floor-list');
  let selected = data.floors.find(f => f.id === 'office-03') || data.floors[0];
  const buttons = data.floors.map(f => el('button', {
    type: 'button', class: 'floor-btn', 'aria-pressed': 'false',
    onclick: () => { selected = f; update(); }
  }, el('span', {}, f.label), el('small', {}, f.kind)));
  list.replaceChildren(...buttons);

  function update() {
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(data.floors[i] === selected)));
    $('floor-title').textContent = `${selected.label} · ${selected.kind}`;
    $('floor-image').src = selected.image;
    $('floor-image').alt = `${selected.label}, מבט מתוך המודל`;
    $('units').replaceChildren(...selected.units.map(u => el('tr', {},
      el('td', {}, u.name),
      el('td', {}, valueOrPlaceholder(u.area, u.area ? ' מ״ר' : ' מ״ר')),
      el('td', {}, u.facing || ''),
      el('td', {}, u.status ? el('span', { class: 'status' }, u.status) : valueOrPlaceholder('')),
      el('td', {}, el('a', { href: '#contact', onclick: () => { $('form-floor').value = `${selected.label} · ${u.name}`; } }, 'לפרטים'))
    )));
    $('form-floor').value = selected.label;
  }
  $('floor-3d').addEventListener('click', async () => {
    $('building').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    showInViewer(selected.model, selected.label, { direction: [0.6, 1.1, -0.8] });
  });
  update();
}

// ---- Lead form ----
function setupForm(data) {
  const form = $('lead-form'), msg = $('form-msg');
  form.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(form);
    const name = (fd.get('name') || '').trim(), phone = (fd.get('phone') || '').trim();
    msg.className = 'form-msg full';
    if (!name || digits(phone).length < 9) {
      msg.classList.add('error');
      msg.textContent = !name ? 'נא למלא שם.' : 'נא למלא מספר טלפון תקין.';
      return;
    }
    const body = `שם: ${name}\nטלפון: ${phone}\nמחפשים: ${fd.get('type')}\nשטח: ${fd.get('size')}\nקומה: ${fd.get('floor') || ''}`;
    const wa = digits(data.whatsapp);
    if (data.email) {
      location.href = `mailto:${data.email}?subject=${encodeURIComponent('פנייה מאתר בית הלר')}&body=${encodeURIComponent(body)}`;
    } else if (wa) {
      const intl = wa.startsWith('0') ? '972' + wa.slice(1) : wa.replace('+', '');
      window.open(`https://wa.me/${intl}?text=${encodeURIComponent(body)}`, '_blank', 'noopener');
    } else {
      msg.classList.add('error');
      msg.textContent = 'זו גרסת תצוגה: הטופס עדיין לא מחובר לכתובת קבלת פניות.';
      return;
    }
    msg.classList.add('ok');
    msg.textContent = 'תודה! נחזור אליכם בהקדם.';
    form.reset();
  });
}

// ---- Mobile menu ----
const toggle = document.querySelector('.menu-toggle'), nav = $('site-nav');
toggle.addEventListener('click', () => {
  const open = nav.classList.toggle('open');
  toggle.setAttribute('aria-expanded', String(open));
});
nav.addEventListener('click', e => {
  if (e.target.closest('a')) { nav.classList.remove('open'); toggle.setAttribute('aria-expanded', 'false'); }
});

loadData().then(data => { fillFields(data); renderFloors(data); setupForm(data); })
  .catch(err => console.error('site.json', err));

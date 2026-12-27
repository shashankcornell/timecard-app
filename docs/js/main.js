import { findCard, straighten } from './card.js';
import { readPunches } from './punches.js';
import { loadReader, read } from './reader.js';
import { buildCard, judge, minutes, iso, fromIso, weekdayOf } from './rules.js';
import { totals, hm, clock, OVER_TIMES } from './hours.js';
import { takePhoto } from './camera.js';
import { load, store, csv } from './storage.js';

const $ = id => document.getElementById(id), DAY = 864e5;
const NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const pause = () => new Promise(r => setTimeout(r, 15));
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const dateOf = (week, d) => iso(fromIso(week) + d * DAY);
const pretty = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const usd = n => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

let photo = null, quad = null, card = null, sheet = null, dirty = false;

function show(id) {
  for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== id;
  scrollTo(0, 0);
}
function ask(text, yes) {
  $('askText').textContent = text; $('askYes').textContent = yes; $('ask').hidden = false; $('askNo').focus();
  return new Promise(r => { const end = v => () => { $('ask').hidden = true; r(v); }; $('askYes').onclick = end(true); $('askNo').onclick = end(false); });
}

// ---------- when something goes wrong, say what ----------
const VERSION = 5, STEP = 'timecards.step';
const step = t => { try { t ? localStorage.setItem(STEP, t) : localStorage.removeItem(STEP); } catch { /* private browsing */ } };
$('problemOk').onclick = () => { $('problem').hidden = true; };
function problem(text, e) {
  const os = navigator.userAgent.match(/(?:iPhone OS|CPU OS|Android) [\d_.]+/)?.[0].replace(/_/g, '.') ?? '';
  $('problemText').textContent = text; $('problemDetail').textContent = `Details: ${e ? `${e.name || 'Error'}: ${e.message || e}` : 'page closed'} | ${os} | version ${VERSION}`.slice(0, 400);
  $('problem').hidden = false;
}
try { // a step still recorded means the phone shut the page down in the middle of it
  const s = localStorage.getItem(STEP);
  if (s) { step(''); problem(`The phone closed the app while it was ${s}. Close other apps and try again. If it keeps happening, send a screenshot of this message.`, new Error('stopped while ' + s)); }
} catch { /* private browsing */ }

// ---------- the reader, and offline use ----------
const inFrame = self !== top;
async function fetchBytes(url, size, onPart) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + ' ' + res.status);
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  // Fill one buffer as it arrives, so the file is never in memory twice.
  let all = new Uint8Array(size), n = 0; const rd = res.body.getReader();
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    if (n + value.length > all.length) { const more = new Uint8Array((n + value.length) * 1.2 | 0); more.set(all); all = more; }
    all.set(value, n); n += value.length; onPart(n);
  }
  return n === all.length ? all : all.slice(0, n);
}
let ready = null;
function prepare() {
  return ready ??= (async () => {
    const mb = n => Math.round(n / 1048576), got = { a: 0, b: 0 }, tell = () => { $('status').textContent = `Loading the reader: ${mb(got.a + got.b)} MB of about 35 MB`; };
    const [ort, wasm, model, letters] = await Promise.all([
      import('../lib/ort.wasm.min.mjs'),
      fetchBytes('lib/ort-wasm-simd-threaded.wasm', 14848852, n => { got.a = n; tell(); }),
      fetchBytes('model/reader.onnx', 21234383, n => { got.b = n; tell(); }),
      fetch('model/letters.json').then(r => r.json()),
    ]);
    ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = wasm;
    ort.env.wasm.wasmPaths = new URL('lib/', document.baseURI).href;
    await loadReader(ort, model, letters);
    ort.env.wasm.wasmBinary = undefined; // loaded, so the copy can go
    $('status').textContent = 'Ready';
  })().catch(e => { ready = null; console.error(e); $('status').textContent = 'The reader did not load. Check the internet and try again.'; problem('The part that reads the times did not start on this phone.', e); throw e; });
}
let touched = false; addEventListener('pointerdown', () => { touched = true; }, { capture: true, once: true });
async function offline() {
  if (inFrame || !('serviceWorker' in navigator)) return;
  try {
    // When a new version has been saved, switch to it, but never while a card is open.
    if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { if (!touched) location.reload(); }, { once: true });
    await navigator.serviceWorker.register('service-worker.js');
    await navigator.serviceWorker.ready; // resolves only after every file has been saved
    navigator.storage?.persist?.();
    await ready; $('status').textContent = 'Ready to use offline';
  } catch (e) { console.error(e); }
}
prepare().then(offline, () => {});

// ---------- photo ----------
async function openPhoto(file) {
  if (!file) return;
  $('problem').hidden = true; step('opening the photo');
  $('busyTitle').textContent = 'Finding the card'; $('bar').removeAttribute('value'); show('busy'); await pause();
  let url;
  try {
    if (file instanceof HTMLCanvasElement) return await locate(file);
    url = URL.createObjectURL(file);
    const im = new Image(); // the browser turns the photo upright
    await new Promise((ok, no) => { im.onload = ok; im.onerror = () => no(new Error(`cannot open ${file.type || 'this file'}, ${file.size} bytes`)); im.src = url; });
    const k = Math.min(1, 2212 / Math.max(im.naturalWidth, im.naturalHeight));
    const c = el('canvas', { width: Math.round(im.naturalWidth * k), height: Math.round(im.naturalHeight * k) });
    c.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0, c.width, c.height);
    await locate(c);
  } catch (e) {
    console.error(e); show('home'); problem('That photo could not be opened.', e);
  } finally { if (url) URL.revokeObjectURL(url); step(''); }
}
const pixels = c => c.getContext('2d').getImageData(0, 0, c.width, c.height);
const inside = (q, c) => q.map(([x, y]) => [Math.max(8, Math.min(c.width - 8, x)), Math.max(8, Math.min(c.height - 8, y))]);
async function locate(c) {
  photo = c; step('finding the card'); await pause();
  const r = findCard(pixels(c)); quad = inside(r.quad, c);
  if (r.found && r.score > 0.55) return readCard();
  adjust(true);
}
function adjust(lost) {
  $('adjustMsg').textContent = (lost ? 'I could not find the card for certain. ' : '') + 'Drag the four dots to the corners of the box where the times are stamped, from the top line of Monday to the bottom line of Sunday.';
  show('adjust'); draw();
}
function draw() {
  const v = $('photo'), g = v.getContext('2d'); v.width = photo.width; v.height = photo.height;
  g.drawImage(photo, 0, 0);
  const u = photo.width / v.clientWidth;
  g.lineWidth = 2.5 * u; g.strokeStyle = '#ff7a00'; g.beginPath(); quad.forEach(p => g.lineTo(...p)); g.closePath(); g.stroke();
  for (const p of quad) { g.beginPath(); g.arc(p[0], p[1], 13 * u, 0, 7); g.fillStyle = '#ff7a0055'; g.fill(); g.stroke(); g.beginPath(); g.arc(p[0], p[1], 2 * u, 0, 7); g.fillStyle = '#ff7a00'; g.fill(); }
}
let drag = null;
const spot = e => { const b = $('photo').getBoundingClientRect(), u = photo.width / b.width; return [(e.clientX - b.left) * u, (e.clientY - b.top) * u, u]; };
$('photo').onpointerdown = e => {
  const [x, y] = spot(e), d = quad.map(p => Math.hypot(p[0] - x, p[1] - y)), i = d.indexOf(Math.min(...d));
  drag = { i, dx: quad[i][0] - x, dy: quad[i][1] - y }; $('photo').setPointerCapture(e.pointerId);
};
$('photo').onpointermove = e => { if (!drag) return; const [x, y] = spot(e); quad[drag.i] = [Math.max(0, Math.min(photo.width, x + drag.dx)), Math.max(0, Math.min(photo.height, y + drag.dy))]; draw(); };
$('photo').onpointerup = $('photo').onpointercancel = () => { drag = null; };
$('rotate').onclick = async () => {
  const c = el('canvas', { width: photo.height, height: photo.width }), g = c.getContext('2d', { willReadFrequently: true });
  g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(photo, 0, 0);
  photo = c; quad = inside(findCard(pixels(c)).quad, c); adjust(false);
};
$('readBtn').onclick = () => readCard();
for (const id of ['camera', 'gallery']) $(id).onchange = e => { const f = e.target.files[0]; e.target.value = ''; openPhoto(f); };

$('shoot').onclick = async () => {
  $('shoot').disabled = true;
  try { $('camNote').hidden = true; $('problem').hidden = true; step('using the camera'); const shot = await takePhoto(); step(''); if (shot) await openPhoto(shot); }
  catch (e) {
    console.warn('camera', e.name); step('');
    if (!['NotAllowedError', 'NotFoundError', 'NotSupportedError', 'SecurityError'].includes(e.name)) problem('The camera did not take the picture.', e);
    $('camNote').textContent = e.name === 'NotFoundError' ? 'No camera was found on this device.'
      : inFrame ? 'The camera is blocked here. If you are in the Claude app, open this page in Chrome and allow the camera. Or try the button below.'
      : 'The camera is not allowed for this app. Allow it in the browser settings, or use the button below.';
    $('camNote').hidden = false; $('phoneCam').hidden = false;
  } finally { $('shoot').disabled = false; }
};

// ---------- reading ----------
async function readCard() {
  $('busyTitle').textContent = 'Reading the card'; $('bar').removeAttribute('value'); show('busy'); await pause();
  try {
    step('getting the reader ready');
    let failed = null; await prepare().catch(e => { failed = e; });
    step('reading the times');
    const t0 = performance.now(); sheet = straighten(pixels(photo), quad);
    const tell = async (i, n) => { $('busyTitle').textContent = `Reading punch ${i + 1} of ${n}`; $('bar').value = i / n; await pause(); };
    let readings;
    if (!failed) try { readings = await readPunches(sheet, read, judge, tell); } catch (e) { console.error(e); failed = e; }
    // Reader not working on this phone: still cut out every punch, for a person to type in.
    readings ??= await readPunches(sheet, async () => '', judge, tell);
    const r = buildCard(readings);
    card = { id: null, name: '', week: iso(r.week ?? thisMonday()), weekSure: r.week != null, rate: '', off: r.off, shifts: r.shifts, seconds: (performance.now() - t0) / 1000 };
    console.info(`read ${readings.length} punches in ${card.seconds.toFixed(1)} s`);
    dirty = true; review();
    if (failed) problem('The times could not be read automatically on this phone. The punches are shown below so you can type the times in.', failed);
  } catch (e) { console.error(e); show('home'); problem('The card could not be read.', e); } finally { step(''); }
}
const thisMonday = () => { const n = new Date(), t = Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()); return t - weekdayOf(t) * DAY; };
$('blank').onclick = () => { sheet = null; photo = null; card = { id: null, name: '', week: iso(thisMonday()), weekSure: true, rate: '', off: [], shifts: [] }; dirty = false; review(); };

// ---------- the table ----------
function review() {
  $('name').value = card.name; $('week').value = card.week; payOptions();
  $('names').replaceChildren(...[...new Set(load().map(c => c.name))].map(n => el('option', { value: n })));
  $('cardView').hidden = !sheet; $('cardView').open = false;
  if (sheet) { const c = $('sheet'); c.width = sheet.width; c.height = sheet.height; c.getContext('2d').putImageData(new ImageData(sheet.data, sheet.width, sheet.height), 0, 0); }
  days(); show('review');
}
const toInput = t => t == null ? '' : `${String(t / 60 | 0).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
const fromInput = v => v ? +v.slice(0, 2) * 60 + +v.slice(3, 5) : null;

function days() {
  $('days').replaceChildren(...NAMES.map((n, d) => {
    const mine = card.shifts.filter(s => s.day === d), day = el('div', { className: 'day' });
    const add = el('button', { className: 'add', textContent: 'Add shift', ariaLabel: `Add shift on ${n}` });
    add.onclick = () => { card.shifts.push({ day: d, start: null, end: null, crops: [], why: [], ok: true }); card.shifts.sort((a, b) => a.day - b.day); dirty = true; days(); };
    const note = card.off.includes(d) && !mine.length ? ' · Day off' : mine.length ? '' : ' · No punches';
    day.append(el('h3', {}, el('div', {}, n + ' ', el('span', { textContent: pretty(fromIso(card.week) + d * DAY) + note })), add), ...mine.map(row));
    return day;
  }));
  sums();
}
function row(s) {
  const box = el('div', { className: 'shift' }), out = el('output');
  const field = (label, key) => {
    const i = el('input', { type: 'time', value: toInput(s[key]), ariaLabel: `${label}, ${NAMES[s.day]}` });
    i.oninput = () => { s[key] = fromInput(i.value); dirty = true; paint(); sums(); };
    return el('label', {}, label, i);
  };
  const del = el('button', { className: 'del', textContent: '×', ariaLabel: `Remove this ${NAMES[s.day]} shift` });
  del.onclick = async () => { if ((s.start == null && s.end == null) || await ask(`Remove this ${NAMES[s.day]} shift?`, 'Remove')) { card.shifts = card.shifts.filter(x => x !== s); dirty = true; days(); } };
  const why = el('p', { className: 'why' }), yes = el('button', { className: 'btn confirm', textContent: 'These times are right' });
  yes.onclick = () => { s.ok = true; dirty = true; paint(); sums(); };
  const clips = el('div', { className: 'clips' }), pics = (s.crops || []).filter(Boolean);
  for (const p of pics) { const c = el('canvas', { width: p.width, height: p.height }); c.getContext('2d').putImageData(new ImageData(p.data, p.width, p.height), 0, 0); c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Photo of the punch'); clips.append(c); }
  if (pics.length) box.append(clips);
  box.append(el('div', { className: 'times' }, field('In', 'start'), field('Out', 'end'), del, out), why, yes);
  function paint() {
    const m = minutes(s), late = m != null && s.end < s.start, waiting = !s.ok || m == null;
    out.textContent = m == null ? '' : hm(m) + (late ? ', out the next day' : '');
    box.classList.toggle('flag', waiting);
    why.textContent = m == null ? [...s.why, `Fill in the ${s.start == null ? 'in' : 'out'} time.`].join('. ') : s.why.join('. ');
    why.hidden = !waiting || !why.textContent; yes.hidden = s.ok || m == null;
  }
  paint(); return box;
}
const num = v => parseFloat(String(v ?? '').replace(',', '.'));
function figures() {
  const rate = num(card.rate) || 0, tax = card.taxOn ? num(card.tax) : null, badTax = card.taxOn && !(tax >= 0 && tax <= 100);
  return { rate, tax, badTax, t: totals(card.shifts, rate, { overtime: card.overtime, tax: badTax ? null : tax }) };
}
function payOptions() { // show the card's pay settings in the form
  $('rate').value = card.rate; $('overtime').checked = !!card.overtime; $('taxOn').checked = !!card.taxOn; $('tax').value = card.tax ?? ''; $('taxBox').hidden = !card.taxOn;
}
function sums() {
  const { rate, tax, badTax, t } = figures(), n = t.waiting, held = n > 0 || !card.weekSure;
  $('banner').hidden = !card.shifts.length && card.weekSure;
  $('banner').className = held ? '' : 'ok';
  $('banner').textContent = n ? `Check ${n} highlighted ${n === 1 ? 'shift' : 'shifts'} before the total is shown` : !card.weekSure ? 'No printed date was found. Set the week below.' : 'Every shift is ready. Compare them with the card before you save.';
  $('hours').textContent = held ? 'Waiting' : hm(t.mins);
  $('total').textContent = held ? 'Waiting' : badTax ? 'Enter tax rate' : usd(t.pay ?? 0);
  $('totalName').textContent = card.taxOn ? 'Total after tax' : 'Total pay';
  $('total').classList.toggle('small', held || badTax);
  const time = m => `${+(m / 60).toFixed(2)} h`, lines = [];
  if (!held && t.pay != null) {
    if (t.over) lines.push([`Regular, ${time(t.mins - t.over)} at ${usd(rate)}`, t.regular], [`Overtime, ${time(t.over)} at ${+(rate * OVER_TIMES).toFixed(3) === +(rate * OVER_TIMES).toFixed(2) ? usd(rate * OVER_TIMES) : '$' + rate * OVER_TIMES}`, t.extra]);
    if (card.taxOn && !badTax) lines.push(['Pay before tax', t.gross], [`Tax at ${tax}%`, -t.taken]);
  }
  $('lines').replaceChildren(...lines.map(([k, v]) => el('div', {}, el('span', { textContent: k }), el('b', { textContent: usd(v) }))));
  $('hold').textContent = held ? 'Totals appear once everything above is checked.' : badTax ? 'Enter a tax rate from 0 to 100, or untick Deduct tax.'
    : [t.over ? '' : `${(t.mins / 60).toFixed(2)} hours at ${usd(rate)} an hour.`, card.overtime && !t.over ? 'Not over 40 hours, so no overtime.' : '',
      `Exact punched time, with no lunch deduction or rounding${card.taxOn ? '' : ', before tax'}.`].filter(Boolean).join(' ');
  $('save').disabled = held || badTax || !card.shifts.length;
}
$('name').oninput = e => {
  card.name = e.target.value; dirty = true;
  const last = load().find(c => c.name.toLowerCase() === card.name.trim().toLowerCase());
  if (last && !card.rate && !card.overtime && !card.taxOn) { // same person as before: bring back how they are paid
    Object.assign(card, { rate: last.rate ? String(last.rate) : '', overtime: !!last.overtime, taxOn: last.tax != null, tax: last.tax ?? '' }); payOptions(); sums();
  }
};
$('week').onchange = e => { if (!e.target.value) { e.target.value = card.week; return; } const t = fromIso(e.target.value); card.week = iso(t - weekdayOf(t) * DAY); e.target.value = card.week; card.weekSure = true; dirty = true; days(); };
$('rate').oninput = e => { e.target.value = e.target.value.replace(/[^\d.,]/g, ''); card.rate = e.target.value; dirty = true; sums(); };
$('overtime').onchange = e => { card.overtime = e.target.checked; dirty = true; sums(); };
$('taxOn').onchange = e => { card.taxOn = e.target.checked; $('taxBox').hidden = !card.taxOn; dirty = true; sums(); if (card.taxOn) $('tax').focus(); };
$('tax').oninput = e => { e.target.value = e.target.value.replace(/[^\d.,]/g, ''); card.tax = e.target.value; dirty = true; sums(); };
$('again').onclick = async () => { if (await ask('Reading again replaces the times in the table.', 'Read again')) adjust(false); };

// ---------- saving ----------
$('save').onclick = async () => {
  const name = card.name.trim();
  if (!name) { $('name').focus(); $('hold').textContent = 'Enter a name to save this card.'; return; }
  const list = load(), same = list.find(c => c.id !== card.id && c.week === card.week && c.name.toLowerCase() === name.toLowerCase());
  if (same && !await ask(`${name} already has a saved card for this week. Replace it?`, 'Replace')) return;
  const { rate, tax, t } = figures();
  const rec = { id: card.id || String(Date.now()), name, week: card.week, rate: rate || '', off: card.off, mins: t.mins, overtime: !!card.overtime, over: t.over, gross: t.gross ?? null, tax, taken: t.taken ?? null, pay: t.pay, shifts: card.shifts.map(({ day, start, end }) => ({ day, start, end })) };
  if (!store([rec, ...list.filter(c => c.id !== rec.id && c !== same)])) { $('hold').textContent = 'This phone would not save the card. Write the total down before you leave.'; return; }
  dirty = false; home();
};
function home() {
  const list = load().sort((a, b) => b.week.localeCompare(a.week) || a.name.localeCompare(b.name));
  $('savedBox').hidden = !list.length; $('exportNote').textContent = '';
  $('saved').replaceChildren(...list.map(c => {
    const open = el('button', {}, c.name, el('small', { textContent: `Week of ${pretty(fromIso(c.week))} · ${hm(c.mins)}` }));
    open.onclick = () => { sheet = null; card = { ...c, rate: c.rate ? String(c.rate) : '', taxOn: c.tax != null, tax: c.tax ?? '', weekSure: true, shifts: c.shifts.map(s => ({ ...s, crops: [], why: [], ok: true })) }; dirty = false; review(); };
    const del = el('button', { className: 'del', textContent: '×', ariaLabel: `Delete ${c.name}` });
    del.onclick = async () => { if (await ask(`Delete ${c.name}'s card for the week of ${pretty(fromIso(c.week))}?`, 'Delete')) { store(load().filter(x => x.id !== c.id)); home(); } };
    return el('li', {}, open, el('strong', { textContent: c.pay == null ? '' : usd(c.pay) }), del);
  }));
  photo = sheet = card = null; show('home');
}
for (const b of document.querySelectorAll('[data-home]')) b.onclick = async () => { if (!dirty || await ask('Leave without saving this card?', 'Leave')) { dirty = false; home(); } };
addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });
$('export').textContent = inFrame ? 'Copy all for a spreadsheet' : 'Export all as a spreadsheet';
$('export').onclick = async () => {
  const text = csv(load(), { clock, dateOf, minutes }), file = new File([text], `time-cards-${iso(Date.now())}.csv`, { type: 'text/csv' });
  try {
    if (inFrame) { await navigator.clipboard.writeText(csv(load(), { clock, dateOf, minutes }, '\t').slice(1)); $('exportNote').textContent = 'Copied. Paste it into a spreadsheet.'; return; }
    if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] });
    const a = el('a', { href: URL.createObjectURL(file), download: file.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (e) { if (e.name !== 'AbortError') $('exportNote').textContent = 'The export did not work on this phone.'; }
};
home();

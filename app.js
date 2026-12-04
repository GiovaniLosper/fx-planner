import { KINDS, MAX_MOVES, PROPS, STAGE, STANDBY, TYPES, addMove, callState, canMove, canWear, conflicts, createHistory, cueAt, cueSheet, exampleScene, isActive, makeCue, makeProp, markerAt, newId, parseScene, wearerOf } from './core.js';
import { openLibrary } from './library.js';
import { floorPlan } from './plan.js';
import { playCue, setSound, soundOn, soundTrack, stopSounds } from './sound.js';
import { decodeScene, encodeScene } from './share.js';

const $ = s => document.querySelector(s);
const h = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
const status = msg => { $('#status').textContent = msg; };

let view;
try {
  const { createView } = await import('./scene3d.js');
  view = createView($('#view'), $('#labels'));
} catch (err) {
  status('The 3D view could not start. It needs WebGL and an internet connection for the three.js library.');
  throw err;
}

// A browser that refuses storage still works, it just forgets on reload.
function storageOrMemory() {
  try { localStorage.getItem('x'); return localStorage; }
  catch { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; }
}
const library = openLibrary(storageOrMemory());
let recorder = null;
let scene = library.current, selected = null, tool = null, time = 0, playing = false, last = 0, activeKey = '', dirty = true, moving = null;
let history = createHistory();

const find = id => scene.cues.find(c => c.id === id) || scene.markers.find(m => m.id === id) || scene.props.find(p => p.id === id);
const listOf = item => (item.type ? scene.cues : Object.hasOwn(PROPS, item.kind) ? scene.props : scene.markers);
const limit = list => (list === scene.cues ? 60 : list === scene.props ? 80 : 40);
const round = v => Math.round(Math.min(STAGE, Math.max(-STAGE, v)) * 10) / 10;
const save = () => { try { library.save(scene); } catch { status('This browser would not save the scene. Use Export to keep it.'); } };

function dot(color) { const d = h('i', { className: 'dot' }); d.style.background = color; return d; }
const toolButtons = [];
function buildTools() {
  const add = (box, key, label, color) => {
    const b = h('button', { type: 'button', ariaPressed: 'false' }, dot(color), label);
    b.onclick = () => arm(tool === key ? null : key);
    $(box).append(b); toolButtons.push([key, b]);
  };
  for (const [k, d] of Object.entries(TYPES)) add('#effects', k, d.label, d.color);
  for (const [k, label] of Object.entries(KINDS)) add('#markers', k, label, { actor: '#8fa8ff', crew: '#ffe066', camera: '#d6d9df' }[k]);
  for (const [k, d] of Object.entries(PROPS)) add('#scenery', k, d.label, d.color);
}
function arm(key) {
  tool = key; moving = null;
  for (const [k, b] of toolButtons) b.ariaPressed = String(k === key);
  status(key ? `Click the floor to place: ${(TYPES[key] ?? PROPS[key] ?? { label: KINDS[key] }).label.toLowerCase()}. Esc cancels.` : 'Drag to orbit, scroll to zoom, drag an item to move it.');
}
function addAt(key, p) {
  const isCue = Object.hasOwn(TYPES, key), isProp = Object.hasOwn(PROPS, key), list = isCue ? scene.cues : isProp ? scene.props : scene.markers;
  if (list.length >= limit(list)) return status('That is the most this scene can hold.');
  const item = isCue ? makeCue(key, p.x, p.z, Math.min(scene.length, Math.round(time * 10) / 10)) : isProp ? makeProp(key, p.x, p.z) : { id: newId(), kind: key, name: `${KINDS[key]} ${list.filter(m => m.kind === key).length + 1}`, x: p.x, z: p.z };
  list.push(item); selected = item.id; arm(null); changed();
}
function remove() {
  // A hit worn by someone who is leaving stays on the floor where they started.
  for (const cue of scene.cues) if (cue.wearer === selected && cue.id !== selected) { const w = wearerOf(scene, cue); Object.assign(cue, { x: w.x, z: w.z }); delete cue.wearer; }
  moving = null;
  for (const key of ['cues', 'markers', 'props']) scene[key] = scene[key].filter(i => i.id !== selected);
  selected = null; changed();
}

// Moving a person moves their whole route with them.
function shift(item, dx, dz, from = item) {
  const origin = structuredClone(from);
  item.x = round(origin.x + dx); item.z = round(origin.z + dz);
  if (origin.path) item.path = origin.path.map(p => ({ t: p.t, x: round(p.x + dx), z: round(p.z + dz) }));
}
function placeMove(p) {
  const item = find(moving);
  const t = item && addMove(item, p, time, scene.length);
  if (!t) return status('No room for another move. Lengthen the scene or remove one.');
  seek(t); changed(); status(`${item.name} arrives at ${t.toFixed(1)} s. Click again for the next move, Esc to finish.`);
}
function startMoving(id) {
  arm(null); moving = id; setPlaying(false);
  status('Click the floor where they go next. Scrub first to set the arrival time. Esc to finish.');
}
function wearSelect(cue) {
  const s = h('select', {}, h('option', { value: '', textContent: 'Nobody (on the set)' }), ...scene.markers.filter(canMove).map(m => h('option', { value: m.id, textContent: m.name })));
  s.value = cue.wearer ?? '';
  s.onchange = () => {
    if (s.value) cue.wearer = s.value;
    else { const at = cueAt(scene, cue, cue.t); delete cue.wearer; Object.assign(cue, { x: round(at.x), z: round(at.z) }); }
    changed();
  };
  return s;
}
function moves(item) {
  const list = (item.path ?? []).map((p, i) => {
    const input = (key, min, max, label) => {
      const el = numberInput(p, key, min, max, 0.1); el.ariaLabel = `Move ${i + 1} ${label}`; el.title = label;
      el.onchange = () => { const v = el.valueAsNumber; if (Number.isFinite(v)) p[key] = Math.min(max, Math.max(min, v)); item.path.sort((a, b) => a.t - b.t); changed(); };
      return el;
    };
    const x = h('button', { type: 'button', className: 'danger', textContent: '×', ariaLabel: `Remove move ${i + 1}` });
    x.onclick = () => { item.path.splice(i, 1); if (!item.path.length) delete item.path; changed(); };
    return h('div', { className: 'move' }, input('t', 0, scene.length, 'arrives (s)'), input('x', -STAGE, STAGE, 'left / right'), input('z', -STAGE, STAGE, 'back / front'), x);
  });
  const add = h('button', { type: 'button', textContent: 'Add move', disabled: list.length >= MAX_MOVES }); add.onclick = () => startMoving(item.id);
  const hold = h('button', { type: 'button', textContent: 'Wait until playhead', disabled: list.length >= MAX_MOVES });
  hold.onclick = () => {
    const lastT = item.path?.at(-1)?.t ?? 0;
    if (time <= lastT + 0.05) return status('Scrub past their last arrival first.');
    addMove(item, markerAt(item, lastT), time, scene.length); changed();
  };
  const head = list.length ? [h('div', { className: 'move cols' }, ...['Time', 'L / R', 'B / F', ''].map(t => h('span', { textContent: t })))] : [];
  return [h('h2', { textContent: 'Moves', className: 'sub' }), ...head, ...list, h('div', { className: 'row wrap' }, add, hold)];
}

function duplicate() {
  const item = find(selected); if (!item) return;
  const list = listOf(item);
  if (list.length >= limit(list)) return status('That is the most this scene can hold.');
  const copy = structuredClone(item); copy.id = newId(); shift(copy, 1, 1);
  list.push(copy); selected = copy.id; changed();
}

function field(label, input) { return h('label', { className: 'field' }, h('span', { textContent: label }), input); }
function numberInput(item, key, min, max, step) {
  const i = h('input', { type: 'number', min, max, step, value: Math.round(item[key] * 100) / 100 });
  i.onchange = () => { const v = i.valueAsNumber; if (Number.isFinite(v)) item[key] = Math.min(max, Math.max(min, v)); i.value = item[key]; changed(); };
  return i;
}
function inspector() {
  const box = $('#inspector'), item = find(selected);
  if (!item) return box.replaceChildren(h('p', { className: 'empty', textContent: 'Click an item on the set or the timeline to edit it.' }));
  const name = h('input', { value: item.name, maxLength: 60 });
  name.onchange = () => { item.name = name.value.trim() || item.name; name.value = item.name; changed(); };
  const rows = [field('Name', name)];
  if (item.type && canWear(item.type)) rows.push(field('Worn by', wearSelect(item)));
  if (!item.wearer) {
    const label = item.path ? 'Start ' : '';
    rows.push(field(`${label}left / right`, numberInput(item, 'x', -STAGE, STAGE, 0.1)), field(`${label}back / front`, numberInput(item, 'z', -STAGE, STAGE, 0.1)));
  }
  if (item.type) {
    rows.push(field('Starts (s)', numberInput(item, 't', 0, scene.length, 0.1)), field('Lasts (s)', numberInput(item, 'duration', 0.1, 120, 0.1)));
    const power = h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: item.intensity });
    power.oninput = () => { item.intensity = power.valueAsNumber; save(); };
    power.onchange = () => changed();
    rows.push(field('Intensity', power), field(TYPES[item.type].hazard ? 'Standoff (m)' : 'Reach (m)', numberInput(item, 'radius', 0.5, 30, 0.5)));
    if (item.type === 'fan') rows.push(field('Aim (degrees)', numberInput(item, 'heading', 0, 359, 5)));
  }
  if (Object.hasOwn(PROPS, item.kind)) rows.push(field('Width (m)', numberInput(item, 'width', 0.3, 30, 0.1)), field('Height (m)', numberInput(item, 'height', 0.3, 12, 0.1)), field('Turn (degrees)', numberInput(item, 'heading', 0, 359, 15)));
  if (!item.type && canMove(item)) rows.push(...moves(item));
  const copy = h('button', { type: 'button', textContent: 'Duplicate' }); copy.onclick = duplicate;
  const del = h('button', { type: 'button', className: 'danger', textContent: 'Remove' }); del.onclick = remove;
  box.replaceChildren(...rows, h('div', { className: 'row' }, copy, del));
}
function warnings() {
  const found = conflicts(scene);
  $('#warnings').replaceChildren(...(found.length ? found.map(c => {
    const b = h('button', { type: 'button' }, h('b', { textContent: c.marker.name }), ` is ${c.distance.toFixed(1)} m from ${c.cue.name} (ring ${c.cue.radius} m), ${c.from.toFixed(1)} to ${c.to.toFixed(1)} s`);
    b.onclick = () => { selected = c.cue.id; seek(c.from + Math.min(0.35, (c.to - c.from) / 2)); changed(); };
    return h('li', {}, b);
  }) : [h('li', { className: 'empty', textContent: 'Nobody is inside a hazard ring.' })]));
}
function timeline() {
  $('#scrub').max = scene.length; $('#length').value = scene.length;
  $('#tracks').replaceChildren(...cueSheet(scene).map(cue => {
    const name = h('button', { type: 'button', textContent: cue.name }); name.onclick = () => { selected = cue.id; changed(); };
    const bar = h('button', { type: 'button', className: `block${cue.id === selected ? ' sel' : ''}`, title: 'Drag to retime, or use the arrow keys', ariaLabel: `${cue.name} starts at ${cue.t.toFixed(1)} seconds` });
    const lay = () => { bar.style.left = `${cue.t / scene.length * 100}%`; bar.style.width = `${Math.min(cue.duration, scene.length - cue.t) / scene.length * 100}%`; };
    bar.style.background = TYPES[cue.type].color; lay();
    const lane = h('div', { className: 'lane' }, bar, h('i', { className: 'head' }));
    bar.onpointerdown = e => {
      const x0 = e.clientX, t0 = cue.t, width = lane.clientWidth; bar.setPointerCapture(e.pointerId); selected = cue.id;
      bar.onpointermove = m => { cue.t = Math.round(Math.min(scene.length, Math.max(0, t0 + (m.clientX - x0) / width * scene.length)) * 10) / 10; lay(); dirty = true; };
      bar.onpointerup = bar.onpointercancel = () => { bar.onpointermove = null; changed(); };
    };
    bar.onkeydown = e => { const step = { ArrowLeft: -0.1, ArrowRight: 0.1 }[e.key]; if (!step) return; e.preventDefault(); e.stopPropagation(); cue.t = Math.round(Math.min(scene.length, Math.max(0, cue.t + step)) * 10) / 10; selected = cue.id; changed(); $('.block.sel')?.focus(); };
    return h('div', { className: 'track' }, name, lane);
  }));
  head();
}
function head() {
  for (const el of document.querySelectorAll('.head')) el.style.left = `${Math.max(0, time) / scene.length * 100}%`;
  $('#scrub').value = time; $('#clock').textContent = `${time.toFixed(1)} s`;
  if ($('#call').open) call();
}
// The rehearsal caller: a big readout of the same playhead.
function call() {
  const c = callState(scene, time), names = list => list.map(q => q.name).join(' + ');
  const word = { go: 'GO', standby: 'STAND BY', waiting: 'WAIT', running: 'RUNNING', done: 'END' }[c.state];
  $('#call').dataset.state = c.state;
  $('#call-clock').textContent = `${time < 0 ? '-' : ''}${Math.abs(time).toFixed(1)} s`;
  $('#call-word').textContent = word;
  $('#call-name').textContent = c.state === 'go' ? names(c.go) : c.next.length ? names(c.next) : names(c.running);
  $('#call-count').textContent = c.state !== 'go' && c.next.length ? `in ${c.wait.toFixed(1)} s` : '';
  $('#call-next').textContent = c.state === 'go' && c.next.length ? `Next: ${names(c.next)} in ${c.wait.toFixed(1)} s` : '';
  const shown = c.state === 'go' ? c.go : c.next;
  const flags = [...new Set(conflicts(scene).filter(f => shown.some(q => q.id === f.cue.id)).map(f => `${f.marker.name} (${f.cue.name})`))];
  $('#call-flags').textContent = flags.length ? `Inside a hazard ring: ${flags.join(', ')}` : '';
  $('#call-running').textContent = `Running now: ${names(c.running) || 'nothing'}`;
  $('#call-later').replaceChildren(...c.later.map(q => h('li', { textContent: `${q.t.toFixed(1)} s  ${q.name}` })));
}
async function share() {
  try {
    const link = `${location.origin}${location.pathname}#s=${await encodeScene(scene)}`;
    const local = ['localhost', '127.0.0.1'].includes(location.hostname) ? ' It only opens on this computer; share from the published page to send it to someone.' : '';
    try { await navigator.clipboard.writeText(link); status(`Link copied.${local}`); }
    catch { $('#link').value = link; $('#linkbox').showModal(); $('#link').select(); }
  } catch (err) { status(err.message); }
}
// Opening a link goes through undo, so the scene you already had is one step back.
async function openShared() {
  const code = new URLSearchParams(location.hash.slice(1)).get('s');
  if (!code) return;
  window.history.replaceState(null, '', location.pathname + location.search);
  try {
    const shared = await decodeScene(code);
    if (JSON.stringify(shared) === JSON.stringify(scene)) return status('That link is the scene you already have open.');
    if (addScene(shared)) status('Opened the shared scene as a new one. Yours are in the list at the top.');
  } catch (err) { status(err.message); }
}
function sheetFor(scene) {
  const row = (tag, cells) => h('tr', {}, ...cells.map(c => h(tag, { textContent: c })));
  const cues = cueSheet(scene), found = conflicts(scene);
  const where = c => { const w = wearerOf(scene, c); return w ? `worn by ${w.name}` : `${c.x}, ${c.z}`; };
  const routes = scene.markers.filter(m => m.path);
  return h('article', {},
    h('h1', { textContent: scene.title }), h('p', { textContent: 'Planning preview only. Distances were entered by the planner and are not safety standards.' }),
    h('table', {}, row('th', ['#', 'Time', 'Cue', 'Effect', 'Lasts', 'Ring', 'Position (x, z)']), ...cues.map((c, i) => row('td', [i + 1, `${c.t.toFixed(1)} s`, c.name, TYPES[c.type].label, `${c.duration} s`, `${c.radius} m`, where(c)]))),
    h('h3', { textContent: 'Floor plan' }), floorPlan(scene),
    ...(routes.length ? [h('h3', { textContent: 'Moves' }), h('table', {}, row('th', ['Who', 'Starts at (x, z)', 'Then arrives']), ...routes.map(m => row('td', [m.name, `${m.x}, ${m.z}`, m.path.map(p => `${p.t.toFixed(1)} s at ${p.x}, ${p.z}`).join('; ')])))] : []),
    h('h3', { textContent: 'People inside hazard rings' }),
    found.length ? h('table', {}, row('th', ['Cue', 'Who', 'Distance', 'Ring', 'When']), ...found.map(f => row('td', [f.cue.name, f.marker.name, `${f.distance.toFixed(1)} m`, `${f.cue.radius} m`, `${f.from.toFixed(1)}–${f.to.toFixed(1)} s`]))) : h('p', { textContent: 'None.' }));
}
let printAll = false;
function sheet() { $('#sheet').replaceChildren(...(printAll ? library.all() : [scene]).map(sheetFor)); }
function render() {
  save(); $('#title').value = scene.title; inspector(); warnings(); timeline(); dirty = true;
  scenePicker();
  $('#undo').disabled = !history.canUndo; $('#redo').disabled = !history.canRedo;
}
function changed() { history.record(scene); render(); }
function step(direction) {
  const next = history[direction]();
  if (!next) return;
  scene = next; moving = null; if (!find(selected)) selected = null;
  seek(time); render(); status(direction === 'undo' ? 'Undone.' : 'Redone.');
}
function seek(t) { stopSounds(); time = Math.min(scene.length, Math.max(0, t)); head(); }
function setPlaying(on) {
  playing = on; if (on && time >= scene.length) time = 0;
  if (!on) stopSounds();
  $('#play').textContent = $('#call-play').textContent = on ? 'Pause' : 'Play';
}
function setScene(next) { scene = next; selected = null; setPlaying(false); seek(0); changed(); }
function scenePicker() {
  $('#scenes').replaceChildren(...library.list().map(s => h('option', { value: s.id, textContent: s.title })));
  $('#scenes').value = library.id;
}
// Moving to another saved scene starts a fresh undo history, so undo never crosses scenes.
function openScene(next) { stopRecording(); arm(null); history = createHistory(); setScene(next); }
function addScene(next) { try { openScene(library.add(next)); return true; } catch (err) { status(err.message); return false; } }
const blank = () => ({ version: 1, title: 'Untitled scene', length: 30, cues: [], markers: [], props: [] });

// Video of the 3D view, from the start of the scene to its end. Labels are page text, so they are not in it.
function record() {
  if (recorder) return;
  if (!window.MediaRecorder || !$('#view').captureStream) return status('This browser cannot record video.');
  const type = ['video/mp4;codecs=avc1.4D401F,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/webm;codecs=vp9,opus', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  const stream = $('#view').captureStream(30), track = soundTrack(), parts = [], name = scene.title.replace(/[^\w-]+/g, '-').toLowerCase();
  if (track) stream.addTrack(track.clone());
  setPlaying(false); seek(0);
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 });
  rec.ondataavailable = e => parts.push(e.data);
  rec.onstop = () => {
    stream.getTracks().forEach(t => t.stop());
    const a = h('a', { href: URL.createObjectURL(new Blob(parts, { type: rec.mimeType })), download: `${name}.${rec.mimeType.includes('mp4') ? 'mp4' : 'webm'}` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    status(`Video saved to your downloads${track ? ' with cue sounds' : ', without sound'}.`);
  };
  recorder = rec; rec.start(); setPlaying(true); $('#stoprec').hidden = false;
  status('Recording. Keep this tab in front until the scene ends.');
}
function stopRecording() { if (!recorder) return; const r = recorder; recorder = null; $('#stoprec').hidden = true; r.stop(); setPlaying(false); }

function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
  if (playing) {
    const before = time; time = Math.min(scene.length, time + dt);
    for (const cue of scene.cues) if (cue.t >= before && cue.t < time) playCue(cue);
    head(); if (time >= scene.length) setPlaying(false);
  }
  const key = scene.cues.filter(c => isActive(c, time)).map(c => c.id).join();
  if (dirty || key !== activeKey) {
    const found = conflicts(scene);
    view.sync(scene, selected, new Set(found.map(f => f.cue.id)), new Set(found.map(f => f.marker.id)), time);
    activeKey = key; dirty = false;
  }
  view.draw(scene, time);
  if (recorder && !playing) stopRecording(); // the end of the scene, or a pause
  requestAnimationFrame(tick);
}

const canvas = $('#view');
canvas.onpointerdown = e => {
  canvas.setPointerCapture(e.pointerId);
  const id = tool || moving ? null : view.pick(e);
  let x = e.clientX, y = e.clientY, moved = false;
  // Keep the grab offset, so a tall object does not jump when you drag it by its top.
  const grab = id ? view.floor(e, true) : null, origin = id ? structuredClone(find(id)) : null;
  if (id) { selected = id; inspector(); timeline(); dirty = true; }
  canvas.onpointermove = m => {
    if (!moved && Math.hypot(m.clientX - x, m.clientY - y) < 4) return;
    moved = true;
    if (id) { const p = view.floor(m, true); if (p && grab && !origin.wearer) { shift(find(id), p.x - grab.x, p.z - grab.z, origin); dirty = true; } }
    else { view.orbit(m.clientX - x, m.clientY - y); x = m.clientX; y = m.clientY; }
  };
  canvas.onpointerup = canvas.onpointercancel = u => {
    canvas.onpointermove = null;
    if (id && moved) return changed();
    if (moved || id || u.type !== 'pointerup') return;
    if (moving) { const p = view.floor(u); if (p) placeMove(p); else status('Click inside the grid.'); }
    else if (tool) { const p = view.floor(u); if (p) addAt(tool, p); else status('Click inside the grid.'); }
    else if (selected) { selected = null; changed(); }
  };
};
canvas.addEventListener('wheel', e => { e.preventDefault(); view.zoom(e.deltaY); }, { passive: false });
for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => {
  if (b.dataset.view === 'camera' && !scene.markers.some(m => m.kind === 'camera')) return status('Add a camera first.');
  view.setMode(b.dataset.view);
  for (const o of document.querySelectorAll('[data-view]')) o.ariaPressed = String(o === b);
};
$('#undo').onclick = () => step('undo');
$('#redo').onclick = () => step('redo');
$('#play').onclick = () => setPlaying(!playing);
// Calling from the top gets a lead-in, so a cue at zero still has a stand by.
const fromTop = () => { setPlaying(false); stopSounds(); time = -STANDBY; head(); };
$('#show').onclick = () => { arm(null); $('#call').showModal(); if (time <= 0 || time >= scene.length) fromTop(); else { setPlaying(false); head(); } $('#call-play').focus(); };
$('#call-play').onclick = () => setPlaying(!playing);
$('#call-restart').onclick = fromTop;
$('#call-close').onclick = () => $('#call').close();
$('#call').onclose = () => { setPlaying(false); seek(time); };
$('#share').onclick = share;
const fold = hidden => { $('.timeline').classList.toggle('folded', hidden); $('#fold').textContent = hidden ? 'Show timeline' : 'Hide timeline'; $('#fold').ariaExpanded = String(!hidden); };
$('#fold').onclick = () => fold(!$('.timeline').classList.contains('folded'));
$('#rewind').onclick = () => { setPlaying(false); seek(0); };
$('#scrub').oninput = e => { setPlaying(false); seek(e.target.valueAsNumber); };
$('#length').onchange = e => { try { setScene(parseScene({ ...scene, length: e.target.valueAsNumber })); } catch (err) { status(err.message); } };
$('#title').onchange = e => { scene.title = e.target.value.trim() || 'Untitled scene'; changed(); };
$('#example').onclick = () => { if (confirm('Replace the current scene with the example? Undo brings it back.')) setScene(exampleScene()); };
$('#clear').onclick = () => { if (confirm('Remove everything from the set?')) setScene(blank()); };
$('#scenes').onchange = e => { const next = library.switchTo(e.target.value); if (next) openScene(next); };
$('#new').onclick = () => { if (addScene(blank())) status('New empty scene. The others are in the list at the top.'); };
$('#copy').onclick = () => { if (addScene({ ...structuredClone(scene), title: `${scene.title} copy`.slice(0, 60) })) status('Scene duplicated.'); };
$('#delete').onclick = () => { if (confirm(`Delete the scene "${scene.title}"? This cannot be undone.`)) openScene(library.remove(blank())); };
$('#record').onclick = record;
$('#stoprec').onclick = stopRecording;
$('#sound').onclick = () => { const on = !soundOn(); setSound(on); $('#sound').ariaPressed = String(on); status(on ? 'Cue sounds on. Press Play to hear them.' : 'Cue sounds off.'); };
$('#print-all').onclick = () => { printAll = true; print(); };
addEventListener('afterprint', () => { printAll = false; });
// The More menu closes after a choice, an outside click or Escape.
document.addEventListener('click', e => { if (!e.target.closest?.('summary')) $('#more').open = false; });
$('#export').onclick = () => {
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(scene, null, 2)], { type: 'application/json' })), download: `${scene.title.replace(/[^\w-]+/g, '-').toLowerCase()}.json` });
  a.click(); URL.revokeObjectURL(a.href);
};
$('#import').onclick = () => $('#file').click();
$('#file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { if (f.size > 100000) throw new Error('That file is too large to be a scene.'); if (addScene(parseScene(JSON.parse(await f.text())))) status('Imported as a new scene.'); }
  catch (err) { status(err instanceof SyntaxError ? 'That file is not valid JSON.' : err.message); }
};
$('#print').onclick = () => print();
addEventListener('beforeprint', sheet);
addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) { // nothing behind a dialog should react
    if (e.key === ' ' && $('#call').open && !e.target.closest?.('button')) { e.preventDefault(); setPlaying(!playing); }
    return;
  }
  const key = e.key.toLowerCase();
  // Text and number boxes keep the browser's own undo while you are typing in them.
  if ((e.metaKey || e.ctrlKey) && (key === 'z' || key === 'y') && !e.target.closest?.('input:not([type=range]),textarea')) {
    e.preventDefault(); return step(key === 'y' || e.shiftKey ? 'redo' : 'undo');
  }
  if (e.key === 'Escape') $('#more').open = false;
  if (e.target.closest?.('input,select,textarea,summary')) return;
  if (e.key === ' ' && !e.target.closest?.('button')) { e.preventDefault(); setPlaying(!playing); }
  else if (e.key === 'Escape') arm(null);
  else if (e.key.toLowerCase() === 'r' && !e.metaKey && !e.ctrlKey && find(selected) && 'heading' in find(selected)) { const item = find(selected); item.heading = (item.heading + 15) % 360; changed(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) remove();
  else if (e.key.startsWith('Arrow') && selected) {
    e.preventDefault(); const item = find(selected); if (item.wearer) return status('This hit moves with the person wearing it.');
    const [dx, dz] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    shift(item, dx * 0.2, dz * 0.2); changed();
  }
});

// ?t=12 opens the scene at that moment, handy for sharing a frame.
const start = Number(new URLSearchParams(location.search).get('t'));
buildTools(); changed(); if (start > 0) seek(start);
openShared(); addEventListener('hashchange', openShared);
window.planner = { seek, get scene() { return scene; } };
requestAnimationFrame(tick);

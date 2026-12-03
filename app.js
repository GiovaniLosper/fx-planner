import { KINDS, PROPS, STAGE, TYPES, conflicts, cueSheet, exampleScene, isActive, makeCue, makeProp, newId, parseScene } from './core.js';

const $ = s => document.querySelector(s);
const KEY = 'fx-planner-scene';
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

function load() { try { return parseScene(JSON.parse(localStorage.getItem(KEY))); } catch { return exampleScene(); } }
let scene = load(), selected = null, tool = null, time = 0, playing = false, last = 0, activeKey = '', dirty = true;

const find = id => scene.cues.find(c => c.id === id) || scene.markers.find(m => m.id === id) || scene.props.find(p => p.id === id);
const listOf = item => (item.type ? scene.cues : Object.hasOwn(PROPS, item.kind) ? scene.props : scene.markers);
const limit = list => (list === scene.cues ? 60 : list === scene.props ? 80 : 40);
const round = v => Math.round(Math.min(STAGE, Math.max(-STAGE, v)) * 10) / 10;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(scene)); } catch { status('This browser would not save the scene. Use Export to keep it.'); } };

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
  tool = key;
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
  for (const key of ['cues', 'markers', 'props']) scene[key] = scene[key].filter(i => i.id !== selected);
  selected = null; changed();
}

function duplicate() {
  const item = find(selected); if (!item) return;
  const list = listOf(item);
  if (list.length >= limit(list)) return status('That is the most this scene can hold.');
  const copy = { ...item, id: newId(), x: round(item.x + 1), z: round(item.z + 1) };
  list.push(copy); selected = copy.id; changed();
}

function field(label, input) { return h('label', { className: 'field' }, h('span', { textContent: label }), input); }
function numberInput(item, key, min, max, step) {
  const i = h('input', { type: 'number', min, max, step, value: Math.round(item[key] * 100) / 100 });
  i.onchange = () => { const v = i.valueAsNumber; if (Number.isFinite(v)) item[key] = Math.min(max, Math.max(min, v)); i.value = item[key]; changed(false); };
  return i;
}
function inspector() {
  const box = $('#inspector'), item = find(selected);
  if (!item) return box.replaceChildren(h('p', { className: 'empty', textContent: 'Click an item on the set or the timeline to edit it.' }));
  const name = h('input', { value: item.name, maxLength: 60 });
  name.onchange = () => { item.name = name.value.trim() || item.name; name.value = item.name; changed(false); };
  const rows = [field('Name', name), field('Left / right', numberInput(item, 'x', -STAGE, STAGE, 0.1)), field('Back / front', numberInput(item, 'z', -STAGE, STAGE, 0.1))];
  if (item.type) {
    rows.push(field('Starts (s)', numberInput(item, 't', 0, scene.length, 0.1)), field('Lasts (s)', numberInput(item, 'duration', 0.1, 120, 0.1)));
    const power = h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: item.intensity });
    power.oninput = () => { item.intensity = power.valueAsNumber; save(); };
    rows.push(field('Intensity', power), field(TYPES[item.type].hazard ? 'Standoff (m)' : 'Reach (m)', numberInput(item, 'radius', 0.5, 30, 0.5)));
    if (item.type === 'fan') rows.push(field('Aim (degrees)', numberInput(item, 'heading', 0, 359, 5)));
  }
  if (Object.hasOwn(PROPS, item.kind)) rows.push(field('Width (m)', numberInput(item, 'width', 0.3, 30, 0.1)), field('Height (m)', numberInput(item, 'height', 0.3, 12, 0.1)), field('Turn (degrees)', numberInput(item, 'heading', 0, 359, 15)));
  const copy = h('button', { type: 'button', textContent: 'Duplicate' }); copy.onclick = duplicate;
  const del = h('button', { type: 'button', className: 'danger', textContent: 'Remove' }); del.onclick = remove;
  box.replaceChildren(...rows, h('div', { className: 'row' }, copy, del));
}
function warnings() {
  const found = conflicts(scene);
  $('#warnings').replaceChildren(...(found.length ? found.map(c => {
    const b = h('button', { type: 'button' }, h('b', { textContent: c.marker.name }), ` is ${c.distance.toFixed(1)} m from ${c.cue.name} (ring ${c.cue.radius} m), ${c.from.toFixed(1)} to ${c.to.toFixed(1)} s`);
    b.onclick = () => { selected = c.cue.id; seek(c.from + Math.min(0.35, c.cue.duration / 2)); changed(false); };
    return h('li', {}, b);
  }) : [h('li', { className: 'empty', textContent: 'Nobody is inside a hazard ring.' })]));
}
function timeline() {
  $('#scrub').max = scene.length; $('#length').value = scene.length;
  $('#tracks').replaceChildren(...cueSheet(scene).map(cue => {
    const name = h('button', { type: 'button', textContent: cue.name }); name.onclick = () => { selected = cue.id; changed(false); };
    const bar = h('button', { type: 'button', className: `block${cue.id === selected ? ' sel' : ''}`, title: 'Drag to retime, or use the arrow keys', ariaLabel: `${cue.name} starts at ${cue.t.toFixed(1)} seconds` });
    const lay = () => { bar.style.left = `${cue.t / scene.length * 100}%`; bar.style.width = `${Math.min(cue.duration, scene.length - cue.t) / scene.length * 100}%`; };
    bar.style.background = TYPES[cue.type].color; lay();
    const lane = h('div', { className: 'lane' }, bar, h('i', { className: 'head' }));
    bar.onpointerdown = e => {
      const x0 = e.clientX, t0 = cue.t, width = lane.clientWidth; bar.setPointerCapture(e.pointerId); selected = cue.id;
      bar.onpointermove = m => { cue.t = Math.round(Math.min(scene.length, Math.max(0, t0 + (m.clientX - x0) / width * scene.length)) * 10) / 10; lay(); dirty = true; };
      bar.onpointerup = bar.onpointercancel = () => { bar.onpointermove = null; changed(false); };
    };
    bar.onkeydown = e => { const step = { ArrowLeft: -0.1, ArrowRight: 0.1 }[e.key]; if (!step) return; e.preventDefault(); e.stopPropagation(); cue.t = Math.round(Math.min(scene.length, Math.max(0, cue.t + step)) * 10) / 10; selected = cue.id; changed(false); $('.block.sel')?.focus(); };
    return h('div', { className: 'track' }, name, lane);
  }));
  head();
}
function head() {
  for (const el of document.querySelectorAll('.head')) el.style.left = `${time / scene.length * 100}%`;
  $('#scrub').value = time; $('#clock').textContent = `${time.toFixed(1)} s`;
}
function sheet() {
  const row = (tag, cells) => h('tr', {}, ...cells.map(c => h(tag, { textContent: c })));
  const cues = cueSheet(scene), found = conflicts(scene);
  $('#sheet').replaceChildren(
    h('h1', { textContent: scene.title }), h('p', { textContent: 'Planning preview only. Distances were entered by the planner and are not safety standards.' }),
    h('table', {}, row('th', ['#', 'Time', 'Cue', 'Effect', 'Lasts', 'Ring', 'Position (x, z)']), ...cues.map((c, i) => row('td', [i + 1, `${c.t.toFixed(1)} s`, c.name, TYPES[c.type].label, `${c.duration} s`, `${c.radius} m`, `${c.x}, ${c.z}`]))),
    h('h3', { textContent: 'People inside hazard rings' }),
    found.length ? h('table', {}, row('th', ['Cue', 'Who', 'Distance', 'Ring', 'When']), ...found.map(f => row('td', [f.cue.name, f.marker.name, `${f.distance.toFixed(1)} m`, `${f.cue.radius} m`, `${f.from.toFixed(1)}–${f.to.toFixed(1)} s`]))) : h('p', { textContent: 'None.' }));
}
function changed(rebuildInspector = true) {
  save(); $('#title').value = scene.title; inspector(); warnings(); timeline(); dirty = true;
}
function seek(t) { time = Math.min(scene.length, Math.max(0, t)); head(); }
function setPlaying(on) { playing = on; if (on && time >= scene.length) time = 0; $('#play').textContent = on ? 'Pause' : 'Play'; }
function setScene(next) { scene = next; selected = null; setPlaying(false); seek(0); changed(); }

function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
  if (playing) { time += dt; if (time >= scene.length) { time = scene.length; setPlaying(false); } head(); }
  const key = scene.cues.filter(c => isActive(c, time)).map(c => c.id).join();
  if (dirty || key !== activeKey) {
    const found = conflicts(scene);
    view.sync(scene, selected, new Set(found.map(f => f.cue.id)), new Set(found.map(f => f.marker.id)), time);
    activeKey = key; dirty = false;
  }
  view.draw(scene, time);
  requestAnimationFrame(tick);
}

const canvas = $('#view');
canvas.onpointerdown = e => {
  canvas.setPointerCapture(e.pointerId);
  const id = tool ? null : view.pick(e);
  let x = e.clientX, y = e.clientY, moved = false;
  // Keep the grab offset, so a tall object does not jump when you drag it by its top.
  const grab = id ? view.floor(e, true) : null, origin = id ? { x: find(id).x, z: find(id).z } : null;
  if (id) { selected = id; inspector(); timeline(); dirty = true; }
  canvas.onpointermove = m => {
    if (!moved && Math.hypot(m.clientX - x, m.clientY - y) < 4) return;
    moved = true;
    if (id) { const p = view.floor(m, true); if (p && grab) { Object.assign(find(id), { x: round(origin.x + p.x - grab.x), z: round(origin.z + p.z - grab.z) }); dirty = true; } }
    else { view.orbit(m.clientX - x, m.clientY - y); x = m.clientX; y = m.clientY; }
  };
  canvas.onpointerup = canvas.onpointercancel = u => {
    canvas.onpointermove = null;
    if (id && moved) return changed();
    if (moved || id || u.type !== 'pointerup') return;
    if (tool) { const p = view.floor(u); if (p) addAt(tool, p); else status('Click inside the grid.'); }
    else if (selected) { selected = null; changed(); }
  };
};
canvas.addEventListener('wheel', e => { e.preventDefault(); view.zoom(e.deltaY); }, { passive: false });
for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => {
  if (b.dataset.view === 'camera' && !scene.markers.some(m => m.kind === 'camera')) return status('Add a camera first.');
  view.setMode(b.dataset.view);
  for (const o of document.querySelectorAll('[data-view]')) o.ariaPressed = String(o === b);
};
$('#play').onclick = () => setPlaying(!playing);
$('#rewind').onclick = () => { setPlaying(false); seek(0); };
$('#scrub').oninput = e => { setPlaying(false); seek(e.target.valueAsNumber); };
$('#length').onchange = e => { try { setScene(parseScene({ ...scene, length: e.target.valueAsNumber })); } catch (err) { status(err.message); } };
$('#title').onchange = e => { scene.title = e.target.value.trim() || 'Untitled scene'; changed(); };
$('#example').onclick = () => { if (confirm('Replace the current scene with the example?')) setScene(exampleScene()); };
$('#clear').onclick = () => { if (confirm('Remove everything from the set?')) setScene({ version: 1, title: 'Untitled scene', length: 30, cues: [], markers: [], props: [] }); };
$('#export').onclick = () => {
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(scene, null, 2)], { type: 'application/json' })), download: `${scene.title.replace(/[^\w-]+/g, '-').toLowerCase()}.json` });
  a.click(); URL.revokeObjectURL(a.href);
};
$('#import').onclick = () => $('#file').click();
$('#file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { if (f.size > 100000) throw new Error('That file is too large to be a scene.'); setScene(parseScene(JSON.parse(await f.text()))); status('Scene imported.'); }
  catch (err) { status(err instanceof SyntaxError ? 'That file is not valid JSON.' : err.message); }
};
$('#print').onclick = () => print();
addEventListener('beforeprint', sheet);
addEventListener('keydown', e => {
  if (e.target.closest?.('input,select,textarea')) return;
  if (e.key === ' ' && !e.target.closest?.('button')) { e.preventDefault(); setPlaying(!playing); }
  else if (e.key === 'Escape') arm(null);
  else if (e.key.toLowerCase() === 'r' && !e.metaKey && !e.ctrlKey && find(selected) && 'heading' in find(selected)) { const item = find(selected); item.heading = (item.heading + 15) % 360; changed(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) remove();
  else if (e.key.startsWith('Arrow') && selected) {
    e.preventDefault(); const item = find(selected), [dx, dz] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    item.x = Math.round(Math.min(STAGE, Math.max(-STAGE, item.x + dx * 0.2)) * 10) / 10; item.z = Math.round(Math.min(STAGE, Math.max(-STAGE, item.z + dz * 0.2)) * 10) / 10; changed();
  }
});

// ?t=12 opens the scene at that moment, handy for sharing a frame.
const start = Number(new URLSearchParams(location.search).get('t'));
buildTools(); changed(); if (start > 0) seek(start);
window.planner = { seek, get scene() { return scene; } };
requestAnimationFrame(tick);

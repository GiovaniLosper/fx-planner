import test from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP, LIBRARY, MAX_SCENES, OLD, openLibrary } from '../library.js';
import { decodeScene, encodeScene } from '../share.js';
import { addMove, callState, conflicts, createHistory, cueSheet, exampleScene, isActive, makeCue, makeProp, markerAt, parseScene, particles, windAt } from '../core.js';

const scene = (cues, markers = []) => ({ version: 1, title: 't', length: 30, cues, markers });
const frame = (s, cue, t) => { const out = []; particles(s, cue, t, (...p) => out.push(p)); return out; };

test('a marker inside a hazard ring is flagged, one outside is not', () => {
  const fire = { ...makeCue('fire', 0, 0), radius: 3 };
  const found = conflicts(scene([fire], [{ id: 'a', kind: 'crew', name: 'near', x: 2, z: 0 }, { id: 'b', kind: 'crew', name: 'edge', x: 3, z: 0 }]));
  assert.deepEqual(found.map(c => c.marker.name), ['near']);
});

test('rain, smoke and fans do not raise standoff warnings', () => {
  const cues = ['rain', 'smoke', 'fan'].map(t => makeCue(t, 0, 0));
  assert.equal(conflicts(scene(cues, [{ id: 'a', kind: 'actor', name: 'x', x: 0, z: 0 }])).length, 0);
});

test('the cue sheet is in time order', () => {
  const s = scene([makeCue('fire', 0, 0, 9), makeCue('squib', 0, 0, 2)]);
  assert.deepEqual(cueSheet(s).map(c => c.t), [2, 9]);
});

test('a fan pushes along its heading, only in front and only while running', () => {
  const s = scene([{ ...makeCue('fan', 0, 0, 1), heading: 90, duration: 2 }]);
  assert.ok(windAt(s, 3, 0, 2).x > 0);
  assert.equal(windAt(s, -3, 0, 2).x, 0);
  assert.equal(windAt(s, 3, 0, 5).x, 0);
});

test('the same moment always draws the same particles', () => {
  const s = exampleScene();
  for (const cue of s.cues) {
    const t = cue.t + 0.4;
    assert.ok(isActive(cue, t));
    assert.ok(frame(s, cue, t).length > 0, cue.name);
    assert.deepEqual(frame(s, cue, t), frame(s, cue, t));
  }
});

test('nothing is drawn before a cue starts or long after it ends', () => {
  const s = exampleScene();
  for (const cue of s.cues) {
    if (cue.t > 0) assert.equal(frame(s, cue, cue.t - 0.1).length, 0);
    assert.equal(frame(s, cue, cue.t + cue.duration + 20).length, 0);
  }
});

test('scenery is validated, and older scenes keep their original wall and crates', () => {
  const old = parseScene({ cues: [], markers: [] });
  assert.deepEqual(old.props.map(p => p.kind), ['wall', 'crate', 'crate']);
  assert.equal(parseScene({ cues: [], markers: [], props: [] }).props.length, 0);
  const [tree] = parseScene({ cues: [], markers: [], props: [{ ...makeProp('tree', 1, 2), height: 500, width: -1 }] }).props;
  assert.equal(tree.height, 12);
  assert.equal(tree.width, 0.3);
  assert.throws(() => parseScene({ cues: [], markers: [], props: [{ kind: 'constructor' }] }), /unknown scenery/);
});

test('imported scenes are validated and cleaned', () => {
  assert.throws(() => parseScene({}), /not a planner scene/);
  assert.throws(() => parseScene({ cues: [{ type: 'toString' }], markers: [] }), /unknown effect/);
  const s = parseScene({ title: 5, length: 1e9, cues: [{ type: 'fire', x: 999, t: -4, evil: 1, id: '<b>' }], markers: [] });
  assert.equal(s.title, 'Untitled scene');
  assert.equal(s.length, 300);
  assert.equal(s.cues[0].x, 15);
  assert.equal(s.cues[0].t, 0);
  assert.equal('evil' in s.cues[0], false);
  assert.match(s.cues[0].id, /^\w+$/);
});

const person = (id, x, z, path) => ({ id, kind: 'actor', name: id, x, z, ...(path ? { path } : {}) });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test('a person walks between arrivals and stays at the last one', () => {
  const m = person('a', 0, 0, [{ t: 2, x: 0, z: 0 }, { t: 4, x: 4, z: 0 }]);
  assert.deepEqual([1, 3, 9].map(t => markerAt(m, t).x), [0, 2, 4]);
});

test('someone walking through a ring is flagged only while inside it', () => {
  const fire = { ...makeCue('fire', 0, 0, 0), radius: 2, duration: 10 };
  const [found, ...rest] = conflicts(scene([fire], [person('a', -10, 0, [{ t: 10, x: 10, z: 0 }])]));
  assert.equal(rest.length, 0);
  close(found.from, 4); close(found.to, 6); close(found.distance, 0);
});

test('leaving before a hazard starts clears the warning', () => {
  const fire = { ...makeCue('fire', 0, 0, 5), radius: 3 };
  assert.equal(conflicts(scene([fire], [person('a', 0, 0, [{ t: 4, x: 9, z: 0 }])])).length, 0);
});

test('a worn hit skips its wearer, follows them and still flags others', () => {
  const hit = { ...makeCue('blood', 0, 0, 5), wearer: 'w' };
  const found = conflicts(scene([hit], [person('w', 0, 0, [{ t: 4, x: 8, z: 0 }]), person('near', 8.5, 0), person('old', 0, 0)]));
  assert.deepEqual(found.map(f => f.marker.id), ['near']);
});

test('moves and wearers survive import, and bad ones are dropped', () => {
  const s = parseScene({ cues: [{ ...makeCue('blood', 0, 0), wearer: 'w' }, { ...makeCue('fire', 0, 0), wearer: 'w' }, { ...makeCue('squib', 0, 0), wearer: 'cam' }],
    markers: [person('w', 0, 0, [{ t: 9, x: 99, z: 0 }, { t: 2, x: 1, z: 1 }]), { id: 'cam', kind: 'camera', x: 0, z: 0, path: [{ t: 1, x: 1, z: 1 }] }] });
  assert.deepEqual(s.cues.map(c => c.wearer), ['w', undefined, undefined]);
  assert.deepEqual(s.markers[0].path.map(p => [p.t, p.x]), [[2, 1], [9, 15]]);
  assert.equal(s.markers[1].path, undefined);
  assert.deepEqual(parseScene(exampleScene()).markers[1].path.length, 2);
});

test('new moves take the playhead time, or a walking pace', () => {
  const m = person('a', 0, 0);
  assert.equal(addMove(m, { x: 3, z: 0 }, 0, 30), 2);
  assert.equal(addMove(m, { x: 3, z: 3 }, 10, 30), 10);
  assert.equal(addMove(m, { x: 0, z: 0 }, 0, 10), null);
});

test('undo and redo step through snapshots', () => {
  const h = createHistory();
  h.record({ n: 1 }); h.record({ n: 1 }); h.record({ n: 2 });
  assert.deepEqual(h.undo(), { n: 1 });
  assert.equal(h.undo(), null);
  assert.deepEqual(h.redo(), { n: 2 });
  h.undo(); h.record({ n: 3 });
  assert.equal(h.canRedo, false);
});

test('the caller counts down, says go for cues together, then ends', () => {
  const s = scene([{ ...makeCue('squib', 0, 0, 10), name: 'a' }, { ...makeCue('squib', 0, 0, 10), name: 'b' }]);
  assert.equal(callState(s, 0).state, 'waiting');
  assert.equal(callState(s, 6).state, 'standby');
  const go = callState(s, 10);
  assert.deepEqual([go.state, go.go.length, go.next.length], ['go', 2, 0]);
  assert.equal(callState(s, 20).state, 'done');
  assert.equal(callState(scene([]), 0).state, 'done');
});

test('a scene survives a share link, and damaged links are refused', async () => {
  const s = exampleScene(), code = await encodeScene(s);
  assert.match(code, /^[\w-]+$/);
  assert.deepEqual(await decodeScene(code), s);
  await assert.rejects(decodeScene(code.slice(0, 40)), /damaged/);
  await assert.rejects(decodeScene('!!!'), /damaged/);
});

const wall = extra => ({ ...makeProp('wall', 0, 0), width: 10, ...extra });
const fanAt = (props) => ({ ...scene([{ ...makeCue('fan', 0, -4, 0), heading: 0, radius: 12, duration: 20 }]), props });

test('walls stop wind, an open doorway lets it through, and turning a wall aside does too', () => {
  assert.ok(windAt(fanAt([]), 0, 3, 1).z > 0);
  assert.equal(windAt(fanAt([wall()]), 0, 3, 1).z, 0);
  assert.ok(windAt(fanAt([wall({ heading: 90 })]), 1, 3, 1).z > 0);
  assert.ok(windAt(fanAt([{ ...makeProp('doorway', 0, 0), width: 8 }]), 0, 3, 1).z > 0);
  assert.equal(windAt(fanAt([{ ...makeProp('doorway', 0, 0), width: 8 }]), 2, 3, 1).z, 0);
});

test('low smoke stays on its side of a wall', () => {
  const s = fanAt([wall({ height: 12 })]);
  s.cues.push({ ...makeCue('smoke', 0, -1, 0), duration: 20 });
  const points = frame(s, s.cues[1], 8);
  assert.ok(points.length > 0);
  assert.ok(points.every(p => Math.abs(p[0]) > 5 || p[2] < 0));
});

test('walls never clear a standoff warning', () => {
  const s = { ...scene([{ ...makeCue('fireball', 0, -1), radius: 6 }], [person('a', 0, 1)]), props: [wall()] };
  assert.equal(conflicts(s).length, 1);
});

const memory = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('the single saved scene becomes the first of the library', () => {
  const lib = openLibrary(memory({ [OLD]: JSON.stringify({ ...exampleScene(), title: 'Mine' }) }));
  assert.equal(lib.current.title, 'Mine');
});

test('scenes can be added, switched, removed and survive reopening', () => {
  const store = memory(), lib = openLibrary(store);
  lib.save(lib.current);
  const firstId = lib.id;
  lib.add({ ...exampleScene(), title: 'Two' });
  assert.deepEqual(openLibrary(store).list().map(s => s.title), ['Warehouse ambush (example)', 'Two']);
  assert.equal(openLibrary(store).current.title, 'Two');
  assert.equal(lib.switchTo(firstId).title, 'Warehouse ambush (example)');
  assert.equal(lib.remove(exampleScene()).title, 'Two');
  assert.equal(lib.remove({ ...exampleScene(), title: 'Fresh' }).title, 'Fresh');
  for (let i = 1; i < MAX_SCENES; i++) lib.add(exampleScene());
  assert.throws(() => lib.add(exampleScene()), /Delete one/);
});

test('two tabs do not wipe each other, and unreadable data is backed up', () => {
  const store = memory(), a = openLibrary(store); a.save(a.current);
  const b = openLibrary(store); b.add({ ...exampleScene(), title: 'From B' });
  a.save({ ...a.current, title: 'From A' });
  assert.deepEqual(openLibrary(store).list().map(s => s.title), ['From A', 'From B']);
  const broken = memory({ [LIBRARY]: 'not json' });
  openLibrary(broken);
  assert.equal(broken.getItem(BACKUP), 'not json');
});

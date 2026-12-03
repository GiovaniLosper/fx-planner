import test from 'node:test';
import assert from 'node:assert/strict';
import { conflicts, cueSheet, exampleScene, isActive, makeCue, makeProp, parseScene, particles, windAt } from '../core.js';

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

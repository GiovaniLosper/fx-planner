// Pure planning logic: no DOM, no 3D library, so it can be tested with Node.

export const TYPES = {
  squib:    { label: 'Squib hit',   duration: 0.8, radius: 1.5, hazard: true,  color: '#f4c95d' },
  blood:    { label: 'Blood hit',   duration: 0.8, radius: 1,   hazard: true,  color: '#e5484d' },
  fire:     { label: 'Fire',        duration: 8,   radius: 3,   hazard: true,  color: '#ff7a35' },
  fireball: { label: 'Fireball',    duration: 2.5, radius: 8,   hazard: true,  color: '#ffb020' },
  smoke:    { label: 'Smoke / haze', duration: 12, radius: 2,   hazard: false, color: '#a8b3c2' },
  rain:     { label: 'Rain',        duration: 12,  radius: 3,   hazard: false, color: '#6cb8ff' },
  fan:      { label: 'Wind fan',    duration: 12,  radius: 8,   hazard: false, color: '#6fe0c0' },
};
export const KINDS = { actor: 'Actor', crew: 'Crew', camera: 'Camera' };
// Set dressing. Sizes are in metres; width and height can be edited per object.
export const PROPS = {
  wall:    { label: 'Wall',     width: 6,   depth: 0.3, height: 3,   color: '#8b93a3' },
  doorway: { label: 'Doorway',  width: 3,   depth: 0.3, height: 3,   color: '#a79a86' },
  tree:    { label: 'Tree',     width: 2.4, depth: 2.4, height: 4,   color: '#5fa563' },
  crate:   { label: 'Crate',    width: 1.2, depth: 1.2, height: 1.2, color: '#b08a5a' },
  barrel:  { label: 'Barrel',   width: 0.7, depth: 0.7, height: 1,   color: '#c4663c' },
  car:     { label: 'Car',      width: 4.2, depth: 1.8, height: 1.5, color: '#6d86c9' },
};
export const STAGE = 15; // the floor runs from -15 to 15 metres on both axes

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, lo, hi, fallback) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback);
const text = (v, fallback) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : fallback);

let counter = 0;
export const newId = () => `i${Date.now().toString(36)}${(counter++).toString(36)}`;

export function makeCue(type, x, z, t = 0) {
  const d = TYPES[type];
  return { id: newId(), type, name: d.label, x, z, t, duration: d.duration, intensity: 0.7, heading: 0, radius: d.radius };
}

export function makeProp(kind, x, z) {
  const d = PROPS[kind];
  return { id: newId(), kind, name: d.label, x, z, heading: 0, width: d.width, height: d.height };
}

// Scenes saved before scenery was editable get the original wall and crates.
const originalSet = () => [
  { ...makeProp('wall', -0.8, -4), width: 10 }, makeProp('crate', 5.2, -1.5), { ...makeProp('crate', -5, 1), width: 2, height: 0.8 },
];

// Rebuilds a scene from untrusted JSON. Unknown fields are dropped.
export function parseScene(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.cues) || !Array.isArray(raw.markers)) throw new Error('This is not a planner scene file.');
  if (raw.cues.length > 60 || raw.markers.length > 40) throw new Error('Scene is too large (60 cues and 40 markers at most).');
  const props = raw.props === undefined ? originalSet() : raw.props;
  if (!Array.isArray(props) || props.length > 80) throw new Error('Scene has too much scenery (80 objects at most).');
  const length = num(raw.length, 5, 300, 30);
  const seen = new Set();
  const id = v => { const s = typeof v === 'string' && /^[\w-]{1,40}$/.test(v) && !seen.has(v) ? v : newId(); seen.add(s); return s; };
  return {
    version: 1,
    title: text(raw.title, 'Untitled scene'),
    length,
    cues: raw.cues.map(c => {
      if (!c || !Object.hasOwn(TYPES, c.type)) throw new Error('Scene contains an unknown effect type.');
      const d = TYPES[c.type];
      return {
        id: id(c.id), type: c.type, name: text(c.name, d.label),
        x: num(c.x, -STAGE, STAGE, 0), z: num(c.z, -STAGE, STAGE, 0),
        t: num(c.t, 0, length, 0), duration: num(c.duration, 0.1, 120, d.duration),
        intensity: num(c.intensity, 0.1, 1, 0.7), heading: num(c.heading, 0, 359, 0),
        radius: num(c.radius, 0.5, 30, d.radius),
      };
    }),
    props: props.map(p => {
      if (!p || !Object.hasOwn(PROPS, p.kind)) throw new Error('Scene contains an unknown scenery type.');
      const d = PROPS[p.kind];
      return {
        id: id(p.id), kind: p.kind, name: text(p.name, d.label), x: num(p.x, -STAGE, STAGE, 0), z: num(p.z, -STAGE, STAGE, 0),
        heading: num(p.heading, 0, 359, 0), width: num(p.width, 0.3, 30, d.width), height: num(p.height, 0.3, 12, d.height),
      };
    }),
    markers: raw.markers.map(m => {
      if (!m || !Object.hasOwn(KINDS, m.kind)) throw new Error('Scene contains an unknown marker type.');
      return { id: id(m.id), kind: m.kind, name: text(m.name, KINDS[m.kind]), x: num(m.x, -STAGE, STAGE, 0), z: num(m.z, -STAGE, STAGE, 0) };
    }),
  };
}

export const isActive = (cue, time) => time >= cue.t && time <= cue.t + cue.duration;

// Every marker standing inside the standoff ring of a hazard effect.
export function conflicts(scene) {
  const out = [];
  for (const cue of cueSheet(scene)) {
    if (!TYPES[cue.type].hazard) continue;
    for (const marker of scene.markers) {
      const distance = Math.hypot(marker.x - cue.x, marker.z - cue.z);
      if (distance < cue.radius) out.push({ cue, marker, distance, from: cue.t, to: cue.t + cue.duration });
    }
  }
  return out;
}

export const cueSheet = scene => [...scene.cues].sort((a, b) => a.t - b.t || a.name.localeCompare(b.name));

export const direction = heading => ({ x: Math.sin(heading * Math.PI / 180), z: Math.cos(heading * Math.PI / 180) });

// Wind velocity at a point: every running fan pushes inside a 35 degree cone.
export function windAt(scene, x, z, time) {
  let wx = 0, wz = 0;
  for (const f of scene.cues) {
    if (f.type !== 'fan' || !isActive(f, time)) continue;
    const dx = x - f.x, dz = z - f.z, dist = Math.hypot(dx, dz), dir = direction(f.heading);
    if (dist > f.radius) continue;
    if (dist > 0.3 && (dx * dir.x + dz * dir.z) / dist < Math.cos(35 * Math.PI / 180)) continue;
    const push = 4 * f.intensity * (1 - 0.6 * dist / f.radius);
    wx += dir.x * push; wz += dir.z * push;
  }
  return { x: wx, z: wz };
}

function random(seed) { // mulberry32
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = s => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);

/*
 * Particles are a function of time, not a running simulation, so scrubbing the
 * timeline backwards shows exactly the same frame as playing forwards.
 * emit(x, y, z, size, [r,g,b], alpha, glow)
 */
export function particles(scene, cue, time, emit) {
  const since = time - cue.t;
  if (since < 0 || cue.type === undefined) return;
  const k = cue.intensity, rnd = random(hash(cue.id)), wind = windAt(scene, cue.x, cue.z, time);

  const stream = (count, life, draw) => {
    if (since > cue.duration + life) return;
    for (let i = 0; i < count; i++) {
      const a = rnd(), b = rnd(), c = rnd(), age = (((since + a * life) % life) + life) % life, born = since - age;
      if (born >= 0 && born <= cue.duration) draw(age, age / life, a, b, c);
    }
  };
  const burst = (count, life, draw) => {
    if (since > life) return;
    for (let i = 0; i < count; i++) draw(since, since / life, rnd(), rnd(), rnd());
  };
  const disc = (a, b, r) => [Math.cos(a * 6.283) * Math.sqrt(b) * r, Math.sin(a * 6.283) * Math.sqrt(b) * r];
  const drift = (age, grip) => [wind.x * age * grip, wind.z * age * grip];

  if (cue.type === 'fire') stream(420 * k, 1.1, (age, p, a, b, c) => {
    const [ox, oz] = disc(b, c, 0.9 * k * (1 - p)), [dx, dz] = drift(age, 0.45);
    emit(cue.x + ox + dx, 0.1 + age * (1.6 + 2 * k * c), cue.z + oz + dz, 0.55 * (1 - p) + 0.12, [1, 0.75 - 0.6 * p, 0.15 * (1 - p)], 0.55 * (1 - p), true);
  });
  if (cue.type === 'smoke') stream(260 * k, 5, (age, p, a, b, c) => {
    const [ox, oz] = disc(b, c, 0.3 + age * 0.35), [dx, dz] = drift(age, 0.7), g = 0.62 + 0.2 * a;
    emit(cue.x + ox + dx, 0.2 + age * (0.25 + 0.35 * c), cue.z + oz + dz, 0.5 + age * 0.45, [g, g, g * 1.05], 0.2 * (1 - p), false);
  });
  if (cue.type === 'rain') stream(900 * k, 0.9, (age, p, a, b, c) => {
    const [ox, oz] = disc(b, c, cue.radius), [dx, dz] = drift(age, 0.5);
    emit(cue.x + ox + dx, 6 * (1 - p), cue.z + oz + dz, 0.09, [0.55, 0.75, 1], 0.7, false);
  });
  if (cue.type === 'fan') {
    const dir = direction(cue.heading);
    stream(90 * k, 1.2, (age, p, a, b, c) => {
      const along = p * cue.radius, side = (b - 0.5) * along * 1.2;
      emit(cue.x + dir.x * along + dir.z * side, 0.4 + c * 1.6, cue.z + dir.z * along - dir.x * side, 0.1, [0.45, 0.9, 0.75], 0.65 * (1 - p), true);
    });
  }
  if (cue.type === 'squib' || cue.type === 'blood') {
    const red = cue.type === 'blood';
    burst(150 * k, 0.9, (age, p, a, b, c) => {
      const speed = 1.5 + 4 * c * k, up = 0.5 + 3 * b, angle = a * 6.283, y = 1.2 + up * age - 4.9 * age * age, [dx, dz] = drift(age, 0.3);
      emit(cue.x + Math.cos(angle) * speed * age * c + dx, Math.max(0.03, y), cue.z + Math.sin(angle) * speed * age * c + dz,
        red ? 0.18 : 0.2, red ? [0.75, 0.04, 0.06] : [1, 0.82, 0.4], 1 - p, !red);
    });
    if (!red) burst(1, 0.45, (age, p) => emit(cue.x, 1.2, cue.z, 1.8 * (1 - p) + 0.3, [1, 0.9, 0.65], 1 - p, true));
    if (!red) burst(40, 1.6, (age, p, a, b, c) => {
      const [ox, oz] = disc(a, b, 0.2 + age * 0.7);
      emit(cue.x + ox, 1.2 + (c - 0.4) * age, cue.z + oz, 0.3 + age * 0.5, [0.6, 0.55, 0.48], 0.28 * (1 - p), false);
    });
  }
  if (cue.type === 'fireball') {
    burst(500 * k, Math.max(0.8, cue.duration), (age, p, a, b, c) => {
      const lift = b * 2 - 0.5, angle = a * 6.283, reach = (1 - Math.exp(-age * 3.5)) * (1 + 2.6 * c * k), flat = Math.sqrt(Math.max(0, 1 - (b - 0.5) ** 2));
      emit(cue.x + Math.cos(angle) * reach * flat, Math.max(0.1, 0.8 + lift * reach + age * 1.4), cue.z + Math.sin(angle) * reach * flat,
        1.1 * (1 - p) + 0.2, [1, Math.max(0.1, 0.9 - 1.1 * p - 0.2 * c), 0.25 * (1 - p)], 0.6 * (1 - p), true);
    });
    burst(110, cue.duration + 2.5, (age, p, a, b, c) => {
      const [ox, oz] = disc(a, b, 0.8 + age * 0.8), [dx, dz] = drift(age, 0.6);
      if (age > 0.25) emit(cue.x + ox + dx, 1 + age * (0.8 + c), cue.z + oz + dz, 1 + age * 0.4, [0.17, 0.16, 0.16], 0.35 * (1 - p), false);
    });
  }
}

export function exampleScene() {
  const cue = (type, name, x, z, t, extra = {}) => ({ ...makeCue(type, x, z, t), name, ...extra });
  return parseScene({
    title: 'Warehouse ambush (example)', length: 24,
    cues: [
      cue('smoke', 'Background haze', -6, -5, 0, { duration: 20 }),
      cue('fan', 'Haze fan', -10, -6, 0, { duration: 20, heading: 75, radius: 11, intensity: 0.5 }),
      cue('squib', 'Wall hit 1', -2.5, -3, 4),
      cue('squib', 'Wall hit 2', -0.8, -3.2, 4.4),
      cue('squib', 'Wall hit 3', 1, -3, 4.8),
      cue('blood', 'Shoulder hit', 3, 1, 6.5),
      cue('fire', 'Barrel fire', 7, -4, 7, { duration: 12 }),
      cue('fireball', 'Car fireball', -7.5, 5, 11, { radius: 7, intensity: 0.9 }),
      cue('rain', 'Roof leak', 6, 4, 13, { duration: 9, radius: 2, intensity: 0.5 }),
    ],
    props: [
      ...originalSet(),
      makeProp('car', -9, 6.8), makeProp('barrel', 7, -4),
      makeProp('tree', -12, -2), { ...makeProp('tree', 11.5, -8), height: 5.5, width: 3.2 }, { ...makeProp('tree', 12, 6), height: 3.2 },
    ],
    markers: [
      { kind: 'actor', name: 'Lead actor', x: 3, z: 1.4 },
      { kind: 'actor', name: 'Stunt double', x: -3, z: 3 },
      { kind: 'crew', name: 'SFX operator', x: 8, z: 9 },
      { kind: 'crew', name: 'Fire safety', x: 9, z: -2 },
      { kind: 'camera', name: 'A camera', x: 0, z: 12 },
    ],
  });
}

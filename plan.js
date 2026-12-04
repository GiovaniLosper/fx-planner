// Top-down floor plan for the printed cue sheet. Numbers match the cue table.
import { PROPS, STAGE, TYPES, cueAt, cueSheet, wearerOf } from './core.js';

const el = (tag, attrs = {}, text) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
};
const label = (x, y, text, extra = {}) => el('text', { x, y, 'font-size': 0.62, 'text-anchor': 'middle', fill: '#000', stroke: '#fff', 'stroke-width': 0.16, 'paint-order': 'stroke', ...extra }, text);

export function floorPlan(scene) {
  const side = STAGE * 2 + 2;
  const svg = el('svg', { viewBox: `${-side / 2} ${-side / 2} ${side} ${side}`, role: 'img', 'aria-label': 'Floor plan of the set' });
  for (let i = -STAGE; i <= STAGE; i += 5) svg.append(
    el('line', { x1: i, y1: -STAGE, x2: i, y2: STAGE, stroke: '#ccc', 'stroke-width': 0.04 }),
    el('line', { x1: -STAGE, y1: i, x2: STAGE, y2: i, stroke: '#ccc', 'stroke-width': 0.04 }));
  svg.append(el('rect', { x: -STAGE, y: -STAGE, width: STAGE * 2, height: STAGE * 2, fill: 'none', stroke: '#000', 'stroke-width': 0.08 }));

  for (const p of scene.props) {
    const depth = p.kind === 'car' ? p.width * 0.43 : p.kind === 'wall' || p.kind === 'doorway' ? PROPS[p.kind].depth : p.width;
    const shape = p.kind === 'tree' || p.kind === 'barrel'
      ? el('circle', { cx: p.x, cy: p.z, r: p.width / 2 })
      : el('rect', { x: p.x - p.width / 2, y: p.z - depth / 2, width: p.width, height: depth, transform: `rotate(${-p.heading} ${p.x} ${p.z})` });
    shape.setAttribute('fill', '#ddd'); shape.setAttribute('stroke', '#777'); shape.setAttribute('stroke-width', 0.06);
    svg.append(shape);
  }
  for (const m of scene.markers) if (m.path) svg.append(el('polyline', { points: [m, ...m.path].map(p => `${p.x},${p.z}`).join(' '), fill: 'none', stroke: '#000', 'stroke-width': 0.08, 'stroke-dasharray': '0.35 0.25' }));

  const stacked = new Map(); // numbers that share a spot are written side by side
  cueSheet(scene).forEach((cue, i) => {
    const at = cueAt(scene, cue, cue.t), worn = wearerOf(scene, cue);
    if (TYPES[cue.type].hazard) svg.append(el('circle', { cx: at.x, cy: at.z, r: cue.radius, fill: 'none', stroke: '#b00', 'stroke-width': 0.07 }));
    const key = `${Math.round(at.x)},${Math.round(at.z)}`, n = stacked.get(key) ?? { x: at.x, z: at.z, list: [], worn: false };
    n.list.push(i + 1); n.worn ||= !!worn; stacked.set(key, n);
  });
  for (const m of scene.markers) {
    svg.append(m.kind === 'camera' ? el('rect', { x: m.x - 0.35, y: m.z - 0.35, width: 0.7, height: 0.7, fill: '#000' }) : el('circle', { cx: m.x, cy: m.z, r: 0.35, fill: m.kind === 'crew' ? '#fff' : '#000', stroke: '#000', 'stroke-width': 0.12 }));
    svg.append(label(m.x, m.z + 1.15, m.name));
  }
  for (const n of stacked.values()) svg.append(label(n.x, n.z - (n.worn ? 0.65 : -0.25), n.list.join(', '), { 'font-weight': 700, 'font-size': 0.8, fill: '#b00' }));
  svg.append(label(0, STAGE + 0.75, 'Front of set. Grid squares are 5 m. Filled dot: actor. Open dot: crew. Square: camera.', { 'font-size': 0.55 }));
  return svg;
}

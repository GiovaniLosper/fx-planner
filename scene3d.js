// The 3D side: renders whatever scene it is given. All planning rules live in core.js.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';
import { PROPS, STAGE, TYPES, cueAt, direction, isActive, markerAt, particles } from './core.js';

const MARKER_COLORS = { actor: '#8fa8ff', crew: '#ffe066', camera: '#d6d9df' };
const MAX = 6000;

function cloud(blending) {
  const geo = new THREE.BufferGeometry();
  for (const [name, n] of [['position', 3], ['tint', 4], ['size', 1]]) geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(MAX * n), n).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending,
    uniforms: { scale: { value: 500 } },
    vertexShader: 'attribute vec4 tint;attribute float size;uniform float scale;varying vec4 v;void main(){v=tint;vec4 p=modelViewMatrix*vec4(position,1.);gl_PointSize=min(256.,size*scale/-p.z);gl_Position=projectionMatrix*p;}',
    fragmentShader: 'varying vec4 v;void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;gl_FragColor=vec4(v.rgb,v.a*smoothstep(1.,.25,d));}',
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  let count = 0;
  return {
    points, mat,
    begin() { count = 0; },
    add(x, y, z, size, c, alpha) {
      if (count >= MAX) return;
      geo.attributes.position.array.set([x, y, z], count * 3);
      geo.attributes.tint.array.set([c[0], c[1], c[2], alpha], count * 4);
      geo.attributes.size.array[count++] = size;
    },
    end() { geo.setDrawRange(0, count); for (const a of Object.values(geo.attributes)) a.needsUpdate = true; },
  };
}

export function createView(canvas, labels) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const world = new THREE.Scene();
  world.background = new THREE.Color('#0d0f12');
  world.fog = new THREE.Fog('#0d0f12', 45, 90);
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 200);
  world.add(new THREE.HemisphereLight('#cfd8ff', '#20180f', 1.5));
  const sun = new THREE.DirectionalLight('#ffffff', 1.1); sun.position.set(6, 14, 8); world.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(STAGE * 2, STAGE * 2), new THREE.MeshStandardMaterial({ color: '#1a1e25', roughness: 1 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.01; world.add(floor);
  world.add(new THREE.GridHelper(STAGE * 2, STAGE * 2, '#3a4250', '#272d37'));
  const solid = cloud(THREE.NormalBlending), glow = cloud(THREE.AdditiveBlending);
  world.add(solid.points, glow.points);
  const glowLight = new THREE.PointLight('#ff8a30', 0, 25, 1.6); world.add(glowLight);
  const items = new THREE.Group(); world.add(items);

  const mesh = (geo, color, extra = {}) => new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: .7, ...extra }));
  function scenery(item, selected) {
    const g = new THREE.Group(); g.position.set(item.x, 0, item.z); g.rotation.y = item.heading * Math.PI / 180; g.userData = { id: item.id, scenery: true };
    const { width: w, height: h } = item, d = PROPS[item.kind].depth, glowing = selected ? { emissive: '#ff7a35', emissiveIntensity: .35 } : {};
    const add = (geo, color, x, y, z, extra = {}) => { const m = mesh(geo, color, { ...glowing, ...extra }); m.position.set(x, y, z); g.add(m); return m; };
    const box = (bw, bh, bd, color, x, y, z) => add(new THREE.BoxGeometry(bw, bh, bd), color, x, y, z);
    if (item.kind === 'wall') box(w, h, d, '#3c4453', 0, h / 2, 0);
    if (item.kind === 'doorway') {
      const gap = Math.min(1.2, w * .6), side = (w - gap) / 2, door = Math.min(2.2, h * .8);
      for (const s of [-1, 1]) box(side, h, d, '#4a4540', s * (gap + side) / 2, h / 2, 0);
      box(gap, h - door, d, '#4a4540', 0, door + (h - door) / 2, 0);
    }
    if (item.kind === 'crate') box(w, h, w, '#6e563a', 0, h / 2, 0);
    if (item.kind === 'barrel') add(new THREE.CylinderGeometry(w / 2, w / 2, h, 20), '#7d4229', 0, h / 2, 0);
    if (item.kind === 'tree') {
      add(new THREE.CylinderGeometry(w * .07, w * .11, h * .4, 10), '#5b4330', 0, h * .2, 0);
      for (let i = 0; i < 3; i++) add(new THREE.ConeGeometry(w / 2 * (1 - i * .22), h * .34, 12), ['#2f5d38', '#366b40', '#3f7a49'][i], 0, h * (.42 + i * .21), 0, { flatShading: true });
    }
    if (item.kind === 'car') {
      const depth = w * .43;
      box(w, h * .4, depth, '#46598c', 0, h * .42, 0);
      box(w * .52, h * .38, depth * .94, '#2b3550', -w * .05, h * .81, 0);
      for (const x of [-.32, .32]) for (const z of [-.5, .5]) add(new THREE.CylinderGeometry(h * .22, h * .22, .22, 18), '#101216', x * w, h * .22, z * depth).rotation.x = Math.PI / 2;
    }
    if (selected) { const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, item.kind === 'car' ? w * .43 : item.kind === 'wall' || item.kind === 'doorway' ? d : w)), new THREE.LineBasicMaterial({ color: '#ffffff' })); edges.position.y = h / 2; g.add(edges); }
    return g;
  }

  function gizmo(item, selected, bad, active) {
    const g = new THREE.Group(); g.position.set(item.x, 0, item.z); g.userData.id = item.id;
    const worn = !!item.wearer;
    if (item.type) {
      const d = TYPES[item.type];
      const puck = mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.2, 20), d.color, { emissive: d.color, emissiveIntensity: active ? .9 : .25 }); puck.position.y = 0.1; if (!worn) g.add(puck);
      else { const pack = mesh(new THREE.SphereGeometry(.13, 12, 10), d.color, { emissive: d.color, emissiveIntensity: active ? .9 : .4 }); pack.position.set(0, 1.25, .27); g.add(pack); }
      if (d.hazard || item.type === 'rain' || selected) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(item.radius - (selected ? .09 : .045), item.radius, 80), new THREE.MeshBasicMaterial({ color: bad ? '#ff6b70' : d.color, transparent: true, opacity: selected || active || bad ? .85 : .28, side: THREE.DoubleSide }));
        ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; g.add(ring);
      }
      if (item.type === 'fan') {
        const dir = direction(item.heading);
        g.add(new THREE.ArrowHelper(new THREE.Vector3(dir.x, 0, dir.z), new THREE.Vector3(0, .9, 0), 2, d.color, .6, .35));
        const body = mesh(new THREE.TorusGeometry(.5, .09, 10, 28), '#8b95a5'); body.position.y = .9; body.rotation.y = item.heading * Math.PI / 180; g.add(body);
      }
    } else {
      const color = bad ? '#ff6b70' : MARKER_COLORS[item.kind];
      if (item.kind === 'camera') {
        const body = mesh(new THREE.BoxGeometry(.6, .45, .8), color); body.position.y = 1.4; g.add(body);
        const leg = mesh(new THREE.CylinderGeometry(.05, .05, 1.2), '#555d6b'); leg.position.y = .6; g.add(leg);
      } else {
        const body = mesh(new THREE.CapsuleGeometry(.26, .95, 6, 14), color); body.position.y = .75; g.add(body);
        const head = mesh(new THREE.SphereGeometry(.19, 16, 12), color); head.position.y = 1.68; g.add(head);
      }
    }
    if (selected) { const s = new THREE.Mesh(new THREE.RingGeometry(.5, .6, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide })); s.rotation.x = -Math.PI / 2; s.position.y = .03; g.add(s); }
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(.55, .55, item.type ? .8 : 2, 12), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = item.type ? .4 : 1; if (!worn) g.add(hit); // so a worn hit never blocks dragging the person
    return g;
  }

  // The dashed line and arrival dots for a person who moves.
  function route(marker, selected) {
    const g = new THREE.Group(), color = selected ? '#ffffff' : MARKER_COLORS[marker.kind];
    const points = [marker, ...marker.path].map(p => new THREE.Vector3(p.x, .05, p.z));
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineDashedMaterial({ color, dashSize: .35, gapSize: .22 }));
    line.computeLineDistances(); g.add(line);
    for (const p of points) { const dot = new THREE.Mesh(new THREE.CircleGeometry(.14, 18), new THREE.MeshBasicMaterial({ color })); dot.rotation.x = -Math.PI / 2; dot.position.copy(p); g.add(dot); }
    g.userData.route = true;
    return g;
  }
  const where = (scene, item, time) => (item.type ? cueAt(scene, item, time) : markerAt(item, time));

  const orbit = { yaw: 0.35, pitch: 0.55, dist: 26 };
  let mode = 'orbit', tags = [];
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const aim = e => { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1), camera); };

  function place(scene) {
    const cam = scene.markers.find(m => m.kind === 'camera');
    if (mode === 'top') { camera.position.set(0, 40 / Math.min(1, camera.aspect), 0.01); camera.lookAt(0, 0, 0); }
    else if (mode === 'camera' && cam) { camera.position.set(cam.x, 1.65, cam.z); camera.lookAt(0, 1.2, -1); }
    else {
      const d = orbit.dist / Math.min(1, camera.aspect * 0.9);
      camera.position.set(Math.sin(orbit.yaw) * Math.cos(orbit.pitch) * d, Math.sin(orbit.pitch) * d, Math.cos(orbit.yaw) * Math.cos(orbit.pitch) * d);
      camera.lookAt(0, 0.5, 0);
    }
  }

  return {
    setMode(m) { mode = m; },
    orbit(dx, dy) { if (mode !== 'orbit') return; orbit.yaw -= dx * 0.006; orbit.pitch = Math.min(1.45, Math.max(0.08, orbit.pitch + dy * 0.005)); },
    zoom(delta) { orbit.dist = Math.min(60, Math.max(8, orbit.dist * Math.exp(delta * 0.001))); },
    // Effects and people win over scenery, so a tree never traps what stands under it.
    pick(e) {
      aim(e);
      const found = ray.intersectObjects(items.children, true).filter(h => !h.object.isLine).map(h => { let o = h.object; while (o && !o.userData.id) o = o.parent; return o; }).filter(o => o && o.visible);
      return (found.find(o => !o.userData.scenery) ?? found[0])?.userData.id ?? null;
    },
    floor(e, anywhere = false) { aim(e); const p = ray.ray.intersectPlane(plane, new THREE.Vector3()); if (!p || (!anywhere && (Math.abs(p.x) > STAGE || Math.abs(p.z) > STAGE))) return null; return { x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 }; },
    // Rebuild the static objects after an edit.
    sync(scene, selected, badCues, badMarkers, time) {
      items.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); });
      items.clear(); labels.replaceChildren(); tags = [];
      for (const item of scene.props) items.add(scenery(item, item.id === selected));
      for (const m of scene.markers) if (m.path) items.add(route(m, m.id === selected));
      for (const item of [...scene.cues, ...scene.markers]) {
        const bad = badCues.has(item.id) || badMarkers.has(item.id), active = !!item.type && isActive(item, time);
        const g = gizmo(item, item.id === selected, bad, active); g.userData.item = item; items.add(g);
        if (item.type && !active && item.id !== selected) continue;
        const el = document.createElement('span'); el.textContent = item.name;
        el.className = item.id === selected ? 'sel' : bad ? 'bad' : '';
        labels.append(el); tags.push({ id: item.id, item, el, at: new THREE.Vector3(item.x, item.type ? (item.wearer ? 2.55 : .5) : 2.1, item.z) });
      }
    },
    draw(scene, time) {
      const w = canvas.clientWidth, h = canvas.clientHeight, pr = renderer.getPixelRatio();
      if (canvas.width !== Math.floor(w * pr) || canvas.height !== Math.floor(h * pr)) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
      solid.mat.uniforms.scale.value = glow.mat.uniforms.scale.value = h * pr / (2 * Math.tan(camera.fov * Math.PI / 360));
      place(scene);
      // Do not let the camera we are looking through block its own view.
      const own = mode === 'camera' ? scene.markers.find(m => m.kind === 'camera')?.id : null;
      for (const g of items.children) {
        g.visible = !own || g.userData.id !== own;
        if (g.userData.item) { const p = where(scene, g.userData.item, time); g.position.set(p.x, 0, p.z); }
      }
      solid.begin(); glow.begin(); glowLight.intensity = 0;
      let brightest = 0;
      for (const cue of scene.cues) {
        particles(scene, cue, time, (x, y, z, size, c, a, lit) => (lit ? glow : solid).add(x, y, z, size, c, a));
        if ((cue.type === 'fire' || cue.type === 'fireball') && isActive(cue, time)) {
          const power = (cue.type === 'fire' ? 18 * (1 + .15 * Math.sin(time * 23)) : 140 * (1 - (time - cue.t) / cue.duration)) * cue.intensity;
          if (power > brightest) { brightest = power; glowLight.position.set(cue.x, 2, cue.z); glowLight.intensity = power; }
        }
      }
      solid.end(); glow.end();
      renderer.render(world, camera);
      for (const { id, item, el, at } of tags) { const now = where(scene, item, time); at.x = now.x; at.z = now.z; const p = at.clone().project(camera); el.hidden = p.z > 1 || id === own; el.style.left = `${(p.x + 1) * w / 2}px`; el.style.top = `${(1 - p.y) * h / 2}px`; }
    },
  };
}
